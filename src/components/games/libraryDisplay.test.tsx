import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { virtualWindow } from "../../lib/virtualWindow";
import { COVER_WIDTH, DEFAULT_DISPLAY } from "./libraryDisplay";
import { anchoredScrollTop, libraryLayout } from "./useVirtualLibrary";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("library display preferences", () => {
  it("persists both settings independently across reloads", async () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    });
    const { updateLibraryDisplay } = await import("./libraryDisplay");
    updateLibraryDisplay({ coverWidth: 300 });
    updateLibraryDisplay({ density: "compact" });
    vi.resetModules();
    const reloaded = await import("./libraryDisplay");
    expect(reloaded.useLibraryDisplay.getState()).toEqual({ coverWidth: 300, density: "compact" });
    reloaded.updateLibraryDisplay(DEFAULT_DISPLAY);
    expect(reloaded.useLibraryDisplay.getState()).toEqual(DEFAULT_DISPLAY);
  });

  it("bounds corrupted sizes and keeps working with blocked storage", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => '{"coverWidth":9999,"density":"other"}',
      setItem: () => { throw new Error("blocked"); },
    });
    const { useLibraryDisplay, updateLibraryDisplay } = await import("./libraryDisplay");
    expect(useLibraryDisplay.getState()).toEqual({ coverWidth: COVER_WIDTH.max, density: "comfortable" });
    updateLibraryDisplay({ coverWidth: -5, density: "compact" });
    expect(useLibraryDisplay.getState()).toEqual({ coverWidth: COVER_WIDTH.min, density: "compact" });
    updateLibraryDisplay({ coverWidth: Number.NaN });
    expect(useLibraryDisplay.getState().coverWidth).toBe(DEFAULT_DISPLAY.coverWidth);
    vi.stubGlobal("localStorage", { getItem: () => "{" });
    vi.resetModules();
    expect((await import("./libraryDisplay")).useLibraryDisplay.getState()).toEqual(DEFAULT_DISPLAY);
  });
});

describe("virtual library layout", () => {
  it("keeps classic sizing and fits narrow containers", () => {
    expect(libraryLayout(996, "grid", DEFAULT_DISPLAY, 18)).toMatchObject({ columns: 4, gap: 12, infoHeight: 98 });
    expect(libraryLayout(995, "grid", DEFAULT_DISPLAY, 18).columns).toBe(3);
    expect(libraryLayout(150, "grid", DEFAULT_DISPLAY, 18).columns).toBe(1);
    expect(libraryLayout(996, "list", DEFAULT_DISPLAY, 18)).toMatchObject({ columns: 1, stride: 38 });
    const compact = { ...DEFAULT_DISPLAY, density: "compact" } as const;
    expect(libraryLayout(996, "list", compact, 18).rowHeight).toBeLessThan(36);
    expect(libraryLayout(996, "grid", compact, 28).infoHeight).toBeGreaterThan(libraryLayout(996, "grid", compact, 18).infoHeight);
  });

  it("anchors the same game and preserves spacer height across reflows", () => {
    const count = 10_003;
    const previous = { columns: 4, stride: 224, top: 224 * 1201 + 84 };
    const game = 4 * 1201;
    for (const mode of ["grid", "list"] as const) {
      for (const density of ["compact", "comfortable"] as const) {
        for (let coverWidth = COVER_WIDTH.min; coverWidth <= COVER_WIDTH.max; coverWidth += COVER_WIDTH.step) {
          const { columns, stride } = libraryLayout(1100, mode, { density, coverWidth }, 22);
          const top = anchoredScrollTop(previous, columns, stride);
          expect(Math.floor(top / stride)).toBe(Math.floor(game / columns));
          const range = virtualWindow(count, columns, stride, top, 900);
          expect(range.start).toBeLessThanOrEqual(game);
          expect(range.end).toBeGreaterThan(game);
          expect(range.end - range.start).toBeLessThan(100);
          const mounted = Math.ceil((range.end - range.start) / columns);
          expect(range.paddingTop + mounted * stride + range.paddingBottom).toBe(Math.ceil(count / columns) * stride);
          expect(virtualWindow(count, columns, stride, count * stride, 900).end).toBe(count);
        }
      }
    }
  });
});

it.each([
  ["it-IT", "Aspetto della libreria", "Salvataggi", "In corso", "1,5h"],
  ["en-US", "Library display", "Save files", "Playing", "1.5h"],
])("renders the menu and game metadata in %s", async (locale, label, saves, status, playtime) => {
  vi.stubGlobal("navigator", { language: locale });
  vi.stubGlobal("localStorage", { getItem: (key: string) => {
    if (key === "repressurizer-game-status") return '{"42":"playing"}';
    if (key === "repressurizer-game-tags") return '{"42":["Co-op","RPG","Puzzle"]}';
    return null;
  } });
  const { t } = await import("../../lib/i18n");
  await vi.waitFor(() => expect(t("status.playing")).toBe(status));
  const { GameCard } = await import("./GameCard");
  const { LibraryDisplayMenu } = await import("./LibraryDisplayMenu");
  const game = { appid: 42, name: "A very long game title", playtime_forever: 90, img_icon_url: null, rtime_last_played: 0 };
  const card = renderToStaticMarkup(<GameCard game={game} onContextMenu={vi.fn()} onDoubleClick={vi.fn()} />);
  expect(card).toContain(status);
  expect(card).toContain(playtime);
  expect(card).toContain(`${saves} · ${game.name}`);
  expect(card).toContain('title="Co-op, RPG, Puzzle"');
  expect(renderToStaticMarkup(<LibraryDisplayMenu />)).toContain(`aria-label="${label}"`);
});

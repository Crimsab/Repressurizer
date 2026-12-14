import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Organize } from "./Organize";
import { noFeedback, type Feedback } from "./arrange";
import { correct } from "./arrangeRules";
import { localKey, useLocal } from "./useLocal";

vi.mock("./Cover", () => ({ Cover: () => null }));
vi.mock("../../stores/familyStore", () => ({ useFamilyStore: () => undefined }));
vi.mock("../../stores/categoryStore", () => ({
  useCategoryStore: () => [
    { key: "a", id: "a", name: "Puzzle", added: [1, 2], removed: [] },
    { key: "b", id: "b", name: "Other", added: [4], removed: [] },
  ],
}));
vi.mock("../../stores/gameStore", () => ({
  useGameStore: (select: (state: unknown) => unknown) => select({
    games: Object.fromEntries(["Arc", "Shift", "Arc Deluxe Edition", "Maze"].map((name, i) =>
      [i + 1, { appid: i + 1, name, playtime_forever: 0, rtime_last_played: 0 }])),
    details: {},
  }),
}));
vi.mock("../../stores/tagsStore", () => ({
  useTagsStore: () => ({ 1: ["Logic"], 2: ["Logic"], 3: ["Logic"] }),
}));

function render(account: string, italian: boolean, initialDoctor = false) {
  return renderToStaticMarkup(createElement(Organize, {
    account, it: italian, initialDoctor, demo: false, onGame: vi.fn(), onPlay: vi.fn(),
  }));
}

describe("Organize in the classic library", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders the score, explanation and actions in the selected language", () => {
    const english = render("one", false);
    expect(english).toContain("100/100 · High confidence");
    expect(english).toContain("matches 2 of 2 examples");
    expect(english).toContain("Use as example");
    const italian = render("two", true);
    expect(italian).toContain("100/100 · Alta affidabilità");
    expect(italian).toContain("Simula regole");
    expect(italian).toContain("Escludi");
  });

  it("renders edition groups, clean-up filters and no preselected titles", () => {
    const html = render("one", true, true);
    expect(html).toContain("Arc (2)");
    expect(html).toContain("Arc Deluxe Edition");
    expect(html).toContain("Mai usati");
    expect(html).toContain("Senza categoria");
    expect(html).not.toContain('checked=""');
  });

  it("persists corrections and undoes reset for the current profile only", () => {
    const memory = new Map<string, string>([[localKey("one", "arrange-exclude-a"), '{"value":[3]}']]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
    });
    function snapshot() {
      let state!: ReturnType<typeof useLocal<Feedback>>;
      function Read() {
        state = useLocal<Feedback>("one", "arrange-feedback-a", { positive: [], excluded: [3] });
        return null;
      }
      renderToStaticMarkup(createElement(Read));
      return state;
    }
    expect(render("one", false)).not.toContain("Arc Deluxe Edition");
    expect(render("two", false)).toContain("Arc Deluxe Edition");
    snapshot()[1](correct(snapshot()[0], 3, "positive"));
    expect(render("one", false)).toContain("Your example");
    snapshot()[1](noFeedback);
    expect(render("one", false)).toContain("Undo correction");
    snapshot()[2]?.();
    expect(render("one", true)).toContain("Esempio scelto");
    expect(render("two", true)).not.toContain("Esempio scelto");
    expect(snapshot()[2]).toBeNull();
  });
});

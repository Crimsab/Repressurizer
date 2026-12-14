import { describe, expect, it } from "vitest";
import { gameLinks } from "../../lib/libraryLinks";
import { DEFAULT_TOOLBAR_ORDER, pinnedSettings, toolSections } from "../../lib/toolbarTools";
import { parseNaturalSearch } from "../../lib/naturalSearch";
import { suggestSearch } from "./suggestSearch";
import { toolDestination } from "../studio/libraryTools";

describe("library shortcuts", () => {
  it("shows each configured tool in exactly one group", () => {
    expect(toolSections.flatMap(([, ids]) => [...ids]).sort()).toEqual([...DEFAULT_TOOLBAR_ORDER].sort());
  });
  it("makes pins visible at capacity and returns overflow to the menu", () => {
    const base = DEFAULT_TOOLBAR_ORDER.slice(0, 8);
    const full = pinnedSettings(DEFAULT_TOOLBAR_ORDER, base, ["history"], 8, "history");
    expect(full.toolbarPinnedToolIds).toEqual([...base.slice(0, 7), "history"]);
    expect(full.toolbarVisibleCount).toBe(8);
    expect(full.toolbarHiddenToolIds).toEqual([]);
    expect(pinnedSettings(DEFAULT_TOOLBAR_ORDER, [], [], 0, "saves").toolbarVisibleCount).toBe(1);
  });
  it("routes directly to the searched tab and keeps empty searches neutral", () => {
    expect(toolDestination("progress", "Wrapped")).toBe("wrapped");
    expect(toolDestination("catalog", "Edizioni")).toBe("editions");
    expect(toolDestination("lists", "")).toBeUndefined();
  });
  it("only generates external links for normal Steam ids", () => {
    expect(gameLinks(620)?.wiki).toBe("https://www.pcgamingwiki.com/api/appid.php?appid=620");
    expect(gameLinks(620)?.database).toBe("https://steamdb.info/app/620/");
    for (const id of [0, 1.5, -1, NaN, 2 ** 31]) expect(gameLinks(id)).toBeNull();
  });
  it("suggests valid operators and complete natural queries", () => {
    expect(suggestSearch("portal gen", true)).toContain("portal genre:RPG");
    for (const [prefix, italian] of [
      ["gio", true],
      ["unpl", false],
      ["giochi v", true],
      ["giochi c", true],
      ["giochi n", true],
    ] as const) {
      const suggestions = suggestSearch(prefix, italian);
      expect(suggestions.length).toBeGreaterThan(0);
      for (const phrase of suggestions) expect(parseNaturalSearch(phrase), phrase).toMatchObject({ text: "" });
    }
  });
});

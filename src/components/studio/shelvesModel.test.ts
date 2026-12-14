import { describe, expect, it } from "vitest";
import { matchesFilter, parseSearchQuery } from "../../lib/search";
import type { OwnedGame, GameDetails, SteamCollection } from "../../lib/types";
import {
  folderPath,
  initialLayout,
  moveFolder,
  parentPaths,
  reorder,
  ruleResults,
  type Rule,
} from "./shelvesModel";
import { localKey } from "./useLocal";

const games: OwnedGame[] = ["Portal", "Portal 2", "Hades", "東京"].map((name, i) => ({
  name,
  appid: i + 1,
  img_icon_url: null,
  rtime_last_played: 0,
  playtime_forever: i % 2 ? 70 : 0,
}));
const rule: Rule = {
  id: "rule:1",
  name: "Test",
  lines: ["Portal", "hours:0"],
  any: false,
  include: [],
  exclude: [],
};
function ids(patch: Partial<Rule> = {}) {
  return ruleResults(games, { ...rule, ...patch }, (g, f) => matchesFilter(g, undefined, {}, {}, {}, f)).map(
    (g) => g.appid,
  );
}
describe("shelf rules and search index", () => {
  it("uses the same operators in both group modes", () => {
    expect(ids()).toEqual([1]);
    expect(ids({ any: true })).toEqual([1, 2, 3]);
    expect(ids({ include: [4, 999], exclude: [1] })).toEqual([4]);
    expect(ids({ lines: ["", " "] })).toEqual([]);
  });
  it("keeps Unicode titles selective", () => {
    expect(ids({ lines: ["東京"] })).toEqual([4]);
    expect(ids({ lines: ["北海道"] })).toEqual([]);
  });
  it("refreshes the index on status, tags, name or metadata change", () => {
    const owned = { ...games[0] };
    const f = parseSearchQuery("Strategy");
    const has = (details?: GameDetails, tags: string[] = []) =>
      matchesFilter(owned, details, {}, { 1: tags }, {}, f);
    expect(has()).toBe(false);
    expect(has({ genres: ["Strategy"] } as GameDetails)).toBe(true);
    expect(has()).toBe(false);
    expect(has(undefined, ["Strategy"])).toBe(true);
    expect(has()).toBe(false);
    owned.name = "Strategy";
    expect(has()).toBe(true);
    expect(matchesFilter(owned, undefined, { 1: "playing" }, {}, {}, parseSearchQuery("playing"))).toBe(true);
    expect(matchesFilter(owned, undefined, {}, {}, {}, parseSearchQuery("playing"))).toBe(false);
  });
  it("renames only exact branches and promotes children when dissolved", () => {
    const paths = { "steam:a": "A / B", "rule:x": "AB", "rule:y": "A" };
    const tree = { ...initialLayout, folders: ["A", "A / B", "AB"], paths };
    expect(folderPath(" / A// B ")).toBe("A / B");
    expect(parentPaths("A/B/C")).toEqual(["A", "A / B", "A / B / C"]);
    expect(moveFolder(tree, "A", "C").paths).toEqual({ "steam:a": "C / B", "rule:x": "AB", "rule:y": "C" });
    expect(moveFolder(tree, "A", "").paths).toEqual({ "steam:a": "B", "rule:x": "AB", "rule:y": "" });
    expect(tree.paths["steam:a"]).toBe("A / B");
  });
  it("never edits a real collection when ordering shelves", () => {
    const original = { key: "steam:a", added: [1, 2] } as SteamCollection;
    const order = [original.key, rule.id];
    expect(reorder(order, rule.id, -1)).toEqual([rule.id, original.key]);
    expect(reorder(order, rule.id, 1)).toBe(order);
    expect(order).toEqual([original.key, rule.id]);
  });
  it("separates account data even when ids contain colons", () => {
    expect(localKey("a:b", "c")).not.toBe(localKey("a", "b:c"));
  });
});

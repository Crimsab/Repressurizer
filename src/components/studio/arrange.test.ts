import { beforeEach, describe, expect, it, vi } from "vitest";
import { possibleDuplicateAppIds } from "../../lib/gameIdentity";
import { invalidateRuntime } from "../../lib/runtimeGeneration";
import type { GameDetails, OwnedGame, SteamCollection } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { defaults, filterSuggestions, inspectCollections, inspectTitles, suggest } from "./arrange";
import { preview, stage, undoStage } from "./arrangeChanges";

vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: { getState: () => ({ steamPath: "test", steamId3: "1", steamId64: "2" }) },
}));

function collection(key: string, added: number[]): SteamCollection {
  return { id: key, key, name: key, added, removed: [], timestamp: 0, is_dynamic: false, is_deleted: false };
}

function game(appid: number, name = "Game " + appid): OwnedGame {
  return { appid, name, playtime_forever: 0, img_icon_url: null, rtime_last_played: 0 };
}

function details(tags: string[], genres: string[]) {
  return { tags, genres } as GameDetails;
}

describe("AutoCat from examples", () => {
  const games = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(id => [id, game(id)]));
  const source = { ...collection("Music", [1, 2, 1, 7]), removed: [6] };
  const data = {
    1: details(["Rock", "ROCK", "funk"], ["Rhythm"]),
    2: details(["rock"], ["Action"]),
    3: details(["Rock", "Funk"], ["Rhythm"]),
    4: details([], ["Action"]),
    5: details(["pop"], []),
    6: details(["rock"], ["Rhythm"]),
  };
  const localTags = { 5: [" rock "] };

  it("counts unique examples once, skips missing data and explains the strongest match per field", () => {
    const { suggestions, examples } = suggest(games, data, localTags, source, defaults);
    expect(examples).toBe(2);
    expect(suggestions.map(s => [s.id, s.score])).toEqual([[3, 79], [5, 57], [4, 21]]);
    expect(suggestions[0].matches).toEqual([
      { field: "tags", label: "Rock", hits: 2 },
      { field: "genres", label: "Rhythm", hits: 1 },
    ]);
  });

  it("retains exclusions while changing weights and minimum score", () => {
    const excluded = [3];
    const first = suggest(games, data, localTags, source, defaults);
    expect(filterSuggestions(first.suggestions, 30, excluded).map(s => s.id)).toEqual([5]);
    const second = suggest(games, data, localTags, source, { ...defaults, tags: 0 });
    expect(filterSuggestions(second.suggestions, 1, excluded).map(s => s.id)).toEqual([4]);
    expect(filterSuggestions(second.suggestions, 1, []).map(s => s.id)).toEqual([3, 4]);
    expect(excluded).toEqual([3]);
  });

  it("returns no guesses with no evidence", () => {
    expect(suggest(games, {}, {}, source, defaults)).toEqual({ examples: 0, suggestions: [] });
    expect(suggest(games, data, localTags, source, { tags: 0, genres: 0, developers: 0, categories: 0 }).suggestions).toEqual([]);
  });
});

describe("Library Doctor", () => {
  it("keeps duplicate identities aligned with library filters and flags likely extras by title", () => {
    const games = [
      "Game", "Game (2009)", "Game Remastered", "GAME 3", "Game 3 – Ultimate Edition",
      "Game 4", "Game 4 Dedicated Server", "Team SDK", "Team Demo", "工具", "Steam Linux Runtime",
      "Café", "Cafe", "Map Editor", "Cloudy", "Grand Theft Auto III", "Grand Theft Auto III Remaster",
    ].map((name, i) => game(i + 1, name));
    const { duplicates, tools } = inspectTitles(games);
    expect(new Set(duplicates)).toEqual(possibleDuplicateAppIds(games));
    expect(tools).toEqual([7, 8, 9, 11, 14]);
  });

  it("ignores unknown placeholders and groups exact matches in non-Latin titles", () => {
    const games = ["Unknown (#1)", "Unknown (#2)", "遊戲", "遊戲"].map((name, i) => game(i + 1, name));
    expect(inspectTitles(games).duplicates).toEqual([3, 4]);
  });

  it("uses only active static memberships and finds exact and 80% similarities", () => {
    const { similar, categorized, empty } = inspectCollections([
      collection("a", [1, 2, 3, 4]), collection("b", [1, 2, 3, 4, 5, 5]),
      collection("c", [4, 1, 2, 3]), collection("d", []),
      { ...collection("e", [6]), is_dynamic: true }, { ...collection("f", []), is_deleted: true },
    ]);
    expect(similar.map(pair => [pair.common, pair.union])).toEqual([[4, 4], [4, 5]]);
    expect([...categorized.keys()]).toEqual([1, 2, 3, 4, 5]);
    expect(empty.map(c => c.key)).toEqual(["d"]);
  });

  it("matches an exact comparison on overlapping collections with different sizes and ordering", () => {
    const collections = Array.from({ length: 60 }, (_, i) =>
      collection(String(i), Array.from({ length: 17 + i % 11 }, (_, j) => (j + i) % 35).reverse()));
    const expected = new Set<string>();
    const label = (a: SteamCollection, b: SteamCollection) => [a.key, b.key].sort().join("/");
    for (const [i, a] of collections.entries()) {
      for (const b of collections.slice(i + 1)) {
        const union = new Set([...a.added, ...b.added]).size;
        if ((a.added.length + b.added.length - union) / union >= 0.8) expected.add(label(a, b));
      }
    }
    const { similar } = inspectCollections(collections);
    expect(new Set(similar.map(pair => label(pair.a, pair.b)))).toEqual(expected);
  });

  it("indexes a single representative when thousands of collections are identical", () => {
    const collections = Array.from({ length: 3000 }, (_, i) => collection(String(i), [8, 7, 9]));
    expect(inspectCollections(collections).similar).toHaveLength(collections.length - 1);
  });
});

describe("review and staging", () => {
  const store = useCategoryStore.getState;
  beforeEach(() => {
    store().setCollections([
      collection("A", [1, 2]), collection("B", [2, 3]), collection("C", []), collection("D", []),
      { ...collection("dynamic", []), is_dynamic: true }, { ...collection("deleted", []), is_deleted: true },
    ]);
  });

  it("previews only selected new games and undoes a single step without losing a previous draft", () => {
    store().renameCategory("B", "Draft");
    const before = store();
    const review = preview({ kind: "add", target: before.collections[0], ids: [2, 5, 5] })!;
    expect(review.ids).toEqual([5]);
    expect(store()).toBe(before);
    const after = stage(review)!;
    expect(store().collections[0].added).toEqual([1, 2, 5]);
    expect(store()._saved).toBe(before._saved);
    expect(stage(review)).toBeNull();
    undoStage(after);
    expect(store().collections).toBe(before.collections);
    expect(store().dirty).toBe(true);
  });

  it("previews merge differences and preserves all members, including IDs absent from the game store", () => {
    const [target, source] = store().collections;
    const review = preview({ kind: "merge", target, source })!;
    expect(review.ids).toEqual([3]);
    const after = stage(review)!;
    expect(store().collections[0].added).toEqual([1, 2, 3]);
    expect(store().collections.some(c => c.key === "B")).toBe(false);
    undoStage(after);
    expect(store().dirty).toBe(false);
  });

  it("only deletes selected empty static collections as one step", () => {
    const before = store().collections;
    const [a, , c, d, dynamic, deleted] = before;
    for (const invalid of [a, dynamic, deleted]) {
      expect(preview({ kind: "deleteEmpty", targets: [c, invalid] })).toBeNull();
    }
    for (const target of [dynamic, deleted]) {
      expect(preview({ kind: "add", target, ids: [10] })).toBeNull();
    }
    const after = stage(preview({ kind: "deleteEmpty", targets: [c, d] })!)!;
    expect(store().collections.map(x => x.key)).toEqual(["A", "B", "dynamic", "deleted"]);
    undoStage(after);
    expect(store().collections).toBe(before);
  });

  it("creates collections and removes only selected memberships without touching other collections", () => {
    expect(preview({ kind: "create", name: " a ", ids: [2] })).toBeNull();
    const created = stage(preview({ kind: "create", name: " Tools ", ids: [2] })!)!;
    expect(store().collections.at(-1)).toMatchObject({ name: "Tools", added: [2] });
    const removed = stage(preview({ kind: "remove", target: store().collections[0], ids: [2, 8] })!)!;
    expect(store().collections[0].added).toEqual([1]);
    expect(store().collections[1].added).toEqual([2, 3]);
    undoStage(created);
    expect(store().collections).toBe(removed.collections);
  });

  it("refuses ambiguous imported keys that would delete more than the reviewed empty collection", () => {
    store().setCollections([collection("A", []), collection("A", [1])]);
    expect(preview({ kind: "deleteEmpty", targets: [store().collections[0]] })).toBeNull();
    expect(store().collections).toHaveLength(2);
  });

  it("rejects stale previews after edits, baseline changes or profile switches", () => {
    function draft() { return preview({ kind: "add", target: store().collections[0], ids: [5] })!; }
    const first = draft();
    store().renameCategory("B", "Draft");
    expect(stage(first)).toBeNull();
    const second = draft();
    store().markClean();
    expect(stage(second)).toBeNull();
    const third = draft();
    invalidateRuntime();
    expect(stage(third)).toBeNull();
    expect(store().collections[0].added).toEqual([1, 2]);
  });
});

import { describe, expect, it } from "vitest";
import type { GameDetails, OwnedGame, SteamCollection } from "../../lib/types";
import { parseSearchQuery } from "../../lib/search";
import { matchesSavedAdvancedFilter, type SavedAdvancedFilter } from "../../stores/advancedFilterStore";
import { useGameStore, type FilterState } from "../../stores/gameStore";
import {
  createLibraryFilter,
  recentCutoff,
  type LibraryCriteria,
  type LibraryData,
} from "../games/libraryFilter";
import { captureSearch, hasConditions, searchConditions, type SavedSearch } from "./savedSearch";
import { continuePlaying, evaluateRule, type Rule } from "./shelvesModel";

function collection(key: string, added: number[]): SteamCollection {
  return {
    key,
    id: key,
    name: "Group " + key,
    added,
    removed: [],
    timestamp: 0,
    is_deleted: false,
    is_dynamic: false,
  };
}
const games: OwnedGame[] = ["Final Fantasy VII", "Final Fantasy VII Remake", "Hades", "Local", "Secret"].map(
  (name, i) => ({
    appid: i + 1,
    name,
    playtime_forever: i === 1 ? 240 : 0,
    rtime_last_played: 0,
    is_collection_only: i === 3,
    img_icon_url: null,
  }),
);
const preset: SavedAdvancedFilter = {
  id: "p",
  name: "Weekend",
  allowCategoryKeys: ["a", "b"],
  requireCategoryKeys: ["a"],
  excludeCategoryKeys: ["b"],
  hidden: "exclude",
  uncategorized: "any",
  createdAt: 0,
  updatedAt: 0,
};
const data: LibraryData = {
  collections: [collection("a", [1, 2, 5]), collection("b", [2, 3]), collection("hidden", [5])],
  statuses: { 1: "playing", 2: "beaten" },
  tags: { 1: ["rpg", "turn"], 2: ["rpg"] },
  reviews: {},
  details: {
    1: {
      store_release_date: "1997",
      release_date: "2013",
      metacritic_score: 90,
      platforms: { windows: true, mac: false, linux: false },
    } as GameDetails,
  },
  achievements: { 1: { achieved: 1, total: 4, achievements: [] } },
  hltbData: { 1: { main_story: 9, main_extra: 22, completionist: null } },
  installedAppIds: new Set([1, 2]),
  duplicateAppIds: new Set([1, 3]),
  delistedAppIds: new Set([2]),
};
function snapshot(filters: Partial<FilterState> = {}, patch: Partial<LibraryCriteria> = {}) {
  return captureSearch(
    {
      category: "all",
      filters: { ...useGameStore.getInitialState().filters, ...filters },
      advanced: null,
      hideCollectionOnlyGames: true,
      hltbTimeMode: "main_story",
      ...patch,
    },
    data.collections,
  );
}
function results(search: SavedSearch, lines = [""], patch: Partial<Rule> = {}, library = data) {
  const rule = { id: "r", name: "R", lines, any: false, include: [], exclude: [], search, ...patch };
  const evaluated = evaluateRule(games, games.slice(0, 3), library, () => false, rule);
  return evaluated.results.map((g) => g.appid);
}

describe("saved library search", () => {
  it("persists unplayed only alongside Final Fantasy and removes it independently", () => {
    const search = JSON.parse(JSON.stringify(snapshot({ onlyUnplayed: true })));
    expect(results(search, ["Final Fantasy"])).toEqual([1]);
    expect(searchConditions(search, true)[0].label).toBe("Solo non giocati");
    const chip = searchConditions(search, false)[0];
    expect(chip.label).toBe("Unplayed only");
    expect(results(chip.remove(), ["Final Fantasy"])).toEqual([1, 2]);
    expect(results(search)).toEqual([1, 3]);
    expect(results(chip.remove())).toEqual([]);
    expect(hasConditions(snapshot())).toBe(false);
  });
  it("keeps all toolbar filters mandatory across OR lines, with explicit manual overrides", () => {
    const search = snapshot({ statuses: ["playing", "beaten"], tagFilter: ["rpg", "turn"] });
    expect(results(search, ["Final Fantasy", "Hades"], { any: true })).toEqual([1]);
    expect(results(search, [""], { include: [2, 3, 5], exclude: [1, 3] })).toEqual([2]);
    expect(results(search, [""], {}, { ...data, statuses: {} })).toEqual([]);
  });
  it("copies preset definitions, arrays and names, following live memberships by key", () => {
    const original = structuredClone(preset);
    const statuses: FilterState["statuses"] = ["playing", "beaten"];
    const search = snapshot({ statuses }, { category: "a", advanced: original });
    statuses.length = 0;
    original.excludeCategoryKeys.length = 0;
    original.name = "Changed";
    expect(search.filters.statuses).toEqual(["playing", "beaten"]);
    expect(results(search)).toEqual([1]);
    const chips = searchConditions(search, false);
    expect(chips.map((c) => c.preset)).toContain("Weekend");
    const withoutExclusion = chips.find((c) => c.label === "Exclude Group b")!.remove();
    expect(results(withoutExclusion)).toEqual([1, 2]);
    expect(withoutExclusion.advanced?.requireCategoryKeys).toEqual(["a"]);
    expect(
      searchConditions(search, true)
        .map((c) => c.label)
        .join(" "),
    ).toContain("Escludi Group b");
    const changed = { ...data, collections: [collection("a", [2]), collection("b", [1])] };
    expect(results(search, [""], {}, changed)).toEqual([2]);
  });
  it("never expands a missing category, exclusion, preset or installation scan to the whole library", () => {
    const missing = { ...data, collections: [collection("a", [1])], installedAppIds: undefined };
    for (const search of [
      snapshot({}, { category: "b" }),
      snapshot({}, { advanced: { ...preset, allowCategoryKeys: [] } }),
      snapshot({}, { missingPreset: "lost" }),
      snapshot({ installation: "not_installed" }),
    ]) {
      expect(results(search, ["Final Fantasy"], { include: [1] }, missing)).toEqual([]);
      expect(createLibraryFilter(missing, search).unavailable).toBeTruthy();
    }
  });
  it("matches the classic advanced filter for all special states and category groups", () => {
    for (const hidden of ["any", "require", "exclude"] as const) {
      for (const uncategorized of ["any", "require", "exclude"] as const) {
        for (const base of [preset, { ...preset, allowCategoryKeys: [], requireCategoryKeys: [] }]) {
          const advanced = { ...base, hidden, uncategorized };
          const filter = createLibraryFilter(data, snapshot({}, { advanced }));
          for (const game of games) {
            expect(filter.accepts(game)).toBe(
              matchesSavedAdvancedFilter(game.appid, advanced, data.collections),
            );
          }
        }
      }
    }
  });
  it("preserves category scope including hidden and collection-only games", () => {
    expect(results(snapshot({}, { category: "hidden" }))).toEqual([5]);
    expect(results(snapshot({}, { category: "a" }))).toEqual([1, 2, 5]);
    expect(results(snapshot({}, { category: "backlog" }))).toEqual([1, 3]);
    expect(results(snapshot({ onlyCollectionOnly: true }))).toEqual([4]);
    expect(results(snapshot({}, { category: "uncategorized", hideCollectionOnlyGames: false }))).toEqual([4]);
    expect(results(snapshot({}, { category: "shelves" }), ["Hades"])).toEqual([3]);
  });
  it("uses the same bounds, platform alternatives and HLTB mode as the grid", () => {
    const search = snapshot({
      minHours: 0,
      maxHours: 0,
      installation: "installed",
      platforms: ["mac", "windows"],
      minHltbHours: 9,
      maxHltbHours: 9,
      minReleaseYear: 1997,
      maxReleaseYear: 1997,
      minMetacritic: 90,
      maxMetacritic: 90,
      minAchievementPct: 25,
      maxAchievementPct: 25,
    });
    const grid = createLibraryFilter(data, search);
    const query = parseSearchQuery("hltb:<10");
    expect(games.filter((g) => grid.inScope(g) && grid.accepts(g) && grid.match(g, query))).toEqual([
      games[0],
    ]);
    expect(results(search, ["hltb:<10"])).toEqual([1]);
    expect(results({ ...search, hltbTimeMode: "main_extra" })).toEqual([]);
    expect(results(snapshot({ onlyDelisted: true, onlyMissingDetails: true }))).toEqual([2]);
    expect(results(snapshot({ onlyPossibleDuplicates: true, installation: "not_installed" }))).toEqual([3]);
  });
  it("applies family eligibility to both the category and the toolbar flag", () => {
    const familyGame = {
      ...games[0],
      owner_steamids: ["owner"],
      img_icon_hash: null,
      app_type: 1,
      is_non_game: false,
      is_owned_by_current_user: false,
      is_family_shared: true,
      exclude_reason: 0,
    };
    const library = {
      ...data,
      familyApps: { 1: familyGame, 2: { ...familyGame, ...games[1], exclude_reason: 1 } },
    };
    expect(results(snapshot({}, { category: "steam-family" }), [""], {}, library)).toEqual([1]);
    expect(results(snapshot({ onlyFamilyShared: true }), [""], {}, library)).toEqual([1]);
  });
  it("leaves hidden and removed games out of diary matches", () => {
    expect(results(snapshot({}, { category: "hidden" }), ["diary:backlog"])).toEqual([]);
    expect(results(snapshot(), ["diary:backlog"], {}, { ...data, removedFromDiary: [3] })).toEqual([]);
  });
  it("keeps only games played within 30 days or still playing, excluding terminal states", () => {
    const cutoff = recentCutoff();
    const list = games.map((g, i) => ({
      ...g,
      rtime_last_played: i === 0 ? 0 : i === 1 ? cutoff : cutoff + 500,
    }));
    expect(continuePlaying(list, { 1: "playing", 4: "completed", 5: "abandoned" })).toEqual([
      list[0],
      list[2],
    ]);
    expect(continuePlaying(list, { 3: "beaten", 4: "completed", 5: "abandoned" })).toEqual([]);
  });
});

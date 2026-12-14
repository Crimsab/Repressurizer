import { extractReleaseYear, matchesFilter, type MatchContext, type SearchFilter } from "../../lib/search";
import { getHltbHours } from "../../lib/hltb";
import { bestAvailableReleaseDate } from "../../lib/releaseDates";
import type { GameDetails, HltbTimeMode, OwnedGame, SteamCollection } from "../../lib/types";
import type { SavedAdvancedFilter } from "../../stores/advancedFilterStore";
import type { FilterState } from "../../stores/gameStore";
import type { GameStatus } from "../../stores/statusStore";
import type { DiaryEntry } from "../../stores/diaryStore";
import type { GameReview } from "../../stores/reviewStore";
import { getDiaryStatus } from "../diary/diaryShared";

export interface LibraryCriteria {
  category: string | null;
  filters: FilterState;
  advanced: SavedAdvancedFilter | null;
  missingPreset?: string;
  hideCollectionOnlyGames: boolean;
  hltbTimeMode: HltbTimeMode;
}

export interface LibraryData extends MatchContext {
  collections: SteamCollection[];
  details: Record<number, GameDetails>;
  statuses: Record<number, GameStatus>;
  tags: Record<number, string[]>;
  reviews: Record<number, GameReview>;
  diaryEntries?: Record<number, DiaryEntry> | null;
  removedFromDiary?: number[] | null;
}

export const recentCutoff = () => Math.floor(Date.now() / 1000) - 30 * 86400;

export function advancedKeys(filter: SavedAdvancedFilter) {
  return [...filter.allowCategoryKeys, ...filter.requireCategoryKeys, ...filter.excludeCategoryKeys];
}

export function isLibraryCategory(key: string) {
  return ["all", "uncategorized", "backlog", "recently-played", "steam-family", "hidden"].includes(key);
}

function userCollection(c: SteamCollection) {
  return (
    !c.is_dynamic &&
    !c.is_deleted &&
    c.id !== "hidden" &&
    c.id !== "favorite" &&
    c.key !== "user-collections.hidden" &&
    c.key !== "user-collections.favorite"
  );
}

// Index only the requested memberships once per filter, never scan Steam collections per game.
function advancedPredicate(filter: SavedAdvancedFilter, collections: SteamCollection[], hidden: Set<number>) {
  const keys = new Set(advancedKeys(filter));
  const members = new Map<string, Set<number>>();
  const categorized = filter.uncategorized === "any" ? null : new Set<number>();
  for (const c of collections) {
    if (!userCollection(c)) continue;
    if (keys.has(c.key)) members.set(c.key, new Set(c.added));
    if (categorized) for (const id of c.added) categorized.add(id);
  }
  if (keys.size !== members.size) return null;
  const sets = (names: string[]) => names.map((key) => members.get(key)!);
  const allow = sets(filter.allowCategoryKeys);
  const requireAll = sets(filter.requireCategoryKeys);
  const exclude = sets(filter.excludeCategoryKeys);
  return (id: number) =>
    (filter.hidden === "any" || hidden.has(id) === (filter.hidden === "require")) &&
    (!categorized || categorized.has(id) === (filter.uncategorized === "exclude")) &&
    (!allow.length || allow.some((group) => group.has(id))) &&
    requireAll.every((group) => group.has(id)) &&
    !exclude.some((group) => group.has(id));
}

function within(value: number | null | undefined, min: number | null, max: number | null) {
  return value != null && (min == null || value >= min) && (max == null || value <= max);
}

export function createLibraryFilter(data: LibraryData, criteria: LibraryCriteria) {
  const { filters: f, category, advanced, hltbTimeMode } = criteria;
  const { collections, statuses, details, tags } = data;
  const hidden = new Set(
    collections.find((c) => c.id === "hidden" || c.key === "user-collections.hidden")?.added,
  );
  const cutoff = recentCutoff();
  const categorized = category === "uncategorized" ? new Set(collections.flatMap((c) => c.added)) : null;
  const custom = category && !isLibraryCategory(category);
  const collection = custom ? collections.find((c) => c.key === category && !c.is_deleted) : null;
  const members = collection && new Set(collection.added);
  const preset = advanced && advancedPredicate(advanced, collections, hidden);
  const missingCategory =
    custom && !members
      ? category
      : advanced && !preset
        ? advancedKeys(advanced).find((key) => !collections.some((c) => c.key === key && userCollection(c)))
        : undefined;
  const unavailable =
    criteria.missingPreset != null
      ? "preset"
      : missingCategory != null
        ? "category"
        : f.installation !== "all" && !data.installedAppIds
          ? "installation"
          : null;

  function shared(id: number) {
    const app = data.familyApps?.[id];
    return !!app?.is_family_shared && app.exclude_reason === 0;
  }
  function inScope(game: OwnedGame) {
    if (unavailable) return false;
    if (criteria.hideCollectionOnlyGames && !f.onlyCollectionOnly && game.is_collection_only) return false;
    const id = game.appid;
    if (members) return members.has(id);
    if (category === "hidden") return hidden.has(id);
    if (hidden.has(id)) return false;
    if (categorized) return !categorized.has(id);
    if (category === "backlog") return game.playtime_forever === 0;
    if (category === "recently-played") return game.rtime_last_played > cutoff;
    if (category === "steam-family") return shared(id);
    return true;
  }
  function accepts(game: OwnedGame) {
    const id = game.appid;
    if (f.installation !== "all" && data.installedAppIds?.has(id) !== (f.installation === "installed"))
      return false;
    if (
      f.onlyUnplayed
        ? game.playtime_forever !== 0
        : !within(game.playtime_forever / 60, f.minHours, f.maxHours)
    )
      return false;
    if (f.statuses.length && !f.statuses.includes(statuses[id] ?? "none")) return false;
    if (f.tagFilter.length && !f.tagFilter.every((tag) => tags[id]?.includes(tag))) return false;
    if (f.onlyFamilyShared && !shared(id)) return false;
    if (f.onlyPossibleDuplicates && !data.duplicateAppIds?.has(id)) return false;
    if (f.onlyMissingDetails && details[id]) return false;
    if (f.onlyDelisted && !data.delistedAppIds?.has(id)) return false;
    if (f.onlyCollectionOnly && !game.is_collection_only) return false;
    if (f.minHltbHours != null || f.maxHltbHours != null) {
      if (!within(getHltbHours(data.hltbData?.[id], hltbTimeMode), f.minHltbHours, f.maxHltbHours))
        return false;
    }
    if (f.minReleaseYear != null || f.maxReleaseYear != null) {
      const year = extractReleaseYear(bestAvailableReleaseDate(details[id]));
      if (!within(year, f.minReleaseYear, f.maxReleaseYear)) return false;
    }
    if (f.platforms.length && !f.platforms.some((key) => details[id]?.platforms?.[key])) return false;
    if (f.minMetacritic != null || f.maxMetacritic != null) {
      if (!within(details[id]?.metacritic_score, f.minMetacritic, f.maxMetacritic)) return false;
    }
    if (f.minAchievementPct != null || f.maxAchievementPct != null) {
      const summary = data.achievements?.[id];
      if (
        !summary ||
        summary.total <= 0 ||
        !within((summary.achieved / summary.total) * 100, f.minAchievementPct, f.maxAchievementPct)
      )
        return false;
    }
    return !preset || preset(id);
  }
  const match = createSearchMatcher(data, hltbTimeMode, hidden);
  return { inScope, accepts, match, unavailable, missingCategory };
}

export function createSearchMatcher(data: LibraryData, hltbTimeMode: HltbTimeMode, hidden: Set<number>) {
  const diaryStatuses: MatchContext["diaryStatuses"] = {};
  const context: MatchContext = {
    hltbTimeMode,
    hltbData: data.hltbData,
    achievements: data.achievements,
    familyApps: data.familyApps,
    protonDb: data.protonDb,
    installedAppIds: data.installedAppIds,
    diaryStatuses,
    get duplicateAppIds() {
      return data.duplicateAppIds;
    },
    get delistedAppIds() {
      return data.delistedAppIds;
    },
  };
  let removed: Set<number> | undefined;
  return (game: OwnedGame, filter: SearchFilter) => {
    const id = game.appid;
    if (filter.diaryStatus) {
      removed ??= new Set(data.removedFromDiary);
      if (hidden.has(id) || removed.has(id)) return false;
      diaryStatuses[id] ??= getDiaryStatus(game, data.statuses[id] ?? "none", data.diaryEntries?.[id]);
    }
    return matchesFilter(game, data.details[id], data.statuses, data.tags, data.reviews, filter, context);
  };
}

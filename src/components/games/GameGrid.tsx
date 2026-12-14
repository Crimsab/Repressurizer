import { memo, useDeferredValue } from "react";
import { categoriesForGame } from "../../lib/collectionIndex";
import { useVirtualLibrary } from "./useVirtualLibrary";
import { lazy, Suspense, useMemo, useState, useCallback, useEffect, useRef } from "react";
import { useGameStore, type SortBy } from "../../stores/gameStore";
import { useDiaryStore } from "../../stores/diaryStore";
import { getDiaryStatus, type DiaryViewStatus } from "../diary/diaryShared";
import { useCategoryStore } from "../../stores/categoryStore";
import { useStatusStore, STATUS_META } from "../../stores/statusStore";
import { useTagsStore } from "../../stores/tagsStore";
import { useHltbStore } from "../../stores/hltbStore";
import { useAchievementsStore } from "../../stores/achievementsStore";
import { useReviewStore } from "../../stores/reviewStore";
import { useSteamRatingsStore } from "../../stores/steamRatingsStore";
import { useProtonDbStore } from "../../stores/protonDbStore";
import { protonDbBadgeClasses, protonDbTierLabel } from "../../lib/protondb";
import { useFamilyStore } from "../../stores/familyStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { MAX_FAIL_RUNS, useFailedGamesStore } from "../../stores/failedGamesStore";
import { matchesSavedAdvancedFilter, useAdvancedFilterStore } from "../../stores/advancedFilterStore";
import { GameCard } from "./GameCard";
import type { OwnedGame } from "../../lib/types";
import { useT, type TranslationKey } from "../../lib/i18n";
import { MagnifyingGlass, FolderOpen, Clock, UsersThree } from "@phosphor-icons/react";
import { extractReleaseYear, parseSearchQuery, matchesFilter } from "../../lib/search";
import { possibleDuplicateAppIds } from "../../lib/gameIdentity";
import { scoreForRating, steamReviewTone } from "../../lib/steamRatings";
import { compactNumber, fullNumber, STEAM_REVIEW_TONE_CLASS } from "../../lib/steamReviewDisplay";
import { priceSnapshotForCurrency } from "../../lib/prices";
import { getHltbHours } from "../../lib/hltb";
import { bestAvailableReleaseDate } from "../../lib/releaseDates";

const loadGameDetailPage = () => import("./game-detail/GameDetailPage").then((m) => ({ default: m.GameDetailPage }));
const loadContextMenu = () => import("./ContextMenu").then((m) => ({ default: m.ContextMenu }));
const GameDetailPage = lazy(loadGameDetailPage);
const ContextMenu = lazy(loadContextMenu);
const preloadGameDetailPage = () => { void loadGameDetailPage(); };
const preloadContextMenu = () => { void loadContextMenu(); };

function releaseDateSortValue(date: string | null | undefined): number {
  if (!date) return -1;
  const parsed = Date.parse(date);
  if (Number.isFinite(parsed)) return parsed;
  const year = extractReleaseYear(date);
  return year == null ? -1 : Date.UTC(year, 0, 1);
}

function priceSortValue(
  detail: ReturnType<typeof useGameStore.getState>["details"][number] | undefined,
  currency: string,
  storeCountryCode: string
): number {
  const price = priceSnapshotForCurrency(detail, currency, storeCountryCode);
  if (!price) return -1;
  if (price.is_free) return 0;
  return price.price_final ?? price.price_initial ?? -1;
}

interface ContextMenuState {
  x: number;
  y: number;
  game: OwnedGame;
}

export function GameGrid() {
  const t = useT();
  const games = useGameStore((s) => s.games);
  const searchQuery = useGameStore((s) => s.searchQuery);
  const sortBy = useGameStore((s) => s.sortBy);
  const sortAsc = useGameStore((s) => s.sortAsc);
  const viewMode = useGameStore((s) => s.viewMode);
  const clearSelection = useGameStore((s) => s.clearSelection);
  const rangeSelectGames = useGameStore((s) => s.rangeSelectGames);
  const filters = useGameStore((s) => s.filters);
  const installedAppIds = useGameStore((s) => s.installedAppIds);
  const installedLibraryReady = useGameStore((s) => s.installedLibraryReady);
  const statuses = useStatusStore((s) => s.statuses);
  const allGameTags = useTagsStore((s) => s.tags);
  const hltbData = useHltbStore((s) => s.data);
  const achievementSummaries = useAchievementsStore((s) => s.summaries);
  const details = useGameStore((s) => s.details);
  const reviews = useReviewStore((s) => s.reviews);
  const steamRatings = useSteamRatingsStore((s) => s.ratings);
  const protonDbSummaries = useProtonDbStore((s) => s.summaries);
  const familyApps = useFamilyStore((s) => s.apps);
  const hideCollectionOnlyGames = useSettingsStore((s) => s.hideCollectionOnlyGames);
  const currency = useSettingsStore((s) => s.currency);
  const storeCountryCode = useSettingsStore((s) => s.storeCountryCode);
  const hltbTimeMode = useSettingsStore((s) => s.hltbTimeMode);
  const failedGames = useFailedGamesStore((s) => s.fails);
  const savedAdvancedFilters = useAdvancedFilterStore((s) => s.filters);
  const activeAdvancedFilterId = useAdvancedFilterStore((s) => s.activeFilterId);
  const activeCategory = useCategoryStore((s) => s.activeCategory);
  const collections = useCategoryStore((s) => s.collections);
  const deferredQuery = useDeferredValue(searchQuery);
  const searchFilter = useMemo(() => deferredQuery.trim() ? parseSearchQuery(deferredQuery) : null, [deferredQuery]);
  const diaryEntries = useDiaryStore((s) => searchFilter?.diaryStatus ? s.entries : null);
  const removedFromDiary = useDiaryStore((s) => searchFilter?.diaryStatus ? s.boardPrefs.removedAppIds : null);
  const lastClickedId = useRef<number | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [detailGame, setDetailGame] = useState<OwnedGame | null>(null);
  const duplicateAppIds = useMemo(() => possibleDuplicateAppIds(Object.values(games)), [games]);
  const delistedAppIds = useMemo(
    () =>
      new Set(
        Object.entries(failedGames)
          .filter(([, count]) => count >= MAX_FAIL_RUNS)
          .map(([id]) => Number(id))
      ),
    [failedGames]
  );
  const activeAdvancedFilter = useMemo(
    () => savedAdvancedFilters.find((filter) => filter.id === activeAdvancedFilterId) ?? null,
    [savedAdvancedFilters, activeAdvancedFilterId]
  );
  const installedAppIdSet = useMemo(() => new Set(installedAppIds), [installedAppIds]);

  const handleContextMenu = useCallback((e: React.MouseEvent, game: OwnedGame) => {
    e.preventDefault();
    preloadContextMenu();
    setContextMenu({ x: e.clientX, y: e.clientY, game });
  }, []);

  const handleDoubleClick = useCallback((game: OwnedGame) => {
    preloadGameDetailPage();
    setDetailGame(game);
  }, []);

  useEffect(() => {
    const openGame = (event: Event) => {
      const appId = Number((event as CustomEvent<{ appId?: number }>).detail?.appId);
      const game = games[appId];
      if (!game) return;
      preloadGameDetailPage();
      setDetailGame(game);
    };
    window.addEventListener("repressurizer-open-game", openGame);
    return () => window.removeEventListener("repressurizer-open-game", openGame);
  }, [games]);

  const handleBackgroundClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      clearSelection();
    }
  };

  const filteredGames = useMemo(() => {
    let gameList: OwnedGame[] = Object.values(games);

    // Exclude hidden games from "All" view
    const hiddenCol = collections.find((c) => c.id === "hidden");
    const hiddenIds = hiddenCol ? new Set(hiddenCol.added) : new Set<number>();

    if (activeCategory === "uncategorized") {
      const categorized = new Set(collections.flatMap((c) => c.added));
      gameList = gameList.filter((g) => !categorized.has(g.appid) && !hiddenIds.has(g.appid));
    } else if (activeCategory === "backlog") {
      gameList = gameList.filter((g) => g.playtime_forever === 0 && !hiddenIds.has(g.appid));
    } else if (activeCategory === "recently-played") {
      const cutoff = Math.floor(Date.now() / 1000) - 30 * 24 * 60 * 60;
      gameList = gameList.filter((g) => g.rtime_last_played > cutoff && !hiddenIds.has(g.appid));
    } else if (activeCategory === "steam-family") {
      gameList = gameList.filter((g) => {
        const familyApp = familyApps[g.appid];
        return !!familyApp && familyApp.is_family_shared && familyApp.exclude_reason === 0 && !hiddenIds.has(g.appid);
      });
    } else if (activeCategory === "hidden") {
      gameList = gameList.filter((g) => hiddenIds.has(g.appid));
    } else if (activeCategory && activeCategory !== "all") {
      const col = collections.find((c) => c.key === activeCategory);
      if (col) {
        const appIds = new Set(col.added);
        gameList = gameList.filter((g) => appIds.has(g.appid));
      }
    } else {
      // "all" — exclude hidden
      gameList = gameList.filter((g) => !hiddenIds.has(g.appid));
    }

    if (hideCollectionOnlyGames && !filters.onlyCollectionOnly) {
      gameList = gameList.filter((g) => !g.is_collection_only);
    }

    if (installedLibraryReady && filters.installation !== "all") {
      const wantInstalled = filters.installation === "installed";
      gameList = gameList.filter((g) => installedAppIdSet.has(g.appid) === wantInstalled);
    }

    if (searchFilter) {
      const diaryStatuses: Record<number, DiaryViewStatus> = {};
      if (diaryEntries) {
        const removed = new Set(removedFromDiary);
        for (const game of gameList) {
          if (hiddenIds.has(game.appid) || removed.has(game.appid)) continue;
          diaryStatuses[game.appid] = getDiaryStatus(game, statuses[game.appid] ?? "none", diaryEntries[game.appid]);
        }
      }
      const context = {
        hltbData,
        hltbTimeMode,
        achievements: achievementSummaries,
        familyApps,
        duplicateAppIds,
        delistedAppIds,
        protonDb: protonDbSummaries,
        installedAppIds: installedLibraryReady ? installedAppIdSet : undefined,
        diaryStatuses,
      };
      gameList = gameList.filter((g) =>
        matchesFilter(g, details[g.appid], statuses, allGameTags, reviews, searchFilter, context)
      );
    }

    // Playtime filters
    if (filters.onlyUnplayed) {
      gameList = gameList.filter((g) => g.playtime_forever === 0);
    } else {
      if (filters.minHours !== null) {
        gameList = gameList.filter((g) => g.playtime_forever / 60 >= filters.minHours!);
      }
      if (filters.maxHours !== null) {
        gameList = gameList.filter((g) => g.playtime_forever / 60 <= filters.maxHours!);
      }
    }

    // Status filter
    if (filters.statuses.length > 0) {
      gameList = gameList.filter((g) => {
        const s = statuses[g.appid] ?? "none";
        return filters.statuses.includes(s as "playing" | "beaten" | "completed" | "abandoned");
      });
    }

    // Tag filter
    if (filters.tagFilter.length > 0) {
      gameList = gameList.filter((g) => {
        const gameTags = allGameTags[g.appid] ?? [];
        return filters.tagFilter.every((t) => gameTags.includes(t));
      });
    }

    // HLTB duration filter
    if (filters.minHltbHours !== null || filters.maxHltbHours !== null) {
      gameList = gameList.filter((g) => {
        const hours = getHltbHours(hltbData[g.appid], hltbTimeMode);
        if (hours == null) return false; // exclude games without HLTB data when filter is active
        if (filters.minHltbHours !== null && hours < filters.minHltbHours) return false;
        if (filters.maxHltbHours !== null && hours > filters.maxHltbHours) return false;
        return true;
      });
    }

    if (filters.minReleaseYear !== null || filters.maxReleaseYear !== null) {
      gameList = gameList.filter((g) => {
        const year = extractReleaseYear(bestAvailableReleaseDate(details[g.appid]));
        if (year == null) return false;
        if (filters.minReleaseYear !== null && year < filters.minReleaseYear) return false;
        if (filters.maxReleaseYear !== null && year > filters.maxReleaseYear) return false;
        return true;
      });
    }

    if (filters.platforms.length > 0) {
      gameList = gameList.filter((g) => {
        const platforms = details[g.appid]?.platforms;
        return !!platforms && filters.platforms.some((platform) => platforms[platform]);
      });
    }

    if (filters.minMetacritic !== null || filters.maxMetacritic !== null) {
      gameList = gameList.filter((g) => {
        const score = details[g.appid]?.metacritic_score ?? null;
        if (score == null) return false;
        if (filters.minMetacritic !== null && score < filters.minMetacritic) return false;
        if (filters.maxMetacritic !== null && score > filters.maxMetacritic) return false;
        return true;
      });
    }

    if (filters.minAchievementPct !== null || filters.maxAchievementPct !== null) {
      gameList = gameList.filter((g) => {
        const summary = achievementSummaries[g.appid];
        if (!summary || summary.total <= 0) return false;
        const pct = (summary.achieved / summary.total) * 100;
        if (filters.minAchievementPct !== null && pct < filters.minAchievementPct) return false;
        if (filters.maxAchievementPct !== null && pct > filters.maxAchievementPct) return false;
        return true;
      });
    }

    if (filters.onlyFamilyShared) {
      gameList = gameList.filter((g) => {
        const familyApp = familyApps[g.appid];
        return !!familyApp && familyApp.is_family_shared && familyApp.exclude_reason === 0;
      });
    }

    if (filters.onlyPossibleDuplicates) {
      gameList = gameList.filter((g) => duplicateAppIds.has(g.appid));
    }

    if (filters.onlyMissingDetails) {
      gameList = gameList.filter((g) => !details[g.appid]);
    }

    if (filters.onlyDelisted) {
      gameList = gameList.filter((g) => delistedAppIds.has(g.appid));
    }

    if (filters.onlyCollectionOnly) {
      gameList = gameList.filter((g) => g.is_collection_only);
    }

    if (activeAdvancedFilter) {
      gameList = gameList.filter((g) =>
        matchesSavedAdvancedFilter(g.appid, activeAdvancedFilter, collections)
      );
    }

    const STATUS_ORDER: Record<string, number> = {
      playing: 0, completed: 1, beaten: 2, abandoned: 3, none: 4,
    };

    const releaseKeys = sortBy === "releaseDate" ? new Map(gameList.map((game) => [game.appid, releaseDateSortValue(bestAvailableReleaseDate(details[game.appid]))])) : null;
    const priceKeys = sortBy === "price" ? new Map(gameList.map((game) => [game.appid, priceSortValue(details[game.appid], currency, storeCountryCode)])) : null;
    const compareNames = new Intl.Collator().compare;
    gameList.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case "name":
          cmp = compareNames(a.name, b.name);
          break;
        case "playtime":
          cmp = a.playtime_forever - b.playtime_forever;
          break;
        case "lastPlayed":
          cmp = a.rtime_last_played - b.rtime_last_played;
          break;
        case "appid":
          cmp = a.appid - b.appid;
          break;
        case "metacritic": {
          const sa = details[a.appid]?.metacritic_score ?? -1;
          const sb = details[b.appid]?.metacritic_score ?? -1;
          cmp = sa - sb;
          break;
        }
        case "hltb": {
          const ha = getHltbHours(hltbData[a.appid], hltbTimeMode) ?? -1;
          const hb = getHltbHours(hltbData[b.appid], hltbTimeMode) ?? -1;
          cmp = ha - hb;
          break;
        }
        case "achievements": {
          const sa = achievementSummaries[a.appid];
          const sb = achievementSummaries[b.appid];
          const pa = sa && sa.total > 0 ? sa.achieved / sa.total : -1;
          const pb = sb && sb.total > 0 ? sb.achieved / sb.total : -1;
          cmp = pa - pb;
          break;
        }
        case "steamReviews": {
          const sa = steamRatings[a.appid] ? scoreForRating(steamRatings[a.appid], true) ?? -1 : -1;
          const sb = steamRatings[b.appid] ? scoreForRating(steamRatings[b.appid], true) ?? -1 : -1;
          cmp = sa - sb;
          break;
        }
        case "reviewCount": {
          const ca = steamRatings[a.appid]?.total_reviews ?? -1;
          const cb = steamRatings[b.appid]?.total_reviews ?? -1;
          cmp = ca - cb;
          break;
        }
        case "releaseDate":
          cmp = releaseKeys!.get(a.appid)! - releaseKeys!.get(b.appid)!;
          break;
        case "price":
          cmp = priceKeys!.get(a.appid)! - priceKeys!.get(b.appid)!;
          break;
        case "userRating":
          cmp = (reviews[a.appid]?.rating ?? -1) - (reviews[b.appid]?.rating ?? -1);
          break;
        case "status": {
          const oa = STATUS_ORDER[statuses[a.appid] ?? "none"] ?? 4;
          const ob = STATUS_ORDER[statuses[b.appid] ?? "none"] ?? 4;
          cmp = oa - ob;
          break;
        }
      }
      return sortAsc ? cmp : -cmp;
    });

    return gameList;
  }, [games, activeCategory, collections, familyApps, searchFilter, diaryEntries, removedFromDiary, sortBy, sortAsc, filters, activeAdvancedFilter, statuses, allGameTags, hltbData, hltbTimeMode, achievementSummaries, details, reviews, steamRatings, protonDbSummaries, hideCollectionOnlyGames, currency, storeCountryCode, duplicateAppIds, delistedAppIds, installedLibraryReady, installedAppIdSet]);

  const orderedIds = useMemo(() => filteredGames.map((g) => g.appid), [filteredGames]);

  const handleSelectionClick = useCallback((appId: number, shift: boolean) => {
    const last = lastClickedId.current;
    if (shift && last !== null && orderedIds.includes(last)) {
      rangeSelectGames(last, appId, orderedIds);
      return true;
    }
    lastClickedId.current = appId;
    return false;
  }, [orderedIds, rangeSelectGames]);
  const resetKey = useMemo(() => ({}), [activeCategory, deferredQuery, sortBy, sortAsc, filters, activeAdvancedFilter]);
  const virtual = useVirtualLibrary(filteredGames.length, viewMode, resetKey);
  const visibleGames = filteredGames.slice(virtual.start, virtual.end);

  if (filteredGames.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center animate-fade-in">
          {searchQuery ? (
            <>
              <MagnifyingGlass size={36} weight="duotone" className="mx-auto mb-3 text-repressurizer-text-faint" />
              <p className="text-sm text-repressurizer-text-muted">{t("games.noMatches", { query: searchQuery })}</p>
            </>
          ) : (
            <>
              <FolderOpen size={36} weight="duotone" className="mx-auto mb-3 text-repressurizer-text-faint" />
              <p className="text-sm text-repressurizer-text-muted">{t("games.emptyCategory")}</p>
              <p className="mt-1 text-xs text-repressurizer-text-faint">{t("games.emptyCategory.desc")}</p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {viewMode === "list" ? (
        <>
        <GameListHeader />
        <div ref={virtual.containerRef} data-virtual-library={virtual.isVirtual || undefined} style={virtual.style} role="listbox" aria-multiselectable="true" aria-label={t("games.libraryLabel")} className="space-y-0.5" onClick={handleBackgroundClick}>
          {visibleGames.map((game) => (
            <GameListRow
              key={game.appid}
              game={game}
              onContextMenu={handleContextMenu}
              onDoubleClick={handleDoubleClick}
              onIntent={preloadGameDetailPage}
              onSelectionClick={handleSelectionClick}
              isPossibleDuplicate={duplicateAppIds.has(game.appid)}
            />
          ))}
        </div>
        </>
      ) : (
        <div
          ref={virtual.containerRef}
          data-virtual-library={virtual.isVirtual || undefined}
          style={virtual.style}
          role="listbox"
          aria-multiselectable="true"
          aria-label={t("games.libraryLabel")}
          className="game-grid grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3"
          onClick={handleBackgroundClick}
        >
          {visibleGames.map((game) => (
            <GameCard
              key={game.appid}
              game={game}
              onContextMenu={handleContextMenu}
              onDoubleClick={handleDoubleClick}
              onIntent={preloadGameDetailPage}
              onSelectionClick={handleSelectionClick}
              isPossibleDuplicate={duplicateAppIds.has(game.appid)}
            />
          ))}
        </div>
      )}

      {contextMenu && (
        <Suspense fallback={null}>
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            game={contextMenu.game}
            onClose={() => setContextMenu(null)}
            onViewDetails={handleDoubleClick}
          />
        </Suspense>
      )}

      {detailGame && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" />}>
          <GameDetailPage
            game={detailGame}
            onClose={() => setDetailGame(null)}
          />
        </Suspense>
      )}
    </>
  );
}


const LIST_COLUMNS = {
  reviews: "hidden w-40 shrink-0 md:block",
  reviewCount: "hidden w-24 shrink-0 text-right lg:block",
  hltb: "hidden w-20 shrink-0 text-right sm:block",
  playtime: "w-24 shrink-0 text-right",
  collections: "flex w-[26%] min-w-0 shrink-0 gap-1 overflow-hidden sm:w-[24%]",
} as const;


function formatListHours(hours: number): string {
  return `${hours >= 100 ? Math.round(hours) : Math.round(hours * 10) / 10}h`;
}

function GameListHeader() {
  const t = useT();
  const sortBy = useGameStore((s) => s.sortBy);
  const sortAsc = useGameStore((s) => s.sortAsc);
  const setSortBy = useGameStore((s) => s.setSortBy);
  const toggleSortAsc = useGameStore((s) => s.toggleSortAsc);
  const column = (key: SortBy, label: string, className: string) => {
    const active = sortBy === key;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => (active ? toggleSortAsc() : setSortBy(key))}
        className={`${className} truncate transition-colors hover:text-repressurizer-text ${active ? "text-repressurizer-text" : ""}`}
      >
        {label}
        {active && <span aria-hidden="true">{sortAsc ? " ↑" : " ↓"}</span>}
      </button>
    );
  };
  return (
    <div data-testid="game-list-header" className="sticky top-0 z-10 mb-0.5 flex h-8 items-center gap-2 bg-repressurizer-bg/95 sm:gap-3 px-3 text-xs font-medium text-repressurizer-text-faint backdrop-blur">
      {column("name", t("sort.name"), "min-w-12 flex-1 text-left sm:min-w-24")}
      {column("steamReviews", t("sort.steamReviews"), `${LIST_COLUMNS.reviews} text-left`)}
      {column("reviewCount", t("sort.reviewCount"), LIST_COLUMNS.reviewCount)}
      {column("hltb", t("sort.hltb"), LIST_COLUMNS.hltb)}
      {column("playtime", t("sort.playtime"), LIST_COLUMNS.playtime)}
      <span className={LIST_COLUMNS.collections} aria-hidden="true" />
    </div>
  );
}

const GameListRow = memo(function GameListRow({
  game,
  onContextMenu,
  onDoubleClick,
  onIntent,
  onSelectionClick,
  isPossibleDuplicate,
}: {
  game: OwnedGame;
  onContextMenu: (e: React.MouseEvent, game: OwnedGame) => void;
  onDoubleClick: (game: OwnedGame) => void;
  onIntent?: () => void;
  onSelectionClick?: (appId: number, shift: boolean) => boolean;
  isPossibleDuplicate?: boolean;
}) {
  const toggleGameSelection = useGameStore((s) => s.toggleGameSelection);
  const clearSelection = useGameStore((s) => s.clearSelection);
  const isSelected = useGameStore((s) => !!s.selectedGameIds[game.appid]);
  const categories = useCategoryStore((s) => categoriesForGame(s.collections, game.appid));
  const t = useT();
  const status = useStatusStore((s) => s.statuses[game.appid] ?? "none");
  const statusMeta = STATUS_META[status];
  const isFamilyShared = useFamilyStore((s) => s.isFamilyShared(game.appid));
  const rating = useSteamRatingsStore((s) => s.ratings[game.appid]);
  const protonDb = useProtonDbStore((s) => s.summaries[game.appid]);
  const hltbTimeMode = useSettingsStore((s) => s.hltbTimeMode);
  const hltbHours = useHltbStore((s) => getHltbHours(s.data[game.appid], hltbTimeMode));
  const hasReviews = !!rating && rating.total_reviews > 0;
  const reviewTone = rating ? steamReviewTone(rating) : null;


  const hours = (game.playtime_forever / 60).toFixed(1);

  const handleClick = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    if (onSelectionClick?.(game.appid, e.shiftKey)) return;
    if (e.ctrlKey || e.metaKey) {
      toggleGameSelection(game.appid);
    } else {
      const store = useGameStore.getState();
      const selectedKeys = Object.keys(store.selectedGameIds);
      if (isSelected && selectedKeys.length === 1) {
        clearSelection();
      } else {
        clearSelection();
        toggleGameSelection(game.appid);
      }
    }
  };

  return (
    <div
      role="option"
      aria-selected={isSelected}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter") { event.preventDefault(); onDoubleClick(game); }
        if (event.key === " ") { event.preventDefault(); handleClick(event); }
      }}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", String(game.appid));
        if (!isSelected) {
          clearSelection();
          toggleGameSelection(game.appid);
        }
      }}
      onClick={handleClick}
      onDoubleClick={() => onDoubleClick(game)}
      onContextMenu={(e) => onContextMenu(e, game)}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className={`game-row group flex h-9 items-center gap-2 rounded-lg sm:gap-3 px-3 py-2 transition-colors ${
        isSelected
          ? "bg-repressurizer-accent/8 ring-1 ring-repressurizer-accent/40"
          : "hover:bg-repressurizer-surface-hover"
      }`}
    >
      <span className="min-w-12 flex-1 truncate text-sm text-white sm:min-w-24">{String(game.name ?? "")}</span>
      {(isPossibleDuplicate || game.is_collection_only) && (
        <span className="shrink-0 rounded-md border border-repressurizer-border-subtle px-1.5 py-0.5 font-mono text-[10px] text-repressurizer-text-faint">
          #{game.appid}
        </span>
      )}
      {game.is_collection_only && (
        <span className="shrink-0 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
          {t("games.local")}
        </span>
      )}
      {status !== "none" && (
        <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${statusMeta.color} ${statusMeta.bg}`}>
          {t(`status.${status}` as TranslationKey)}
        </span>
      )}
      {protonDb && protonDb.tier !== "pending" && (
        <span
          title={`ProtonDB: ${protonDbTierLabel(protonDb.tier)}`}
          className={`hidden shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-medium md:inline-block ${protonDbBadgeClasses(protonDb.tier)}`}
        >
          {protonDbTierLabel(protonDb.tier)}
        </span>
      )}
      {isFamilyShared && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-sky-400/20 bg-sky-400/12 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
          <UsersThree size={10} weight="duotone" />
          {t("games.family")}
        </span>
      )}
      <span
        className={`${LIST_COLUMNS.reviews} truncate text-xs ${reviewTone ? STEAM_REVIEW_TONE_CLASS[reviewTone] : "text-repressurizer-text-faint"}`}
        title={hasReviews ? `${rating.positive_percentage ?? 0}% · ${fullNumber.format(rating.total_reviews)}` : undefined}
      >
        {hasReviews ? rating.review_score_desc || `${rating.positive_percentage ?? 0}%` : "—"}
      </span>
      <span className={`${LIST_COLUMNS.reviewCount} font-mono text-xs tabular-nums text-repressurizer-text-faint`}>
        {hasReviews ? compactNumber.format(rating.total_reviews) : "—"}
      </span>
      <span className={`${LIST_COLUMNS.hltb} font-mono text-xs tabular-nums text-repressurizer-text-faint`}>
        {hltbHours != null ? formatListHours(hltbHours) : "—"}
      </span>
      <span className={`${LIST_COLUMNS.playtime} inline-flex items-center justify-end gap-1 font-mono text-xs text-repressurizer-text-faint tabular-nums`}>
        <Clock size={11} />
        {hours}h
      </span>
      <div className={LIST_COLUMNS.collections}>
        {categories.slice(0, 3).map((cat) => (
          <span
            key={cat.key}
            title={String(cat.name ?? "")}
            className="min-w-0 truncate rounded-md bg-repressurizer-accent/10 px-1.5 py-0.5 text-[10px] text-repressurizer-accent/70"
          >
            {String(cat.name ?? "")}
          </span>
        ))}
        {categories.length > 3 && (
          <span
            className="shrink-0 text-[10px] text-repressurizer-text-faint font-mono"
            title={categories.map((c) => c.name).join(", ")}
          >
            +{categories.length - 3}
          </span>
        )}
      </div>
    </div>
  );
});

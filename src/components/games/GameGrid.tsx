import { memo, useDeferredValue } from "react";
import { useVirtualLibrary } from "./useVirtualLibrary";
import { lazy, Suspense, useMemo, useState, useCallback, useRef } from "react";
import { useGameStore } from "../../stores/gameStore";
import { useDiaryStore } from "../../stores/diaryStore";
import { createLibraryFilter } from "./libraryFilter";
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
import { useAdvancedFilterStore } from "../../stores/advancedFilterStore";
import { GameCard } from "./GameCard";
import { GameListCells, GameListHeader, nameCellStyle, useListColumns } from "./GameListColumns";
import { GameQuickActions, useGameLabels } from "./GameQuickActions";
import { Tooltip } from "../ui/Tooltip";
import type { OwnedGame } from "../../lib/types";
import { useT } from "../../lib/i18n";
import { MagnifyingGlass, FolderOpen, UsersThree } from "@phosphor-icons/react";
import { extractReleaseYear, parseSearchQuery } from "../../lib/search";
import { possibleDuplicateAppIds } from "../../lib/gameIdentity";
import { scoreForRating } from "../../lib/steamRatings";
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

  const list = useListColumns();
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

  const handleBackgroundClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      clearSelection();
    }
  };

  const filteredGames = useMemo(() => {
    const { inScope, accepts, match } = createLibraryFilter({
      collections, details, statuses, tags: allGameTags, reviews, diaryEntries, removedFromDiary,
      hltbData, achievements: achievementSummaries, familyApps, duplicateAppIds, delistedAppIds,
      protonDb: protonDbSummaries, installedAppIds: installedLibraryReady ? installedAppIdSet : undefined,
    }, {
      category: activeCategory, filters, advanced: activeAdvancedFilter, hideCollectionOnlyGames, hltbTimeMode,
      missingPreset: activeAdvancedFilter ? undefined : activeAdvancedFilterId ?? undefined,
    });
    const gameList = Object.values(games).filter((game) =>
      inScope(game) && accepts(game) && (!searchFilter || match(game, searchFilter))
    );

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
  }, [games, activeCategory, collections, familyApps, searchFilter, diaryEntries, removedFromDiary, sortBy, sortAsc, filters, activeAdvancedFilter, activeAdvancedFilterId, statuses, allGameTags, hltbData, hltbTimeMode, achievementSummaries, details, reviews, steamRatings, protonDbSummaries, hideCollectionOnlyGames, currency, storeCountryCode, duplicateAppIds, delistedAppIds, installedLibraryReady, installedAppIdSet]);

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
        <div className="@container" style={{ minWidth: list.minWidth }}>
          <GameListHeader />
          <div
            ref={virtual.containerRef}
            data-virtual-library={virtual.isVirtual || undefined}
            style={virtual.style}
            role="listbox"
            aria-multiselectable="true"
            aria-label={t("games.libraryLabel")}
            className="grid"
            onClick={handleBackgroundClick}
          >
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
        </div>
      ) : (
        <div
          ref={virtual.containerRef}
          data-virtual-library={virtual.isVirtual || undefined}
          style={virtual.style}
          role="listbox"
          aria-multiselectable="true"
          aria-label={t("games.libraryLabel")}
          className="game-grid grid"
          onClick={handleBackgroundClick}
        >
          {visibleGames.map((game) => (
            <GameCard
              key={game.appid}
              compact={virtual.compact}
              infoHeight={virtual.infoHeight}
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
  const t = useT();
  const status = useStatusStore((s) => s.statuses[game.appid] ?? "none");
  const statusMeta = STATUS_META[status];
  const statusLabel = t(`status.${status}`);
  const isFamilyShared = useFamilyStore((s) => s.isFamilyShared(game.appid));
  const protonDb = useProtonDbStore((s) => s.summaries[game.appid]);
  const { custom } = useListColumns();
  const labels = useGameLabels(game);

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
      onDoubleClick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) onDoubleClick(game); }}
      onContextMenu={(e) => onContextMenu(e, game)}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className={`game-row group focus-ring flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-3 transition-colors ${
        isSelected
          ? "bg-repressurizer-accent/8 ring-1 ring-repressurizer-accent/40"
          : "hover:bg-repressurizer-surface-hover"
      }`}
    >
      <div style={nameCellStyle(custom)} className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        <Tooltip className="min-w-[45%] flex-1 truncate text-sm text-repressurizer-text" content={labels.title}>
          {game.name || `#${game.appid}`}
        </Tooltip>
        {status !== "none" && (
          <span title={statusLabel}
            className={`truncate rounded-md px-1.5 py-0.5 text-xs font-medium ${statusMeta.color} ${statusMeta.bg}`}>
            {statusLabel}
          </span>
        )}
        {(isPossibleDuplicate || game.is_collection_only) && (
          <span className="truncate rounded-md border border-repressurizer-border-subtle px-1 font-mono text-xs text-repressurizer-text-muted"
            title={labels.title}>#{game.appid}</span>
        )}
        {game.is_collection_only && (
          <span className="truncate rounded-md bg-repressurizer-surface-raised px-1 text-xs text-repressurizer-text" title={t("games.local")}>
            {t("games.local")}
          </span>
        )}
        {protonDb && protonDb.tier !== "pending" && (
          <span title={`ProtonDB: ${protonDbTierLabel(protonDb.tier)}`}
            className={`hidden truncate rounded-md border px-1.5 py-0.5 text-xs font-medium @[720px]:inline-block ${protonDbBadgeClasses(protonDb.tier)}`}>
            {protonDbTierLabel(protonDb.tier)}
          </span>
        )}
        {isFamilyShared && (
          <span className="shrink-0 text-repressurizer-text-muted" title={t("games.family")}>
            <UsersThree size={15} weight="duotone" aria-label={t("games.family")} />
          </span>
        )}
      </div>
      <GameListCells game={game} />
      <GameQuickActions game={game} details={t("context.viewDetails")} saves={labels.saves} onDetails={onDoubleClick} />
    </div>
  );
});

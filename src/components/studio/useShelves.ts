import { useMemo, useDeferredValue } from "react";
import { useGameStore } from "../../stores/gameStore";
import { useCategoryStore } from "../../stores/categoryStore";
import { useStatusStore } from "../../stores/statusStore";
import { useTagsStore } from "../../stores/tagsStore";
import { useHltbStore } from "../../stores/hltbStore";
import { useAchievementsStore } from "../../stores/achievementsStore";
import { useReviewStore } from "../../stores/reviewStore";
import { useProtonDbStore } from "../../stores/protonDbStore";
import { useFamilyStore } from "../../stores/familyStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { MAX_FAIL_RUNS, useFailedGamesStore } from "../../stores/failedGamesStore";
import { useDiaryStore } from "../../stores/diaryStore";
import { useAdvancedFilterStore } from "../../stores/advancedFilterStore";
import { createSearchMatcher, type LibraryData } from "../games/libraryFilter";
import { captureSearch } from "./savedSearch";
import { parseSearchQuery } from "../../lib/search";
import { possibleDuplicateAppIds } from "../../lib/gameIdentity";
import { useLocal } from "./useLocal";
import { continuePlaying, evaluateRule, initialLayout, type Row, type Rule } from "./shelvesModel";

// Read exactly once when opening the editor. Later changes to the toolbar or presets
// must not change this draft or rules that have already been saved.
export function currentSearch() {
  const { activeCategory, collections } = useCategoryStore.getState();
  const { hltbTimeMode, hideCollectionOnlyGames } = useSettingsStore.getState();
  const { activeFilterId, filters: presets } = useAdvancedFilterStore.getState();
  const advanced = presets.find((p) => p.id === activeFilterId) ?? null;
  return captureSearch(
    {
      category: activeCategory,
      filters: useGameStore.getState().filters,
      advanced,
      missingPreset: advanced ? undefined : (activeFilterId ?? undefined),
      hideCollectionOnlyGames,
      hltbTimeMode,
    },
    collections,
  );
}

export function useShelves(account: string, it: boolean) {
  const games = useGameStore((s) => s.games),
    details = useGameStore((s) => s.details);
  const ready = useGameStore((s) => s.installedLibraryReady),
    ids = useGameStore((s) => s.installedAppIds);
  const raw = useGameStore((s) => s.searchQuery);
  const query = useDeferredValue(raw.trim());
  const statuses = useStatusStore((s) => s.statuses),
    tags = useTagsStore((s) => s.tags),
    reviews = useReviewStore((s) => s.reviews);
  const hltbData = useHltbStore((s) => s.data),
    hltbTimeMode = useSettingsStore((s) => s.hltbTimeMode);
  const achievements = useAchievementsStore((s) => s.summaries),
    familyApps = useFamilyStore((s) => s.apps);
  const protonDb = useProtonDbStore((s) => s.summaries),
    fails = useFailedGamesStore((s) => s.fails);
  const removed = useDiaryStore((s) => s.boardPrefs.removedAppIds);
  const entries = useDiaryStore((s) => s.entries),
    collections = useCategoryStore((s) => s.collections);
  const hide = useSettingsStore((s) => s.hideCollectionOnlyGames);
  const [layout, setLayout, undo] = useLocal(account, "shelves", initialLayout);
  const all = useMemo(
    () =>
      Object.values(games).sort(
        (a, b) => b.rtime_last_played - a.rtime_last_played || a.name.localeCompare(b.name),
      ),
    [games],
  );
  const hidden = useMemo(
    () => new Set(collections.find((c) => c.id === "hidden" || c.key === "user-collections.hidden")?.added),
    [collections],
  );
  const list = useMemo(
    () => all.filter((g) => !hidden.has(g.appid) && !(hide && g.is_collection_only)),
    [all, hidden, hide],
  );
  const installed = useMemo(() => (ready ? new Set(ids) : undefined), [ready, ids]);
  const library = useMemo<LibraryData>(() => {
    let duplicates: Set<number> | undefined;
    let delisted: Set<number> | undefined;
    return {
      collections,
      details,
      statuses,
      tags,
      reviews,
      diaryEntries: entries,
      removedFromDiary: removed,
      installedAppIds: installed,
      hltbData,
      achievements,
      familyApps,
      protonDb,
      get duplicateAppIds() {
        return (duplicates ??= possibleDuplicateAppIds(all));
      },
      get delistedAppIds() {
        return (delisted ??= new Set(
          Object.keys(fails)
            .map(Number)
            .filter((id) => fails[id] >= MAX_FAIL_RUNS),
        ));
      },
    };
  }, [
    collections,
    details,
    statuses,
    tags,
    reviews,
    entries,
    removed,
    installed,
    hltbData,
    achievements,
    familyApps,
    protonDb,
    all,
    fails,
  ]);
  const match = useMemo(
    () => createSearchMatcher(library, hltbTimeMode, hidden),
    [library, hltbTimeMode, hidden],
  );
  const evaluate = useMemo(
    () => (rule: Rule) => evaluateRule(all, list, library, match, rule),
    [all, list, library, match],
  );
  const rows = useMemo(() => {
    const short = parseSearchQuery("hltb:<10 hours:0");
    const result: Row[] = [
      {
        id: "recent",
        name: it ? "Continua a giocare" : "Continue playing",
        games: continuePlaying(list, statuses),
      },
      {
        id: "installed",
        name: it ? "Pronti da giocare" : "Ready to play",
        games: list.filter((g) => installed?.has(g.appid)),
      },
      {
        id: "short",
        name: it ? "Storie brevi da iniziare" : "Short stories to start",
        games: list.filter((g) => match(g, short)),
      },
      {
        id: "backlog",
        name: it ? "Ancora da scoprire" : "Yet to discover",
        games: list.filter((g) => !g.playtime_forever),
      },
      { id: "all", name: it ? "Tutti i giochi" : "All games", games: list },
    ];
    for (const rule of layout.rules)
      result.push({ id: rule.id, name: rule.name, games: evaluate(rule).results });
    const visible = new Set(list.map((g) => g.appid));
    for (const c of collections)
      if (c.id !== "hidden" && !c.is_deleted)
        result.push({
          id: "steam:" + c.key,
          name: c.name,
          games: c.added.filter((id) => visible.has(id)).map((id) => games[id]),
        });
    return new Map(result.map((r) => [r.id, r]));
  }, [list, match, evaluate, installed, statuses, layout.rules, collections, it, games]);
  const results = useMemo(() => {
    if (!query) return list;
    const filter = parseSearchQuery(query);
    return list.filter((g) => match(g, filter));
  }, [query, list, match]);
  return { layout, setLayout, undo, list, rows, results, query, raw, match, evaluate, installed };
}
export type ShelvesData = ReturnType<typeof useShelves>;

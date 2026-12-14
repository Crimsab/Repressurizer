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
import { getDiaryStatus } from "../diary/diaryShared";
import { matchesFilter, parseSearchQuery, type SearchFilter, type MatchContext } from "../../lib/search";
import { possibleDuplicateAppIds } from "../../lib/gameIdentity";
import type { OwnedGame } from "../../lib/types";
import { useLocal } from "./useLocal";
import { initialLayout, ruleResults, type Row } from "./shelvesModel";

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
  const list = useMemo(() => {
    const hidden = new Set(collections.find((c) => c.id === "hidden")?.added);
    return Object.values(games)
      .filter((g) => !hidden.has(g.appid) && !(hide && g.is_collection_only))
      .sort((a, b) => b.rtime_last_played - a.rtime_last_played || a.name.localeCompare(b.name));
  }, [games, collections, hide]);
  const installed = useMemo(() => (ready ? new Set(ids) : undefined), [ready, ids]);
  const match = useMemo(() => {
    const excluded = new Set(removed);
    const context: MatchContext = {
      installedAppIds: installed,
      hltbData,
      hltbTimeMode,
      achievements,
      familyApps,
      protonDb,
    };
    return (g: OwnedGame, f: SearchFilter) => {
      if (f.duplicate !== undefined) context.duplicateAppIds ??= possibleDuplicateAppIds(Object.values(games));
      if (f.delisted !== undefined)
        context.delistedAppIds ??= new Set(
          Object.keys(fails)
            .map(Number)
            .filter((id) => fails[id] >= MAX_FAIL_RUNS),
        );
      if (f.diaryStatus) {
        if (excluded.has(g.appid)) return false;
        context.diaryStatuses ??= {};
        context.diaryStatuses[g.appid] ??= getDiaryStatus(g, statuses[g.appid] ?? "none", entries[g.appid]);
      }
      return matchesFilter(g, details[g.appid], statuses, tags, reviews, f, context);
    };
  }, [
    installed,
    hltbData,
    hltbTimeMode,
    achievements,
    familyApps,
    protonDb,
    games,
    fails,
    statuses,
    entries,
    removed,
    details,
    tags,
    reviews,
  ]);
  const rows = useMemo(() => {
    const short = parseSearchQuery("hltb:<10 hours:0");
    const result: Row[] = [
      {
        id: "recent",
        name: it ? "Continua a giocare" : "Continue playing",
        games: list.filter(
          (g) => g.rtime_last_played > 0 && !["completed", "abandoned", "beaten"].includes(statuses[g.appid]),
        ),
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
      result.push({ id: rule.id, name: rule.name, games: ruleResults(list, rule, match) });
    const visible = new Set(list.map((g) => g.appid));
    for (const c of collections)
      if (c.id !== "hidden" && !c.is_deleted)
        result.push({
          id: "steam:" + c.key,
          name: c.name,
          games: c.added.filter((id) => visible.has(id)).map((id) => games[id]),
        });
    return new Map(result.map((r) => [r.id, r]));
  }, [list, match, installed, statuses, layout.rules, collections, it, games]);
  const results = useMemo(() => {
    if (!query) return list;
    const filter = parseSearchQuery(query);
    return list.filter((g) => match(g, filter));
  }, [query, list, match]);
  return { layout, setLayout, undo, list, rows, results, query, raw, match, installed };
}
export type ShelvesData = ReturnType<typeof useShelves>;

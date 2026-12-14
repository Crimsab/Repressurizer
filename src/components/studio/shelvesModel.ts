import { parseSearchQuery, type SearchFilter } from "../../lib/search";
import type { OwnedGame } from "../../lib/types";
import type { GameStatus } from "../../stores/statusStore";
import { createLibraryFilter, recentCutoff, type LibraryData } from "../games/libraryFilter";
import { hasConditions, type SavedSearch } from "./savedSearch";

export interface Rule {
  search?: SavedSearch;
  id: string;
  name: string;
  lines: string[];
  any: boolean;
  include: number[];
  exclude: number[];
}
export interface Layout {
  rules: Rule[];
  folders: string[];
  paths: Record<string, string>;
  order: string[];
}
export const initialLayout: Layout = {
  rules: [],
  folders: [],
  paths: {},
  order: ["recent", "installed", "short", "backlog", "all"],
};
export function folderPath(value: string) {
  return value
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" / ");
}
export function parentPaths(path: string) {
  const parts = folderPath(path).split(" / ");
  return parts.map((_, i) => parts.slice(0, i + 1).join(" / "));
}
export function moveFolder(layout: Layout, path: string, dest: string): Layout {
  const move = (p: string) =>
    p === path || p.startsWith(path + " / ") ? folderPath(dest + "/" + p.slice(path.length)) : p;
  return {
    ...layout,
    folders: [...new Set(layout.folders.map(move).filter(Boolean).flatMap(parentPaths))],
    paths: Object.fromEntries(Object.entries(layout.paths).map(([k, p]) => [k, move(p)])),
  };
}
export function continuePlaying(list: OwnedGame[], statuses: Record<number, GameStatus>) {
  const cutoff = recentCutoff();
  return list.filter((game) => {
    const status = statuses[game.appid] ?? "none";
    return status === "playing" || (status === "none" && game.rtime_last_played > cutoff);
  });
}

type SearchMatch = (game: OwnedGame, filter: SearchFilter) => boolean;
export function evaluateRule(
  all: OwnedGame[],
  visible: OwnedGame[],
  data: LibraryData,
  match: SearchMatch,
  rule: Rule,
) {
  if (!rule.search)
    return {
      list: visible,
      results: ruleResults(visible, rule, match),
      unavailable: null,
      missingCategory: undefined,
    };
  const filter = createLibraryFilter(data, rule.search);
  const list = all.filter(filter.inScope);
  return {
    list,
    results: ruleResults(list, rule, filter.match, filter.accepts),
    unavailable: filter.unavailable,
    missingCategory: filter.missingCategory,
  };
}

export function ruleResults(
  games: OwnedGame[],
  rule: Rule,
  match: SearchMatch,
  accepts?: (game: OwnedGame) => boolean,
) {
  if (rule.search && !accepts) return [];
  const structured = rule.search && hasConditions(rule.search);
  const filters = rule.lines
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseSearchQuery);
  const added = new Set(rule.include),
    removed = new Set(rule.exclude);
  return games.filter((game) => {
    if (removed.has(game.appid)) return false;
    if (added.has(game.appid)) return true;
    if (accepts && !accepts(game)) return false;
    if (!filters.length) return !!structured;
    for (const filter of filters) if (match(game, filter) === rule.any) return rule.any;
    return !rule.any;
  });
}
export function reorder(order: string[], id: string, delta: number) {
  const pos = order.indexOf(id);
  if (pos < 0 || pos + delta < 0 || pos + delta >= order.length) return order;
  const next = order.slice();
  next.splice(pos, 1);
  next.splice(pos + delta, 0, id);
  return next;
}
export interface Row {
  id: string;
  name: string;
  games: OwnedGame[];
}

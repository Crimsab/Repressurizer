import { isPlaceholderGameName } from "../../lib/libraryMerge";
import { bestAvailableReleaseDate } from "../../lib/releaseDates";
import { extractReleaseTimestamp } from "../../lib/search";
import type { FamilyLibraryApp } from "../../lib/tauri";
import type { GameDetails, OwnedGame } from "../../lib/types";

export type GroupKind = "series" | "editions";
export type Order = "release" | "story";
export interface Entry {
  key: string;
  name: string;
  id?: number;
}
export interface Group {
  key: string;
  name: string;
  entries: Entry[];
  story?: string[];
  preferred?: string;
}
export type Library = Record<number, OwnedGame>;

const extra = /\b(?:dlc|season pass|expansion pack|content pack|skin pack|map pack|soundtrack|artbook|bonus content)\b/i;
const edition = /(?:\s*[:–—-]\s*|\s+|\s*\()(?:the )?(?:(?:digital )?(?:standard|enhanced|ultimate|complete|special|gold|platinum|deluxe|premium|legendary|definitive|anniversary|collector['’]?s|game of the year|goty|remastered|classic|director['’]?s cut|final cut|hd|redux|extended) edition|game of the year|goty|remaster(?:ed)?|remake|director['’]?s cut|final cut|hd remaster(?:ed)?|hd|redux|deluxe|classic)\)?$/i;
const sequel = /(?:\s+|[-–—])(?:(?:part|chapter|episode)\s+)?(?:[1-9]\d?|i{1,3}|iv|vi{0,3}|ix|xi{0,3}|xiv|xv|xvi)\s*$/i;
const clean = (name: string) => name.replace(/[™®©]/g, "").normalize("NFKC").trim().replace(/\s+/g, " ");
export const nameKey = (name: string) => clean(name).replace(/[’‘]/g, "'").toLowerCase();

export function suggestGroups(library: Library, kind: GroupKind): Group[] {
  const groups = new Map<string, Group & { bases: Set<string>; hasEdition: boolean }>();
  for (const game of Object.values(library)) {
    const title = clean(game.name);
    if (game.is_collection_only || isPlaceholderGameName(game.appid, title) ||
        extra.test(title) || /\b(demo|playtest|beta|dedicated server|test server|benchmark)\b/i.test(title)) continue;
    const base = title.replace(edition, "").trim();
    // Require a title boundary, never just a shared first word or a fuzzy match.
    const name = kind === "series" ? base.split(/:\s+|\s+[–—-]\s+/)[0].replace(sequel, "").trim() : base;
    if (name.length < 3 || /^(?:the|game|app|unknown|part|chapter|episode|season|volume)$/i.test(name)) continue;
    const key = kind + ":" + nameKey(name);
    let group = groups.get(key);
    if (!group) {
      group = { key, name, entries: [], bases: new Set(), hasEdition: false };
      groups.set(key, group);
    }
    group.entries.push({ key: String(game.appid), id: game.appid, name: game.name });
    group.bases.add(nameKey(base));
    if (title !== base) group.hasEdition = true;
  }
  return [...groups.values()]
    .filter(g => g.entries.length > 1 && (kind === "series" ? g.bases.size > 1 : g.hasEdition))
    .map(({ key, name, entries }) => ({ key, name, entries }))
    .sort((a, b) => b.entries.length - a.entries.length || a.name.localeCompare(b.name));
}

export function byRelease(entries: Entry[], details: Record<number, GameDetails>): Entry[] {
  const time = (entry: Entry) => entry.id
    ? extractReleaseTimestamp(bestAvailableReleaseDate(details[entry.id])) ?? Infinity : Infinity;
  return entries.map(entry => ({ entry, time: time(entry) }))
    .sort((a,b) => a.time - b.time || a.entry.name.localeCompare(b.entry.name, undefined, { numeric: true }))
    .map(item => item.entry);
}

export function ordered(group: Group, order: Order): Entry[] {
  if (order === "release" || !group.story) return group.entries;
  const rank = new Map(group.story.map((key,i) => [key, i]));
  return [...group.entries].sort((a,b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity));
}

export function moveEntry(group: Group, order: Order, from: number, to: number): Group {
  const entries = [...ordered(group, order)];
  if (!entries[from] || !entries[to]) return group;
  entries.splice(to, 0, ...entries.splice(from, 1));
  return order === "story" ? { ...group, story: entries.map(e => e.key) } : { ...group, entries };
}

export function replaceEntry(group: Group, key: string, next?: Entry): Group {
  if (next && group.entries.some(e => e.key === next.key && e.key !== key)) return group;
  return {
    ...group,
    entries: group.entries.flatMap(e => e.key === key ? next ?? [] : e),
    story: group.story?.flatMap(k => k === key ? next?.key ?? [] : k),
    preferred: group.preferred === key ? next?.key : group.preferred,
  };
}

export function collectionIds(group: Group, library: Library, preferredOnly: boolean) {
  return [...new Set(group.entries.flatMap(({ id, key }) =>
    id && library[id] && !library[id].is_collection_only && Number.isSafeInteger(id) && id > 0 &&
    (!preferredOnly || key === group.preferred) ? [id] : []))];
}

type Family = Pick<FamilyLibraryApp, "app_type" | "name" | "is_owned_by_current_user" | "is_family_shared" | "exclude_reason">;
type Metadata = Pick<GameDetails, "name" | "categories" | "tags"> & {
  dlc?: number[];
  type?: string;
};
export interface Dlc {
  id: number;
  name: string;
  base?: string;
  evidence: "metadata" | "title";
  ownership: "owned" | "shared" | "unknown";
}

type Index = Record<number, { name: string }>;
// steamAppIndexStore replaces the full index on refresh. Keep only the relevant
// prefixes, so each metadata update doesn't scan the entire Steam catalog.
const indexes = new WeakMap<Index, Map<number, string>>();
function addonPrefixes(index: Index) {
  const cached = indexes.get(index);
  if (cached) return cached;
  const prefixes = new Map<number, string>();
  for (const key in index) {
    const id = Number(key);
    const name = index[id]?.name;
    if (!name || !extra.test(name)) continue;
    const normalized = clean(name);
    const prefix = normalized.split(/:\s+|\s+[–—-]\s+/)[0];
    if (prefix !== normalized) prefixes.set(id, nameKey(prefix));
  }
  indexes.set(index, prefixes);
  return prefixes;
}

export function gamesWithoutDlcData(library: Library, details: Record<number, Metadata>, rows: Dlc[]) {
  const extras = new Set(rows.map(row => row.id));
  return Object.values(library).filter(game => !game.is_collection_only && !extras.has(game.appid) &&
    !Array.isArray(details[game.appid]?.dlc));
}

/** Use cached data only. A base game's DLC list is evidence of a link, never a license. */
export function findDlc(library: Library, details: Record<number, Metadata>,
    family: Record<number, Family>, index: Index) {
  const titles = new Map<string, string>();
  const rows = new Map<number, Dlc>();
  const add = (id: number, evidence: Dlc["evidence"], base?: string) => {
    if (!Number.isSafeInteger(id) || id <= 0 || rows.has(id)) return;
    const app = family[id];
    const game = library[id];
    const name = game?.name || app?.name || details[id]?.name || index[id]?.name || "App " + id;
    const prefix = clean(name).split(/:\s+|\s+[–—-]\s+/)[0];
    const ownership = app?.is_owned_by_current_user ? "owned" :
      app?.is_family_shared && app.exclude_reason === 0 ? "shared" :
      !app && game && !game.is_collection_only ? "owned" : "unknown";
    rows.set(id, { id, name, ownership, evidence, base: base || (prefix !== clean(name) ? titles.get(nameKey(prefix)) : undefined) });
  };
  for (const game of Object.values(library)) {
    titles.set(nameKey(game.name), game.name);
    const ids = details[game.appid]?.dlc;
    if (Array.isArray(ids)) for (const id of ids) if (id !== game.appid) add(id, "metadata", game.name);
  }
  for (const [id, app] of Object.entries(family)) {
    // Steam EAppType.k_EAppTypeDLC
    if (app.app_type === 32) add(Number(id), "metadata");
    else if (!library[Number(id)] && app.name && extra.test(app.name)) add(Number(id), "title");
  }
  for (const game of Object.values(library)) {
    const meta = details[game.appid];
    if (meta?.type === "dlc" || meta?.categories?.includes("Downloadable Content")) add(game.appid, "metadata");
    else if (extra.test(game.name) || meta?.tags?.includes("DLC")) add(game.appid, "title");
  }
  // Restrict unowned candidates to exact base-title prefixes in the existing offline index.
  for (const [id, prefix] of addonPrefixes(index)) {
    if (titles.has(prefix)) add(id, "title");
  }
  return [...rows.values()].sort((a,b) => a.ownership.localeCompare(b.ownership) || a.name.localeCompare(b.name));
}

import { normalizeGameTitleForIdentity } from "../../lib/gameIdentity";
import { isPlaceholderGameName } from "../../lib/libraryMerge";
import type { GameDetails, OwnedGame, SteamCollection } from "../../lib/types";

export const editable = (c: SteamCollection) => !c.is_dynamic && !c.is_deleted;
export const fields = ["tags", "genres", "developers", "categories"] as const;
type Field = (typeof fields)[number];
export type Weights = Record<Field, number>;
export const defaults: Weights = { tags: 4, genres: 3, developers: 2, categories: 1 };

interface Match {
  field: Field;
  label: string;
  hits: number;
}
export interface Suggestion {
  id: number;
  score: number;
  matches: Match[];
}

// One vote per example for each term. At most one matching term per field
// contributes to a game's score, regardless of how many tags it has.
export function suggest(
  games: Record<number, OwnedGame>,
  details: Record<number, GameDetails>,
  tags: Record<number, string[]>,
  source: SteamCollection,
  weights: Weights,
) {
  const members = new Set(source.added);
  const omit = new Set([...members, ...source.removed]);
  const votes = fields.map(field => ({ field, counts: new Map<string, number>() }));
  const values = (id: number, field: Field) => {
    const raw = details[id]?.[field] ?? [];
    return field === "tags" && tags[id]?.length ? raw.concat(tags[id]) : raw;
  };
  const normalize = (label: string) => label.trim().toLowerCase();
  let examples = 0;
  for (const id of members) {
    let used = false;
    for (const { field, counts } of votes) {
      if (!weights[field]) continue;
      for (const key of new Set(values(id, field).map(normalize))) {
        if (!key) continue;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        used = true;
      }
    }
    if (used) examples++;
  }
  const active = votes.filter(v => v.counts.size);
  const total = examples * active.reduce((sum, v) => sum + weights[v.field], 0);
  const suggestions: Suggestion[] = [];
  if (total) {
    for (const { appid: id } of Object.values(games)) {
      if (omit.has(id) || !Number.isSafeInteger(id) || id <= 0) continue;
      const matches: Match[] = [];
      let points = 0;
      for (const { field, counts } of active) {
        let hits = 0;
        let label = "";
        for (const value of values(id, field)) {
          const n = counts.get(normalize(value)) ?? 0;
          if (n > hits) {
            hits = n;
            label = value;
            if (hits === examples) break;
          }
        }
        if (hits) {
          points += hits * weights[field];
          matches.push({ field, label, hits });
        }
      }
      if (points) suggestions.push({ id, matches, score: Math.max(1, Math.round(100 * points / total)) });
    }
    suggestions.sort((a, b) => b.score - a.score || a.id - b.id);
  }
  return { suggestions, examples };
}

export function filterSuggestions(suggestions: Suggestion[], minimum: number, excluded: number[]) {
  const blocked = new Set(excluded);
  return suggestions.filter(s => !blocked.has(s.id) && s.score >= minimum);
}

const toolTitle = /\b(?:dedicated server|server tool|mod tools?|authoring tools?|sdk|steamworks common redistributables|steam linux runtime|steamvr|proton (?:experimental|hotfix|\d+)|playtest|public test server|benchmark tool|map editor|level editor)\b|\b(?:demo|soundtrack|toolkit|benchmark|tools)$/i;

export function inspectTitles(games: OwnedGame[]) {
  const tools: number[] = [];
  const groups = new Map<string, number[]>();
  for (const { appid, name } of games) {
    if (isPlaceholderGameName(appid, name)) continue;
    if (toolTitle.test(name)) tools.push(appid);
    // Plain names need no Unicode folding, punctuation cleanup or edition matching.
    const plain = /^[a-z0-9]+(?: [a-z0-9]+)*$/i.test(name) && !/\b(?:edition|remaster(?:ed)?)$/i.test(name);
    const key = plain ? name.toLowerCase() : normalizeGameTitleForIdentity(name) || name.trim().normalize("NFKC").toLowerCase();
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(appid);
    else groups.set(key, [appid]);
  }
  return { tools, duplicates: Array.from(groups.values()).filter(group => group.length > 1).flat() };
}

export interface Overlap {
  a: SteamCollection;
  b: SteamCollection;
  common: number;
  union: number;
}

export function inspectCollections(collections: SteamCollection[]) {
  const empty: SteamCollection[] = [];
  const similar: Overlap[] = [];
  const frequency = new Map<number, number>();
  const entries = [];
  for (const collection of collections) {
    if (!editable(collection)) continue;
    if (!collection.added.length) {
      empty.push(collection);
      continue;
    }
    const ids = new Set(collection.added);
    for (const id of ids) frequency.set(id, (frequency.get(id) ?? 0) + 1);
    entries.push({ collection, ids });
  }

  // At 80% Jaccard similarity, two sets must share an ID within their
  // rarest floor(size / 5) + 1 IDs. Index just those prefixes, and verify
  // candidates exactly. Index only one representative of identical sets.
  type Entry = (typeof entries)[number];
  const byPrefix = new Map<number, Entry[]>();
  entries.sort((a, b) => a.ids.size - b.ids.size);
  const rareFirst = (a: number, b: number) => frequency.get(a)! - frequency.get(b)! || a - b;
  for (const entry of entries) {
    const { ids, collection } = entry;
    const prefix = [...ids].sort(rareFirst).slice(0, Math.floor(ids.size / 5) + 1);
    const candidates = new Set<Entry>();
    for (const id of prefix) {
      for (const candidate of byPrefix.get(id) ?? []) {
        if (candidate.ids.size * 5 >= ids.size * 4) candidates.add(candidate);
      }
    }
    let identical = false;
    for (const candidate of candidates) {
      let common = 0;
      for (const id of candidate.ids) if (ids.has(id)) common++;
      const union = ids.size + candidate.ids.size - common;
      if (common * 5 < union * 4) continue;
      similar.push({ a: candidate.collection, b: collection, common, union });
      if (common === union) identical = true;
    }
    if (identical) continue;
    for (const id of prefix) {
      const bucket = byPrefix.get(id);
      if (bucket) bucket.push(entry);
      else byPrefix.set(id, [entry]);
    }
  }
  return { empty, similar, categorized: frequency };
}

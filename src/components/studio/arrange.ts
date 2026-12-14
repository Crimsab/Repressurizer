import { normalizeGameTitleForIdentity } from "../../lib/gameIdentity";
import { isPlaceholderGameName } from "../../lib/libraryMerge";
import type { GameDetails, OwnedGame, SteamCollection } from "../../lib/types";

export const editable = (c: SteamCollection) => !c.is_dynamic && !c.is_deleted &&
  c.id !== "hidden" && c.id !== "favorite" && c.key !== "user-collections.hidden" && c.key !== "user-collections.favorite";
export const fields = ["tags", "genres", "developers", "categories"] as const;
type Field = (typeof fields)[number];
export type Weights = Record<Field, number>;
export const defaults: Weights = { tags: 4, genres: 3, developers: 2, categories: 1 };

interface Match {
  field: Field;
  label: string;
  hits: number;
  rejected?: number;
}
export interface Suggestion {
  id: number;
  score: number;
  matches: Match[];
  confirmed?: boolean;
  totalWeight: number;
}

export interface Feedback {
  positive: number[];
  excluded: number[];
}
export const noFeedback: Feedback = { positive: [], excluded: [] };

export function confidence(score: number, examples: number) {
  if (score >= 70 && examples >= 2) return "high";
  return score >= 40 ? "medium" : "low";
}

// A vote counts once per title and term. Rejected examples only dilute
// terms they actually share, never an unrelated genre or developer.
export function suggest(
  games: Record<number, OwnedGame>,
  details: Record<number, GameDetails>,
  tags: Record<number, string[]>,
  source: SteamCollection,
  weights: Weights,
  feedback = noFeedback,
  minimum = 1,
) {
  const members = new Set(source.added);
  const omit = new Set([...members, ...source.removed, ...feedback.excluded]);
  const positive = new Set(feedback.positive.filter(id => games[id] && !omit.has(id)));
  const votes = fields.filter(field => weights[field]).map(field => ({
    field, counts: new Map<string, number>(), rejected: new Map<string, number>(),
  }));
  const values = (id: number, field: Field) => {
    const raw = details[id]?.[field] ?? [];
    return field === "tags" && tags[id]?.length ? raw.concat(tags[id]) : raw;
  };
  const normalize = (label: string) => label.trim().toLowerCase();
  function vote(id: number, negative: boolean) {
    let used = false;
    for (const v of votes) {
      const counts = negative ? v.rejected : v.counts;
      for (const key of new Set(values(id, v.field).map(normalize))) {
        if (!key) continue;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        used = true;
      }
    }
    return used;
  }
  let examples = 0;
  for (const id of members) if (vote(id, false)) examples++;
  for (const id of positive) if (vote(id, false)) examples++;
  for (const id of new Set(feedback.excluded)) if (games[id] && !members.has(id)) vote(id, true);
  const active = votes.filter(v => v.counts.size);
  const totalWeight = active.reduce((sum, v) => sum + weights[v.field], 0);
  const total = examples * totalWeight;
  const suggestions: Suggestion[] = [];
  if (total) {
    for (const { appid: id } of Object.values(games)) {
      if (omit.has(id) || !Number.isSafeInteger(id) || id <= 0) continue;
      const matches: Match[] = [];
      let points = 0;
      for (const { field, counts, rejected } of active) {
        let hits = 0;
        let against = 0;
        let label = "";
        for (const value of values(id, field)) {
          const key = normalize(value);
          const n = counts.get(key);
          if (!n) continue;
          const negatives = rejected.size ? rejected.get(key) ?? 0 : 0;
          if (!hits || n * (examples + against) > hits * (examples + negatives)) {
            hits = n;
            against = negatives;
            label = value.trim();
            if (hits === examples && !against) break;
          }
        }
        if (hits) {
          points += against ? hits * weights[field] * examples / (examples + against) : hits * weights[field];
          const match: Match = { field, label, hits };
          if (against) match.rejected = against;
          matches.push(match);
        }
      }
      if (points) {
        const score = Math.max(1, Math.round(100 * points / total));
        const confirmed = positive.size > 0 && positive.has(id);
        if (score < minimum && !confirmed) continue;
        const suggestion: Suggestion = { id, matches, score, totalWeight };
        if (confirmed) suggestion.confirmed = true;
        suggestions.push(suggestion);
      }
    }
    suggestions.sort((a, b) => b.score - a.score || a.id - b.id);
  }
  return { suggestions, examples };
}

// Only compute the breakdown for displayed rows. Round cumulative points
// so the components add up to the exact score shown in the list.
export function breakdown(s: Suggestion, examples: number, weights: Weights) {
  let total = 0;
  let rounded = 0;
  return s.matches.map((match, i) => {
    total += 100 * weights[match.field] * match.hits / (s.totalWeight * (examples + (match.rejected ?? 0)));
    const next = i === s.matches.length - 1 ? s.score : Math.round(total);
    const points = next - rounded;
    rounded = next;
    return { ...match, points };
  }).sort((a, b) => b.points - a.points);
}

export function filterSuggestions(suggestions: Suggestion[], minimum: number, excluded: number[]) {
  const blocked = excluded.length ? new Set(excluded) : null;
  return suggestions.filter(s => !blocked?.has(s.id) && (s.confirmed || s.score >= minimum));
}

const toolTitle = /\b(?:dedicated server|server tool|mod tools?|authoring tools?|sdk|steamworks common redistributables|steam linux runtime|steamvr|proton (?:experimental|hotfix|\d+)|playtest|public test server|benchmark tool|map editor|level editor)\b|\b(?:demo|soundtrack|toolkit|benchmark|tools)$/i;
const softwareGenre = /^(?:software|utilities|animation & modeling|audio production|design & illustration|game development|photo editing|video production|web publishing|software training|utilità|produzione audio|produzione video|sviluppo di videogiochi)$/i;
const edition = /(?:\s*[:–—-]\s*|\s+)(?:(?:digital )?(?:deluxe|premium|gold|platinum|special|legendary|collector['’]?s|remastered|classic|extended|hd|game of the year|goty)(?: edition)?|hd remaster(?:ed)?|director['’]?s cut|final cut|redux|remake)$/i;

function titleKey(title: string) {
  const base = title.replace(/[™®©]/g, "").trim().replace(edition, "");
  if (/^[a-z0-9]+(?: [a-z0-9]+)*$/i.test(base) && !/\b(?:edition|remaster(?:ed)?)$/i.test(base)) return base.toLowerCase();
  // Keep non-Latin letters. ASCII folding alone can collapse unrelated titles to "2".
  const folded = base.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  if (/[^a-z]/u.test(folded.replace(/[^\p{L}]/gu, ""))) {
    return folded.replace(/\s*\(\d{4}\)$|\s+(?:remaster(?:ed)?|(?:definitive|ultimate|complete|enhanced) edition)$/i, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  return normalizeGameTitleForIdentity(base);
}

export function inspectTitles(
  games: OwnedGame[],
  details: Record<number, GameDetails> = {},
  apps: Record<number, { app_type: number }> = {},
) {
  const available: number[] = [];
  const tools: number[] = [];
  const software: number[] = [];
  const unused: number[] = [];
  const groups = new Map<string, number[]>();
  for (const { appid, name, playtime_forever, rtime_last_played, is_collection_only } of games) {
    if (!Number.isSafeInteger(appid) || appid <= 0 || is_collection_only || isPlaceholderGameName(appid, name)) continue;
    available.push(appid);
    if (playtime_forever === 0 && rtime_last_played === 0) unused.push(appid);
    const type = apps[appid]?.app_type;
    if (type === 2 || (!type && details[appid]?.genres?.some(g => softwareGenre.test(g.trim())))) software.push(appid);
    else if (type === 4 || type === 8 || type === 8192 || toolTitle.test(name)) tools.push(appid);
    const key = titleKey(name);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(appid);
    else groups.set(key, [appid]);
  }
  const editions = Array.from(groups.values()).filter(group => group.length > 1);
  return { available, tools, software, unused, editions, duplicates: editions.flat() };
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

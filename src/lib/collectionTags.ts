import type { OwnedGame, SteamCollection } from "./types";

/** A leading label such as "(Tag) " that AutoCat rules and Depressurizer put before the category name. */
const LABEL_PREFIX = /^\([^)]*\)\s*/;

export function hasLabelPrefix(name: string): boolean {
  return tagFromCollectionName(name, true) !== tagFromCollectionName(name, false);
}

/** Tags are stored trimmed and in lower case, like the ones typed on a game's page. */
export function tagFromCollectionName(name: string, stripPrefix: boolean): string {
  const full = name.trim();
  return ((stripPrefix && full.replace(LABEL_PREFIX, "").trim()) || full).toLowerCase();
}

/** Collections whose games are known: Steam computes dynamic ones, and Hidden is a visibility setting. */
export function taggableCollections(collections: SteamCollection[]): SteamCollection[] {
  return collections.filter((collection) =>
    !collection.is_dynamic && !collection.is_deleted && collection.id !== "hidden" && collection.name.trim() !== "");
}

/** Returns only the tags each library game does not have yet. */
export function planCollectionTags(
  collections: SteamCollection[],
  games: Record<number, OwnedGame>,
  tags: Record<number, string[]>,
  stripPrefix: boolean,
): Record<number, string[]> {
  const additions = new Map<number, Set<string>>();
  const existing = new Map<number, Set<string>>();
  for (const collection of collections) {
    const tag = tagFromCollectionName(collection.name, stripPrefix);
    for (const appId of collection.added) {
      if (!games[appId]) continue;
      let known = existing.get(appId);
      if (!known) existing.set(appId, known = new Set((tags[appId] ?? []).map((item) => item.toLowerCase())));
      if (known.has(tag)) continue;
      known.add(tag);
      const added = additions.get(appId);
      if (added) added.add(tag);
      else additions.set(appId, new Set([tag]));
    }
  }
  return Object.fromEntries([...additions].map(([appId, added]) => [appId, [...added]]));
}

import { captureCollectionOperation, isCurrentProfile, type CollectionOperation } from "../../lib/collectionOperations";
import type { SteamCollection } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { editable } from "./arrange";

type Change =
  | { kind: "add" | "remove"; target: SteamCollection; ids: number[] }
  | { kind: "rules"; additions: { target: SteamCollection; ids: number[] }[] }
  | { kind: "create"; name: string; ids: number[] }
  | { kind: "merge"; source: SteamCollection; target: SteamCollection }
  | { kind: "deleteEmpty"; targets: SteamCollection[] };

export interface Review {
  operation: CollectionOperation;
  change: Change;
  ids: number[];
}

export function nameTaken(collections: SteamCollection[], value: string) {
  const normalized = value.trim().toLowerCase();
  return collections.some(c => c.name.trim().toLowerCase() === normalized);
}

export function preview(change: Change): Review | null {
  const operation = captureCollectionOperation();
  // Store mutations address collections by key. An ambiguous key could delete
  // a non-empty sibling or send the reviewed games to a different target.
  const available = new Set<SteamCollection>();
  const byKey = new Map<string, SteamCollection>();
  for (const c of operation.collections) {
    const existing = byKey.get(c.key);
    if (existing) available.delete(existing);
    else {
      byKey.set(c.key, c);
      if (editable(c)) available.add(c);
    }
  }
  if (change.kind === "rules") {
    const ids = new Set<number>();
    const additions = [];
    for (const { target, ids: candidates } of change.additions) {
      // Reject a repeated target or stale proposal as a whole, before staging.
      if (!available.delete(target)) return null;
      const blocked = new Set([...target.added, ...target.removed]);
      const unique = [...new Set(candidates)];
      if (!unique.length || unique.some(id => !Number.isSafeInteger(id) || id <= 0 || blocked.has(id))) return null;
      for (const id of unique) ids.add(id);
      additions.push({ target, ids: unique });
    }
    return ids.size ? { operation, change: { kind: "rules", additions }, ids: [...ids] } : null;
  }
  if (change.kind === "deleteEmpty") {
    if (!change.targets.length || change.targets.some(c => !available.has(c) || c.added.length)) return null;
    return { operation, change, ids: [] };
  }
  if (change.kind === "create") {
    if (!change.name.trim() || nameTaken(operation.collections, change.name)) return null;
  } else if (!available.has(change.target)) return null;

  if (change.kind === "merge" && (!available.has(change.source) || change.source.key === change.target.key)) return null;
  const before = new Set(change.kind === "create" ? [] : change.target.added);
  const candidates = change.kind === "merge" ? change.source.added : change.ids;
  const ids = [...new Set(candidates)].filter(id => before.has(id) === (change.kind === "remove"));
  if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) return null;
  if (!ids.length && change.kind !== "merge") return null;
  return { operation, change, ids };
}

// Accept a pre-existing draft, but never stage or undo across a save, profile
// change, or intervening edit. Each operation uses exactly one history entry.
export function current(operation: CollectionOperation) {
  const state = useCategoryStore.getState();
  return isCurrentProfile(operation) && operation.collections === state.collections && operation.saved === state._saved;
}

export function stage({ operation, change, ids }: Review) {
  if (!current(operation)) return null;
  const store = useCategoryStore.getState();
  switch (change.kind) {
    case "rules": {
      const byTarget = new Map(change.additions.map(a => [a.target, a.ids]));
      store.applyImportedCollections(operation.collections.map(c => {
        const extra = byTarget.get(c);
        return extra ? { ...c, added: [...c.added, ...extra] } : c;
      }), "autocat");
      // The import action resets the sidebar. This batch only adds memberships,
      // so every previously selected collection still exists.
      if (store.activeCategory !== "all") store.setActiveCategory(store.activeCategory);
      if (store.selectedCategoryKeys.length) store.setSelectedCategoryKeys(store.selectedCategoryKeys);
      break;
    }
    case "add": store.addGamesToCategory(change.target.key, ids); break;
    case "create": store.addCategoryWithGames(change.name, ids); break;
    case "remove": store.removeGamesFromCategory(change.target.key, ids); break;
    case "merge": store.mergeCategories(change.source.key, change.target.key); break;
    case "deleteEmpty": store.removeCategories(change.targets.map(c => c.key)); break;
  }
  const after = captureCollectionOperation();
  return after.collections === operation.collections ? null : after;
}

export function undoStage(operation: CollectionOperation) {
  if (current(operation)) useCategoryStore.getState().undo();
}

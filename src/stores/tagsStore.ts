import { create } from "zustand";
import { saveAppData, loadAppData } from "../lib/tauri";
import { runtimeGeneration } from "../lib/runtimeGeneration";

const STORAGE_KEY = "repressurizer-game-tags";

function loadTags(): Record<number, string[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveTags(tags: Record<number, string[]>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tags));
  } catch {}
  saveAppData("tags.json", JSON.stringify(tags)).catch(() => {});
}

interface TagsState {
  tags: Record<number, string[]>;
  addTag: (appId: number, tag: string) => void;
  removeTag: (appId: number, tag: string) => void;
  setTags: (appId: number, tags: string[]) => void;
  /** Bulk edits write storage once, however many games they touch. */
  addTagsToGames: (additions: Record<number, string[]>) => void;
  removeTagsFromGames: (removals: Record<number, string[]>) => void;
  getAllTags: () => string[];
  restoreAll: (tags: Record<number, string[]>) => void;
  hydrate: () => Promise<void>;
}

export const useTagsStore = create<TagsState>((set, get) => ({
  tags: loadTags(),

  addTag: (appId, tag) =>
    set((state) => {
      const existing = state.tags[appId] ?? [];
      if (existing.includes(tag)) return state;
      const next = { ...state.tags, [appId]: [...existing, tag] };
      saveTags(next);
      return { tags: next };
    }),

  removeTag: (appId, tag) =>
    set((state) => {
      const existing = state.tags[appId] ?? [];
      const filtered = existing.filter((t) => t !== tag);
      const next = { ...state.tags };
      if (filtered.length === 0) {
        delete next[appId];
      } else {
        next[appId] = filtered;
      }
      saveTags(next);
      return { tags: next };
    }),

  setTags: (appId, tags) =>
    set((state) => {
      const next = { ...state.tags };
      if (tags.length === 0) {
        delete next[appId];
      } else {
        next[appId] = tags;
      }
      saveTags(next);
      return { tags: next };
    }),

  addTagsToGames: (additions) =>
    set((state) => {
      const next = { ...state.tags };
      for (const [appId, tags] of Object.entries(additions)) {
        next[Number(appId)] = [...new Set([...(next[Number(appId)] ?? []), ...tags])];
      }
      saveTags(next);
      return { tags: next };
    }),

  removeTagsFromGames: (removals) =>
    set((state) => {
      const next = { ...state.tags };
      for (const [appId, tags] of Object.entries(removals)) {
        const kept = (next[Number(appId)] ?? []).filter((tag) => !tags.includes(tag));
        if (kept.length > 0) next[Number(appId)] = kept;
        else delete next[Number(appId)];
      }
      saveTags(next);
      return { tags: next };
    }),

  getAllTags: () => {
    const all = Object.values(get().tags).flat();
    return [...new Set(all)].sort();
  },
  restoreAll: (tags) => { const next = structuredClone(tags); saveTags(next); set({ tags: next }); },

  hydrate: async () => {
    const generation = runtimeGeneration();
    const before = get().tags;
    try {
      const raw = await loadAppData("tags.json");
      if (generation !== runtimeGeneration() || get().tags !== before) return;
      if (raw) {
        const parsed: Record<number, string[]> = JSON.parse(raw);
        const local = get().tags;
        const merged = { ...local, ...parsed };
        set({ tags: merged });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }
    } catch {}
  },
}));

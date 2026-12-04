import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { enqueuePersistence } from "../lib/persistenceQueue";
import { fetchProtonDbSummary, type ProtonDbSummary } from "../lib/tauri";
import { normalizeProtonDbTier } from "../lib/protondb";

const PROTONDB_CACHE_KEY = "protondb_cache.json";
export const PROTONDB_TTL_MS = 14 * 24 * 60 * 60 * 1000;

interface ProtonDbState {
  summaries: Record<number, ProtonDbSummary>;
  hydrated: boolean;
  fetching: Record<number, boolean>;
  hydrate: () => Promise<void>;
  fetchOne: (appId: number, force?: boolean) => Promise<ProtonDbSummary | null>;
  fetchBatch: (appIds: number[], concurrency?: number) => Promise<void>;
  setSummary: (summary: ProtonDbSummary) => void;
  clear: () => void;
}

const inFlight = new Map<number, Promise<ProtonDbSummary | null>>();

function parseCache(raw: string | null): Record<number, ProtonDbSummary> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, Partial<ProtonDbSummary>>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<number, ProtonDbSummary> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      const appId = Number(key);
      if (!Number.isInteger(appId) || appId <= 0 || !entry || typeof entry !== "object") continue;
      const tier = normalizeProtonDbTier(entry.tier);
      if (!tier) continue;
      out[appId] = {
        appId,
        tier,
        bestReportedTier: normalizeProtonDbTier(entry.bestReportedTier) ?? null,
        trendingTier: normalizeProtonDbTier(entry.trendingTier) ?? null,
        confidence: typeof entry.confidence === "string" ? entry.confidence : null,
        score: typeof entry.score === "number" && Number.isFinite(entry.score) ? entry.score : null,
        total: typeof entry.total === "number" && Number.isFinite(entry.total) ? Math.max(0, Math.trunc(entry.total)) : 0,
        fetchedAt: typeof entry.fetchedAt === "number" && Number.isFinite(entry.fetchedAt) ? entry.fetchedAt : 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function persist(summaries: Record<number, ProtonDbSummary>) {
  void enqueuePersistence(
    PROTONDB_CACHE_KEY,
    () => JSON.stringify(summaries),
    (data) => invoke("save_app_data", { key: PROTONDB_CACHE_KEY, data }),
    250,
  ).catch(() => {});
}

export function isProtonDbSummaryFresh(summary: ProtonDbSummary | undefined, now = Date.now()): boolean {
  if (!summary || !summary.fetchedAt) return false;
  return now - summary.fetchedAt < PROTONDB_TTL_MS;
}

export const useProtonDbStore = create<ProtonDbState>((set, get) => ({
  summaries: {},
  hydrated: false,
  fetching: {},

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const raw = await invoke<string | null>("load_app_data", { key: PROTONDB_CACHE_KEY });
      const parsed = parseCache(raw);
      set((state) => ({
        summaries: { ...parsed, ...state.summaries },
        hydrated: true,
      }));
    } catch {
      set({ hydrated: true });
    }
  },

  setSummary: (summary) => {
    set((state) => {
      const summaries = { ...state.summaries, [summary.appId]: summary };
      persist(summaries);
      return { summaries };
    });
  },

  fetchOne: async (appId, force = false) => {
    if (!Number.isInteger(appId) || appId <= 0) return null;
    const existing = get().summaries[appId];
    if (!force && isProtonDbSummaryFresh(existing)) {
      return existing;
    }
    const existingPromise = inFlight.get(appId);
    if (existingPromise) return existingPromise;

    set((state) => ({ fetching: { ...state.fetching, [appId]: true } }));
    const promise = (async () => {
      try {
        const summary = await fetchProtonDbSummary(appId);
        get().setSummary(summary);
        return summary;
      } catch {
        return get().summaries[appId] ?? null;
      } finally {
        inFlight.delete(appId);
        set((state) => {
          const next = { ...state.fetching };
          delete next[appId];
          return { fetching: next };
        });
      }
    })();

    inFlight.set(appId, promise);
    return promise;
  },

  fetchBatch: async (appIds, concurrency = 4) => {
    const queue = [...new Set(appIds)].filter((id) => !isProtonDbSummaryFresh(get().summaries[id]));
    if (queue.length === 0) return;
    const limit = Math.max(1, Math.min(8, concurrency));
    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        const current = queue[cursor++];
        if (current !== undefined) {
          await get().fetchOne(current);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, () => worker()));
  },

  clear: () => {
    set({ summaries: {}, fetching: {} });
    persist({});
  },
}));

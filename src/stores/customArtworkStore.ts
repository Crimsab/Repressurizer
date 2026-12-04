import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { enqueuePersistence } from "../lib/persistenceQueue";

const CUSTOM_ARTWORK_KEY = "custom_artwork.json";
const MAX_URL_LENGTH = 2048;

export interface CustomArtworkOverride {
  headerUrl?: string;
  capsuleUrl?: string;
  updatedAt: number;
}

interface CustomArtworkState {
  overrides: Record<number, CustomArtworkOverride>;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setArtwork: (appId: number, patch: { headerUrl?: string; capsuleUrl?: string }) => void;
  clearArtwork: (appId: number) => void;
}

export function validateCustomArtworkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length > MAX_URL_LENGTH) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function steamGridDbSearchUrl(gameName: string): string {
  const term = encodeURIComponent(gameName.trim());
  return `https://www.steamgriddb.com/search/grids?term=${term}`;
}

function parseOverrides(raw: string | null): Record<number, CustomArtworkOverride> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, Partial<CustomArtworkOverride>>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<number, CustomArtworkOverride> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      const appId = Number(key);
      if (!Number.isInteger(appId) || appId <= 0 || !entry || typeof entry !== "object") continue;
      const headerUrl = typeof entry.headerUrl === "string" ? validateCustomArtworkUrl(entry.headerUrl) : "";
      const capsuleUrl = typeof entry.capsuleUrl === "string" ? validateCustomArtworkUrl(entry.capsuleUrl) : "";
      if (!headerUrl && !capsuleUrl) continue;
      out[appId] = {
        ...(headerUrl ? { headerUrl } : {}),
        ...(capsuleUrl ? { capsuleUrl } : {}),
        updatedAt: typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function persist(overrides: Record<number, CustomArtworkOverride>) {
  void enqueuePersistence(
    CUSTOM_ARTWORK_KEY,
    () => JSON.stringify(overrides),
    (data) => invoke("save_app_data", { key: CUSTOM_ARTWORK_KEY, data }),
    200,
  ).catch(() => {});
}

export const useCustomArtworkStore = create<CustomArtworkState>((set, get) => ({
  overrides: {},
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const raw = await invoke<string | null>("load_app_data", { key: CUSTOM_ARTWORK_KEY });
      const parsed = parseOverrides(raw);
      set((state) => ({
        overrides: { ...parsed, ...state.overrides },
        hydrated: true,
      }));
    } catch {
      set({ hydrated: true });
    }
  },

  setArtwork: (appId, patch) => {
    if (!Number.isInteger(appId) || appId <= 0) return;
    set((state) => {
      const existing = state.overrides[appId];
      const nextHeader = patch.headerUrl !== undefined
        ? validateCustomArtworkUrl(patch.headerUrl)
        : existing?.headerUrl ?? "";
      const nextCapsule = patch.capsuleUrl !== undefined
        ? validateCustomArtworkUrl(patch.capsuleUrl)
        : existing?.capsuleUrl ?? "";

      if (nextHeader === null || nextCapsule === null) {
        return state;
      }

      const nextOverrides = { ...state.overrides };
      if (!nextHeader && !nextCapsule) {
        delete nextOverrides[appId];
      } else {
        nextOverrides[appId] = {
          ...(nextHeader ? { headerUrl: nextHeader } : {}),
          ...(nextCapsule ? { capsuleUrl: nextCapsule } : {}),
          updatedAt: Date.now(),
        };
      }
      persist(nextOverrides);
      return { overrides: nextOverrides };
    });
  },

  clearArtwork: (appId) => {
    set((state) => {
      if (!state.overrides[appId]) return state;
      const nextOverrides = { ...state.overrides };
      delete nextOverrides[appId];
      persist(nextOverrides);
      return { overrides: nextOverrides };
    });
  },
}));

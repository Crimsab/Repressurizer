import { invoke } from "@tauri-apps/api/core";
import { enqueuePersistence, flushPersistence } from "./persistenceQueue";
import type { OwnedGame } from "./types";

const OWNED_GAMES_CACHE_KEY = "owned_games_cache.json";
const MAX_CACHED_ACCOUNTS = 10;
let saveChain: Promise<void> = Promise.resolve();

export interface CachedOwnedLibrary {
  fetchedAt: number;
  games: OwnedGame[];
}

type OwnedGamesCacheMap = Record<string, CachedOwnedLibrary>;

function parseCacheMap(raw: string | null): OwnedGamesCacheMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: OwnedGamesCacheMap = {};
    for (const [steamId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!steamId.trim() || !entry || typeof entry !== "object") continue;
      const candidate = entry as { fetchedAt?: unknown; games?: unknown };
      if (!Array.isArray(candidate.games)) continue;
      const games = candidate.games
        .filter((game): game is OwnedGame => {
          if (!game || typeof game !== "object") return false;
          const record = game as Partial<OwnedGame>;
          return typeof record.appid === "number" && Number.isFinite(record.appid) && record.appid > 0;
        })
        .map((game) => ({
          appid: game.appid,
          name: typeof game.name === "string" ? game.name : "",
          playtime_forever: typeof game.playtime_forever === "number" && Number.isFinite(game.playtime_forever)
            ? game.playtime_forever
            : 0,
          img_icon_url: typeof game.img_icon_url === "string" ? game.img_icon_url : null,
          rtime_last_played: typeof game.rtime_last_played === "number" && Number.isFinite(game.rtime_last_played)
            ? game.rtime_last_played
            : 0,
        }));
      const fetchedAt = typeof candidate.fetchedAt === "number" && Number.isFinite(candidate.fetchedAt)
        ? candidate.fetchedAt
        : 0;
      out[steamId] = { fetchedAt, games };
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadOwnedGamesCache(steamId64: string): Promise<CachedOwnedLibrary | null> {
  const key = steamId64.trim();
  if (!key) return null;
  try {
    const raw = await invoke<string | null>("load_app_data", { key: OWNED_GAMES_CACHE_KEY });
    const map = parseCacheMap(raw);
    return map[key] ?? null;
  } catch {
    return null;
  }
}

export async function saveOwnedGamesCache(
  steamId64: string,
  games: OwnedGame[],
  fetchedAt = Date.now(),
): Promise<void> {
  const key = steamId64.trim();
  if (!key || games.length === 0) return;

  const task = saveChain.then(async () => {
    try {
      await flushPersistence(OWNED_GAMES_CACHE_KEY);
      const raw = await invoke<string | null>("load_app_data", { key: OWNED_GAMES_CACHE_KEY });
      const map = parseCacheMap(raw);
      map[key] = { fetchedAt, games };

      const entries = Object.entries(map)
        .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
        .slice(0, MAX_CACHED_ACCOUNTS);
      const trimmed: OwnedGamesCacheMap = Object.fromEntries(entries);
      const serialized = JSON.stringify(trimmed);
      await enqueuePersistence(
        OWNED_GAMES_CACHE_KEY,
        () => serialized,
        (data) => invoke("save_app_data", { key: OWNED_GAMES_CACHE_KEY, data }),
        150,
      );
      await flushPersistence(OWNED_GAMES_CACHE_KEY);
    } catch {
      // Cache writes must never disrupt library refreshes.
    }
  });
  saveChain = task.catch(() => {});
  return task;
}

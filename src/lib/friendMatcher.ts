import type { GameDetails, HltbTimeMode, OwnedGame } from "./types";
import type { HltbData } from "./tauri";
import { getHltbHours } from "./hltb";

export interface FriendLibrarySnapshot {
  steamId64: string;
  displayName: string;
  games: OwnedGame[];
}

export interface SharedGroupGame {
  mine: OwnedGame;
  friends: Array<{
    steamId64: string;
    displayName: string;
    playtime_forever: number;
  }>;
  combinedPlaytime: number;
}

export interface SharedGameFilters {
  coopOnly: boolean;
  multiplayerOnly: boolean;
  installedOnly: boolean;
  shortHltbOnly: boolean;
  maxShortHours?: number;
}

const COOP_PATTERNS = ["co-op", "coop", "shared/split screen co-op", "online co-op", "lan co-op"];
const MULTIPLAYER_PATTERNS = ["multi-player", "multiplayer", "pvp", "co-op", "coop", "mmo"];

function hasCategoryMatch(details: GameDetails | undefined, patterns: string[]): boolean {
  if (!details) return false;
  const haystacks = [...(details.categories ?? []), ...(details.genres ?? [])].map((v) => v.toLowerCase());
  return haystacks.some((entry) => patterns.some((pattern) => entry.includes(pattern)));
}

export function isCoopGame(details: GameDetails | undefined): boolean {
  return hasCategoryMatch(details, COOP_PATTERNS);
}

export function isMultiplayerGame(details: GameDetails | undefined): boolean {
  return hasCategoryMatch(details, MULTIPLAYER_PATTERNS);
}

export function intersectGroupLibraries(
  myGames: Record<number, OwnedGame>,
  selectedFriends: FriendLibrarySnapshot[],
): SharedGroupGame[] {
  if (selectedFriends.length === 0) return [];

  const friendMaps = selectedFriends.map((friend) => {
    const map = new Map<number, OwnedGame>();
    for (const game of friend.games) {
      map.set(game.appid, game);
    }
    return { ...friend, map };
  });

  const shared: SharedGroupGame[] = [];
  for (const mine of Object.values(myGames)) {
    const matchedFriends: SharedGroupGame["friends"] = [];
    let allOwn = true;
    for (const friend of friendMaps) {
      const theirGame = friend.map.get(mine.appid);
      if (!theirGame) {
        allOwn = false;
        break;
      }
      matchedFriends.push({
        steamId64: friend.steamId64,
        displayName: friend.displayName,
        playtime_forever: theirGame.playtime_forever,
      });
    }
    if (!allOwn) continue;
    const combinedPlaytime =
      mine.playtime_forever +
      matchedFriends.reduce((sum, entry) => sum + entry.playtime_forever, 0);
    shared.push({ mine, friends: matchedFriends, combinedPlaytime });
  }

  shared.sort((a, b) => b.combinedPlaytime - a.combinedPlaytime || a.mine.name.localeCompare(b.mine.name));
  return shared;
}

export function matchesSharedGameFilters(
  appId: number,
  filters: SharedGameFilters,
  context: {
    details: Record<number, GameDetails>;
    installedAppIds: Set<number> | null;
    hltbData: Record<number, HltbData>;
    hltbTimeMode: HltbTimeMode;
  },
): boolean {
  const detail = context.details[appId];
  if (filters.coopOnly && !isCoopGame(detail)) return false;
  if (filters.multiplayerOnly && !isMultiplayerGame(detail)) return false;
  if (filters.installedOnly && !context.installedAppIds?.has(appId)) return false;
  if (filters.shortHltbOnly) {
    const maxHours = filters.maxShortHours ?? 10;
    const hours = getHltbHours(context.hltbData[appId], context.hltbTimeMode);
    if (hours === null || hours <= 0 || hours > maxHours) return false;
  }
  return true;
}

import { describe, expect, it } from "vitest";
import {
  intersectGroupLibraries,
  matchesSharedGameFilters,
  type FriendLibrarySnapshot,
} from "./friendMatcher";
import type { GameDetails, OwnedGame } from "./types";

const makeGame = (appid: number, name: string, playtime_forever = 0): OwnedGame => ({
  appid,
  name,
  playtime_forever,
  img_icon_url: null,
  rtime_last_played: 0,
});

const makeDetail = (app_id: number, categories: string[]): GameDetails => ({
  app_id,
  name: `App ${app_id}`,
  genres: ["Action"],
  categories,
  release_date: null,
  metacritic_score: null,
  developers: [],
  publishers: [],
  supported_languages: [],
  platforms: { windows: true, mac: false, linux: false },
  header_image: null,
  capsule_image: null,
  price_initial: null,
  price_final: null,
  price_currency: null,
  is_free: false,
});

describe("friendMatcher", () => {
  it("intersects games owned by you and all selected friends sorted by combined playtime", () => {
    const myGames: Record<number, OwnedGame> = {
      1: makeGame(1, "It Takes Two", 120),
      2: makeGame(2, "Portal 2", 300),
      3: makeGame(3, "Solo RPG", 500),
    };
    const friends: FriendLibrarySnapshot[] = [
      {
        steamId64: "111",
        displayName: "Alex",
        games: [makeGame(1, "It Takes Two", 60), makeGame(2, "Portal 2", 180), makeGame(3, "Solo RPG", 10)],
      },
      {
        steamId64: "222",
        displayName: "Sam",
        games: [makeGame(1, "It Takes Two", 400), makeGame(2, "Portal 2", 30)],
      },
    ];

    const shared = intersectGroupLibraries(myGames, friends);
    expect(shared.map((item) => item.mine.appid)).toEqual([1, 2]);
    expect(shared[0].combinedPlaytime).toBe(580);
    expect(shared[1].combinedPlaytime).toBe(510);
  });

  it("filters shared games by Co-op, Multiplayer, Installed, and Short HLTB", () => {
    const context = {
      details: {
        1: makeDetail(1, ["Online Co-op", "Multi-player"]),
        2: makeDetail(2, ["Multi-player", "PvP"]),
        3: makeDetail(3, ["Single-player"]),
      },
      installedAppIds: new Set([1, 3]),
      hltbData: {
        1: { main_story: 8, main_extra: 12, completionist: 20 },
        2: { main_story: 25, main_extra: 40, completionist: 80 },
      },
      hltbTimeMode: "main_story" as const,
    };

    expect(
      matchesSharedGameFilters(1, { coopOnly: true, multiplayerOnly: true, installedOnly: true, shortHltbOnly: true }, context),
    ).toBe(true);
    expect(
      matchesSharedGameFilters(2, { coopOnly: true, multiplayerOnly: false, installedOnly: false, shortHltbOnly: false }, context),
    ).toBe(false);
    expect(
      matchesSharedGameFilters(2, { coopOnly: false, multiplayerOnly: true, installedOnly: false, shortHltbOnly: false }, context),
    ).toBe(true);
    expect(
      matchesSharedGameFilters(2, { coopOnly: false, multiplayerOnly: true, installedOnly: false, shortHltbOnly: true }, context),
    ).toBe(false);
  });
});

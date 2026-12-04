import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadOwnedGamesCache, saveOwnedGamesCache } from "./ownedGamesCache";
import { flushPersistence } from "./persistenceQueue";

const files = new Map<string, string>();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args?: { key?: string; data?: string }) => {
    if (command === "load_app_data") return files.get(args?.key ?? "") ?? null;
    if (command === "save_app_data" && args?.key && typeof args.data === "string") {
      files.set(args.key, args.data);
      return null;
    }
    return null;
  }),
}));

describe("ownedGamesCache", () => {
  beforeEach(() => {
    files.clear();
  });

  it("saves and reloads owned games per Steam ID64", async () => {
    await saveOwnedGamesCache(
      "76561198000000001",
      [{ appid: 632470, name: "Disco Elysium", playtime_forever: 720, img_icon_url: null, rtime_last_played: 100 }],
      1_700_000_000_000,
    );
    await flushPersistence("owned_games_cache.json");

    const loaded = await loadOwnedGamesCache("76561198000000001");
    expect(loaded).toEqual({
      fetchedAt: 1_700_000_000_000,
      games: [{ appid: 632470, name: "Disco Elysium", playtime_forever: 720, img_icon_url: null, rtime_last_played: 100 }],
    });
    expect(await loadOwnedGamesCache("76561198999999999")).toBeNull();
  });

  it("returns null gracefully when cache data is corrupt", async () => {
    files.set("owned_games_cache.json", "{broken-json");
    expect(await loadOwnedGamesCache("76561198000000001")).toBeNull();
  });

  it("serializes overlapping account saves so neither account entry is lost", async () => {
    await Promise.all([
      saveOwnedGamesCache(
        "76561198000000001",
        [{ appid: 632470, name: "Disco Elysium", playtime_forever: 10, img_icon_url: null, rtime_last_played: 1 }],
        1_700_000_000_001,
      ),
      saveOwnedGamesCache(
        "76561198000000002",
        [{ appid: 1145360, name: "Hades", playtime_forever: 20, img_icon_url: null, rtime_last_played: 2 }],
        1_700_000_000_002,
      ),
    ]);

    expect((await loadOwnedGamesCache("76561198000000001"))?.games[0]?.appid).toBe(632470);
    expect((await loadOwnedGamesCache("76561198000000002"))?.games[0]?.appid).toBe(1145360);
  });
});

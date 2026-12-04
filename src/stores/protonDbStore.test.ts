import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPersistence } from "../lib/persistenceQueue";

const files = new Map<string, string>();
let mockTier: "platinum" | "gold" = "platinum";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args?: { key?: string; data?: string; appId?: number }) => {
    if (command === "load_app_data") return files.get(args?.key ?? "") ?? null;
    if (command === "save_app_data" && args?.key && typeof args.data === "string") {
      files.set(args.key, args.data);
      return null;
    }
    if (command === "fetch_protondb_summary") {
      return {
        appId: args?.appId ?? 0,
        tier: mockTier,
        bestReportedTier: mockTier,
        trendingTier: mockTier,
        confidence: "strong",
        score: 0.9,
        total: 120,
        fetchedAt: Date.now(),
      };
    }
    return null;
  }),
}));

const { useProtonDbStore, PROTONDB_TTL_MS } = await import("./protonDbStore");

describe("protonDbStore", () => {
  beforeEach(() => {
    files.clear();
    mockTier = "platinum";
    useProtonDbStore.setState({ summaries: {}, hydrated: false, fetching: {} });
  });

  it("fetches, caches, and reuses fresh ProtonDB summaries", async () => {
    const first = await useProtonDbStore.getState().fetchOne(1145360);
    await flushPersistence("protondb_cache.json");
    expect(first?.tier).toBe("platinum");

    // Subsequent fetch uses cache even if upstream changes
    mockTier = "gold";
    const cached = await useProtonDbStore.getState().fetchOne(1145360);
    expect(cached?.tier).toBe("platinum");

    // Force refresh updates cache
    const forced = await useProtonDbStore.getState().fetchOne(1145360, true);
    expect(forced?.tier).toBe("gold");
  });

  it("re-fetches stale cached summaries past TTL", async () => {
    files.set(
      "protondb_cache.json",
      JSON.stringify({
        632470: {
          appId: 632470,
          tier: "silver",
          total: 50,
          fetchedAt: Date.now() - PROTONDB_TTL_MS - 1000,
        },
      }),
    );

    await useProtonDbStore.getState().hydrate();
    expect(useProtonDbStore.getState().summaries[632470]?.tier).toBe("silver");

    const refreshed = await useProtonDbStore.getState().fetchOne(632470);
    expect(refreshed?.tier).toBe("platinum");
  });
});

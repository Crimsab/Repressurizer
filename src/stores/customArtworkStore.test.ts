import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPersistence } from "../lib/persistenceQueue";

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

const {
  useCustomArtworkStore,
  validateCustomArtworkUrl,
  steamGridDbSearchUrl,
} = await import("./customArtworkStore");

describe("customArtworkStore", () => {
  beforeEach(() => {
    files.clear();
    useCustomArtworkStore.setState({ overrides: {}, hydrated: false });
  });

  it("allows only https URLs and rejects http, javascript, and file schemes", () => {
    expect(validateCustomArtworkUrl("https://cdn2.steamgriddb.com/grid/123.png")).toBe(
      "https://cdn2.steamgriddb.com/grid/123.png",
    );
    expect(validateCustomArtworkUrl("")).toBe("");
    expect(validateCustomArtworkUrl("http://example.com/a.png")).toBeNull();
    expect(validateCustomArtworkUrl("javascript:alert(1)")).toBeNull();
    expect(validateCustomArtworkUrl("file:///etc/passwd")).toBeNull();
  });

  it("saves, hydrates, and clears custom artwork overrides", async () => {
    useCustomArtworkStore.getState().setArtwork(1145360, {
      headerUrl: "https://cdn2.steamgriddb.com/grid/hades.png",
    });
    await flushPersistence("custom_artwork.json");

    useCustomArtworkStore.setState({ overrides: {}, hydrated: false });
    await useCustomArtworkStore.getState().hydrate();
    expect(useCustomArtworkStore.getState().overrides[1145360]?.headerUrl).toBe(
      "https://cdn2.steamgriddb.com/grid/hades.png",
    );

    useCustomArtworkStore.getState().clearArtwork(1145360);
    await flushPersistence("custom_artwork.json");
    expect(useCustomArtworkStore.getState().overrides[1145360]).toBeUndefined();
  });

  it("builds an encoded SteamGridDB search URL", () => {
    expect(steamGridDbSearchUrl("Disco Elysium: The Final Cut")).toBe(
      "https://www.steamgriddb.com/search/grids?term=Disco%20Elysium%3A%20The%20Final%20Cut",
    );
  });
});

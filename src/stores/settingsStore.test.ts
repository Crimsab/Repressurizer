import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) { return this.map.get(key) ?? null; }
  setItem(key: string, value: string) { this.map.set(key, String(value)); }
  removeItem(key: string) { this.map.delete(key); }
  clear() { this.map.clear(); }
}

const storage = new MemoryStorage();

vi.stubGlobal("localStorage", storage);
vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });

const { useSettingsStore } = await import("./settingsStore");

describe("settingsStore disk source of truth", () => {
  beforeEach(() => {
    files.clear();
    storage.clear();
    useSettingsStore.getState().reset();
  });

  afterEach(async () => {
    await flushPersistence("settings.json");
  });

  it("resets stale localStorage when settings.json is deleted after a prior disk sync", async () => {
    useSettingsStore.getState().setSettings({
      setupComplete: true,
      apiKey: "secret-key",
      steamId64: "76561198000000001",
    });
    await flushPersistence("settings.json");
    expect(storage.getItem("repressurizer-settings-disk-synced")).toBe("1");

    // Simulate user deleting AppData/settings.json while WebView localStorage still exists.
    files.delete("settings.json");
    await useSettingsStore.getState().hydrateFromDisk();

    expect(useSettingsStore.getState().setupComplete).toBe(false);
    expect(useSettingsStore.getState().apiKey).toBe("");
    expect(storage.getItem("repressurizer-settings")).toBeNull();
    expect(storage.getItem("repressurizer-settings-disk-synced")).toBeNull();
  });

  it("preserves legacy localStorage settings when no prior disk sync occurred", async () => {
    useSettingsStore.getState().setSettings({
      setupComplete: true,
      apiKey: "legacy-key",
      steamId64: "76561198000000002",
    });
    await flushPersistence("settings.json");
    files.delete("settings.json");
    storage.removeItem("repressurizer-settings-disk-synced");

    await useSettingsStore.getState().hydrateFromDisk();

    expect(useSettingsStore.getState().setupComplete).toBe(true);
    expect(useSettingsStore.getState().apiKey).toBe("legacy-key");
  });

  it("hydrates from settings.json and marks disk synced", async () => {
    files.set(
      "settings.json",
      JSON.stringify({
        setupComplete: true,
        apiKey: "disk-key",
        steamId64: "76561198000000003",
        steamPersonaName: "DiskUser",
      }),
    );

    await useSettingsStore.getState().hydrateFromDisk();

    expect(useSettingsStore.getState().apiKey).toBe("disk-key");
    expect(useSettingsStore.getState().steamPersonaName).toBe("DiskUser");
    expect(storage.getItem("repressurizer-settings-disk-synced")).toBe("1");
  });
});

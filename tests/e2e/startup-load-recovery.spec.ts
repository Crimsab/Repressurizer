import { expect, test } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

async function installStartupFailureOverlay(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const win = window as unknown as {
      __TAURI_INTERNALS__: {
        invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
        transformCallback: (callback: (payload: unknown) => void) => number;
        unregisterCallback: (id: number) => void;
      };
      __MOCK_EMIT__?: (event: string, payload?: unknown) => void;
      __MOCK_QUIT_COUNT__?: number;
    };
    const runtime = win.__TAURI_INTERNALS__;
    const originalInvoke = runtime.invoke;
    const callbacks = new Map<number, (payload: unknown) => void>();
    const listeners = new Map<string, Set<number>>();
    let nextCallbackId = 100;

    win.__MOCK_QUIT_COUNT__ = 0;

    runtime.transformCallback = (callback: (payload: unknown) => void) => {
      const id = nextCallbackId++;
      callbacks.set(id, callback);
      return id;
    };

    runtime.unregisterCallback = (id: number) => {
      callbacks.delete(id);
      for (const ids of listeners.values()) ids.delete(id);
    };

    win.__MOCK_EMIT__ = (event: string, payload: unknown = null) => {
      const ids = listeners.get(event);
      if (!ids) return;
      for (const id of ids) {
        callbacks.get(id)?.({ event, id, payload });
      }
    };

    runtime.invoke = async (command: string, args?: Record<string, unknown>) => {
      if (command === "plugin:event|listen") {
        const event = String(args?.event ?? "");
        const handler = Number(args?.handler ?? 0);
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(handler);
        return handler;
      }
      if (command === "plugin:event|unlisten") {
        const event = String(args?.event ?? "");
        const eventId = Number(args?.eventId ?? 0);
        listeners.get(event)?.delete(eventId);
        return null;
      }
      if (command === "quit_app") {
        win.__MOCK_QUIT_COUNT__ = (win.__MOCK_QUIT_COUNT__ ?? 0) + 1;
        return null;
      }
      if (command === "fetch_library") {
        const apiKey = String(args?.apiKey ?? "").trim();
        if (apiKey !== "valid-new-key") {
          throw new Error(
            "Steam library request was rejected by the Steam Web API (HTTP 403 Forbidden). Your Steam Web API key may be invalid or revoked — update it in Settings.",
          );
        }
      }
      if (command === "test_steam_api_key") {
        const apiKey = String(args?.apiKey ?? "").trim();
        if (apiKey !== "valid-new-key") {
          throw new Error("Steam Web API rejected the API key (HTTP 403 Forbidden).");
        }
        return {
          persona_name: "DemoUser",
          game_count: 10,
          library_likely_private: false,
        };
      }
      return originalInvoke(command, args);
    };
  });
}

test("failed startup library load allows updating API key in Settings and auto-reloads", async ({ page }) => {
  await installTauriMock(page);
  await installStartupFailureOverlay(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Failed to load library" })).toBeVisible();
  await expect(page.getByText(/HTTP 403 Forbidden/).first()).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  const settingsDialog = page.getByRole("dialog", { name: "Settings" });
  await expect(settingsDialog).toBeVisible();

  const apiKeyInput = settingsDialog.getByLabel("Steam Web API Key");
  await expect(apiKeyInput).toBeVisible();
  await apiKeyInput.fill("  valid-new-key  ");
  await settingsDialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(settingsDialog.getByText("API key saved.")).toBeVisible();

  await settingsDialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".game-card").first()).toBeVisible();
});

test("close request dialog renders on failed startup screen and quits cleanly", async ({ page }) => {
  await installTauriMock(page);
  await installStartupFailureOverlay(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Failed to load library" })).toBeVisible();

  await page.evaluate(() => {
    const win = window as unknown as { __MOCK_EMIT__?: (event: string) => void };
    win.__MOCK_EMIT__?.("repressurizer-close-requested");
  });

  const closeDialog = page.getByRole("dialog", { name: "Close Repressurizer?" });
  await expect(closeDialog).toBeVisible();
  await closeDialog.getByRole("button", { name: "Quit Repressurizer" }).click();

  await expect.poll(async () => page.evaluate(() => {
    const win = window as unknown as { __MOCK_QUIT_COUNT__?: number };
    return win.__MOCK_QUIT_COUNT__ ?? 0;
  })).toBe(1);
});

test("failed startup screen allows resetting configuration back to setup wizard", async ({ page }) => {
  await installTauriMock(page);
  await installStartupFailureOverlay(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Failed to load library" })).toBeVisible();

  await page.getByRole("button", { name: "Reset & Re-setup" }).click();
  await expect(page.getByText("Reset all settings? You will need to set up again.")).toBeVisible();
  await page.getByRole("button", { name: "Reset & Re-setup" }).click();

  await expect(page.getByRole("button", { name: /Detect Steam/i })).toBeVisible();
});

test("failed startup screen supports Continue offline using cached owned games", async ({ page }) => {
  await installTauriMock(page);
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "repressurizer-app-data:owned_games_cache.json",
      JSON.stringify({
        "76561198000000000": {
          fetchedAt: 1_776_000_000_000,
          games: [
            { appid: 632470, name: "Disco Elysium - The Final Cut", playtime_forever: 720, img_icon_url: null, rtime_last_played: 1_775_000_000 },
            { appid: 1145360, name: "Hades", playtime_forever: 1800, img_icon_url: null, rtime_last_played: 1_776_000_000 },
          ],
        },
      }),
    );
  });
  await installStartupFailureOverlay(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Failed to load library" })).toBeVisible();

  const offlineBtn = page.getByRole("button", { name: /Continue offline/i });
  await expect(offlineBtn).toBeVisible();
  await offlineBtn.click();

  await expect(page.locator(".game-card").first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /Failed to load library/i })).toBeVisible();
});

test("settings allows testing API key inline and switching local Steam accounts", async ({ page }) => {
  await installTauriMock(page);
  await installStartupFailureOverlay(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Failed to load library" })).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  const settingsDialog = page.getByRole("dialog", { name: "Settings" });
  await expect(settingsDialog).toBeVisible();

  // Test invalid key first
  await settingsDialog.getByRole("button", { name: "Test", exact: true }).click();
  await expect(settingsDialog.getByText(/API key test failed/i)).toBeVisible();

  // Test valid key, save, and close
  const apiKeyInput = settingsDialog.getByLabel("Steam Web API Key");
  await apiKeyInput.fill("valid-new-key");
  await settingsDialog.getByRole("button", { name: "Test", exact: true }).click();
  await expect(settingsDialog.getByText(/API key works for DemoUser \(10 games found\)/i)).toBeVisible();

  await settingsDialog.getByRole("button", { name: "Save", exact: true }).click();
  await settingsDialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".game-card").first()).toBeVisible();

  // Reopen Settings on General tab and switch account to DeckUser
  await page.getByRole("button", { name: "Settings" }).click();
  const generalSettings = page.getByRole("dialog", { name: "Settings" });
  await expect(generalSettings).toBeVisible();
  await generalSettings.getByRole("button", { name: "Switch account" }).click();
  await expect(generalSettings.getByText("DeckUser")).toBeVisible();
  await generalSettings.getByRole("button", { name: /DeckUser/i }).click();

  // Settings closes and persists the newly selected Steam account
  await expect(generalSettings).toBeHidden();
  await expect(page.locator(".game-card").first()).toBeVisible();
  const switchedId64 = await page.evaluate(() => {
    const raw = window.localStorage.getItem("repressurizer-settings");
    return raw ? (JSON.parse(raw) as { steamId64?: string }).steamId64 : null;
  });
  expect(switchedId64).toBe("76561198000000001");
});

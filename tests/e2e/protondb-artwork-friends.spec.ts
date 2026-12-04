import { expect, test } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

test("shows ProtonDB badge in game detail and supports custom HTTPS artwork override", async ({ page }) => {
  await installTauriMock(page);
  await page.route("https://cdn2.steamgriddb.com/**", async (route) => {
    await route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="920" height="430"><rect width="920" height="430" fill="#134e4a"/></svg>`,
    });
  });

  await page.goto("/");
  const hadesCard = page.locator(".game-card", { hasText: "Hades" }).first();
  await expect(hadesCard).toBeVisible();
  await hadesCard.dblclick();

  const detailDialog = page.getByRole("dialog", { name: "Hades" });
  await expect(detailDialog).toBeVisible();
  await expect(detailDialog.getByTestId("detail-protondb-badge")).toHaveText(/ProtonDB · Platinum/);

  // Open Artwork panel, reject http://, then save https:// override
  await detailDialog.getByRole("button", { name: "Artwork" }).click();
  const artworkPanel = detailDialog.getByTestId("detail-artwork-panel");
  await expect(artworkPanel).toBeVisible();

  const headerInput = artworkPanel.getByLabel("Custom header URL (HTTPS)");
  await headerInput.fill("http://insecure.example.com/hades.jpg");
  await artworkPanel.getByRole("button", { name: "Save" }).click();
  await expect(artworkPanel.getByText(/Enter valid HTTPS/i)).toBeVisible();

  await headerInput.fill("https://cdn2.steamgriddb.com/grid/hades-custom.png");
  await artworkPanel.getByRole("button", { name: "Save" }).click();
  await expect(artworkPanel).toBeHidden();

  await expect(detailDialog.locator('img[src="https://cdn2.steamgriddb.com/grid/hades-custom.png"]')).toBeVisible();
  await detailDialog.getByRole("button", { name: "Close" }).click();

  // Search filter protondb:platinum finds Hades
  const searchInput = page.locator("[data-search-input]");
  await searchInput.fill("protondb:platinum");
  await expect(page.locator(".game-card")).toHaveCount(1);
  await expect(page.locator(".game-card").first()).toContainText("Hades");
});

test("multi-friend matcher intersects multiple friends and filters by installed/short", async ({ page }) => {
  await installTauriMock(page);
  await page.addInitScript(() => {
    const runtime = (window as unknown as {
      __TAURI_INTERNALS__: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
    }).__TAURI_INTERNALS__;
    const orig = runtime.invoke;
    runtime.invoke = async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "fetch_library" && args?.steamId64 === "76561198000000011") {
        return [
          { appid: 632470, name: "Disco Elysium - The Final Cut", playtime_forever: 200, img_icon_url: null, rtime_last_played: 0 },
          { appid: 1145360, name: "Hades", playtime_forever: 500, img_icon_url: null, rtime_last_played: 0 },
        ];
      }
      if (cmd === "fetch_library" && args?.steamId64 === "76561198000000022") {
        return [
          { appid: 1145360, name: "Hades", playtime_forever: 900, img_icon_url: null, rtime_last_played: 0 },
        ];
      }
      if (cmd === "fetch_player_summary") {
        const id = String(args?.steamId64 ?? "");
        return {
          steamid: id,
          personaname: id.endsWith("11") ? "Alex" : "Sam",
          avatar: "",
        };
      }
      return orig(cmd, args);
    };
  });

  await page.goto("/");
  await expect(page.locator(".game-card").first()).toBeVisible();

  await page.keyboard.press("Control+k");
  await page.getByRole("button", { name: "Friend Comparison" }).click();
  const dialog = page.getByRole("dialog", { name: "Friend Comparison" });
  await expect(dialog).toBeVisible();

  const friendInput = dialog.locator('input[type="text"]').first();
  await friendInput.fill("76561198000000011");
  await dialog.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(dialog.getByText("Alex", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Disco Elysium - The Final Cut")).toBeVisible();
  await expect(dialog.getByText("Hades")).toBeVisible();

  // Add second friend -> intersection narrows strictly to Hades
  await friendInput.fill("76561198000000022");
  await dialog.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(dialog.getByText("Sam", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /All own \(1\)/i })).toBeVisible();
  await expect(dialog.getByText("Hades")).toBeVisible();
  await expect(dialog.getByText("Disco Elysium - The Final Cut")).toBeHidden();

  // Installed filter keeps Hades (installed in tauriMock), Short (≤10h) hides it (Hades HLTB is 22h)
  await dialog.getByRole("button", { name: "Installed", exact: true }).click();
  await expect(dialog.getByText("Hades")).toBeVisible();
  await dialog.getByRole("button", { name: /Short/i }).click();
  await expect(dialog.getByText("Hades")).toBeHidden();
});

test("Smart Sync runs saved Auto-Categorize presets scoped strictly to uncategorized games", async ({ page }) => {
  await installTauriMock(page);
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "repressurizer-autocategorize",
      JSON.stringify({
        presets: [
          {
            id: "preset-smart-sync",
            name: "Unplayed Backlog",
            type: "custom",
            target: "collections",
            config: {
              schema: "repressurizer.customAutoCat",
              version: 1,
              output: { categoryName: "Smart Backlog" },
              logic: {
                op: "all",
                conditions: [
                  { id: "c1", kind: "playtime", maxHoursExclusive: 1 },
                ],
              },
            },
          },
        ],
      }),
    );
  });

  await page.goto("/");
  await expect(page.locator(".game-card").first()).toBeVisible();

  await page.getByRole("button", { name: /Auto-Categorize/i }).click();
  const autoDialog = page.getByRole("dialog", { name: /Auto-Categorize/i });
  await expect(autoDialog).toBeVisible();

  const smartSyncBtn = autoDialog.getByRole("button", { name: /Smart Sync \(Uncategorized\)/i });
  await expect(smartSyncBtn).toBeVisible();
  await smartSyncBtn.click();

  await expect(autoDialog.getByText(/Scoped to \d+ uncategorized/i)).toBeVisible();
  await expect(autoDialog.getByText("Smart Backlog")).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Diary" }).waitFor();
});

test("ctrl+k opens the palette and opens a tool", async ({ page }) => {
  await page.keyboard.press("Control+k");
  await page.getByTestId("command-palette").waitFor();
  await page.getByTestId("command-palette-input").fill("stat");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("command-palette")).toHaveCount(0);
  await expect(page.getByText("Library Statistics", { exact: true }).first()).toBeVisible();
});

test("palette opens a game detail", async ({ page }) => {
  await page.keyboard.press("Control+k");
  await page.getByTestId("command-palette-input").fill("hades");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("game-detail-tabs")).toBeVisible();
});

test("escape closes the palette", async ({ page }) => {
  await page.keyboard.press("Control+k");
  await page.getByTestId("command-palette").waitFor();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("command-palette")).toHaveCount(0);
});

test("game detail opens from Shelves and returns there", async ({ page }) => {
  await page.getByRole("button", { name: "More tools" }).click();
  await page.getByRole("menuitem", { name: "Shelves", exact: true }).click();
  await expect(page.locator("[data-library-shelves]")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByTestId("command-palette-input").fill("#hades");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("game-detail-tabs")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("game-detail-tabs")).toHaveCount(0);
  await expect(page.locator("[data-library-shelves]")).toBeVisible();
});

test("store names reach Import games from both tool searches", async ({ page }) => {
  const more = page.getByRole("button", { name: "More tools" });
  await more.click();
  const menu = page.locator("[data-tool-menu]");
  const search = menu.getByRole("searchbox");
  await expect(search).toBeFocused();
  if (process.env.LIBRARY_SHOTS) {
    await page.evaluate(() => document.fonts.ready);
    await menu.screenshot({path: process.env.LIBRARY_SHOTS + "/library-tools.png", animations:"disabled", caret:"hide"});
  }
  await search.fill("GOG");
  await expect(menu.getByRole("menuitem", {name: "Import games"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await page.keyboard.press("Control+k");
  await page.getByTestId("command-palette-input").fill("Playnite");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-library-tool=transfer]")).toBeVisible();
});

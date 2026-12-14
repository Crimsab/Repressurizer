import { test, expect, type Page } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

async function start(page: Page) {
  await installTauriMock(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
  await page.evaluate(async () => {
    const { useSettingsStore } = await import("/src/stores/settingsStore.ts");
    useSettingsStore.getState().setSettings({ language: "it", sidebarWidth: 224 });
  });
  await expect(page.getByRole("button", { name: /Tutti 11/ })).toBeVisible();
}

async function shot(page: Page, name: string) {
  if (!process.env.LIBRARY_SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: process.env.LIBRARY_SHOTS + "/" + name + ".png", animations: "disabled" });
}

test("Italian library keeps the toolbar on one line and separates hover from selection", async ({ page }) => {
  await start(page);
  const buttons = page.locator("aside [data-library-row]");
  const box = await buttons.nth(0).boundingBox(),
    other = await buttons.nth(1).boundingBox();
  expect(other!.y - box!.y - box!.height).toBeGreaterThanOrEqual(3);
  await buttons.nth(1).hover();
  for (const width of [1280, 1366, 1440, 1120, 1024, 900, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const row = page.locator(".lf-row");
    await expect(row).toBeVisible();
    await expect.poll(() => row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const dimensions = await row.evaluate((el) => {
      const items = [...el.querySelectorAll("button")].filter((b) => b.offsetWidth);
      const midpoints = items.map((b) => b.getBoundingClientRect().y + b.offsetHeight / 2);
      return {
        height: el.clientHeight,
        y: Math.max(...midpoints) - Math.min(...midpoints),
        mode: el.getAttribute("data-fit"),
      };
    });
    expect(dimensions.y).toBeLessThanOrEqual(2);
    expect(dimensions.height).toBeLessThanOrEqual(50);
    await expect(page.getByRole("button", { name: "Avanzati", exact: true })).toBeVisible();
    if (width >= 1280 || width === 320 || width === 900) await shot(page, "filters-" + width);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  const group = page.getByRole("group", { name: "Installazione", exact: true });
  await group.getByRole("button", { name: "Installati", exact: true }).click();
  await expect(page.locator(".game-card")).toHaveCount(3);
  await page.getByRole("button", { name: "Salva ricerca", exact: true }).click();
  await expect(page.getByLabel("Nome raccolta")).toBeVisible();
  await expect(page.getByText(/Anteprima · 3/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Filtri attivi" }).click();
  const active = page.getByRole("dialog", { name: "Filtri attivi" });
  await active.getByRole("button", { name: "Installati", exact: true }).click();
  await expect(page.locator(".game-card")).toHaveCount(11);
  await page.getByRole("button", { name: "Ore giocate", exact: true }).click();
  await page.getByLabel("Ore giocate min", { exact: true }).fill("10");
  await page.getByRole("button", { name: "Fatto", exact: true }).click();
  await expect(page.locator(".game-card")).toHaveCount(2);
  await shot(page, "range");
});

test("tools can be searched and pinned without changing library screens", async ({ page }) => {
  await start(page);
  await page.getByRole("button", { name: "Altri strumenti" }).click();
  await shot(page, "tools");
  await page.getByRole("searchbox", { name: "Cerca strumento" }).fill("wrapped");
  await page.getByRole("menuitem", { name: "Progressi", exact: true }).click();
  await expect(page.getByRole("button", { name: "Wrapped", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Chiudi", exact: true }).click();
  await page.getByRole("button", { name: "Altri strumenti" }).click();
  await page.getByRole("button", { name: /Fissa nella barra · Salvataggi/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Salvataggi", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Salvataggi" })).toBeVisible();
});

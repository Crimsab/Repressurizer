import { expect, test, type Page } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

const HADES = 1145360;

async function openList(page: Page) {
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
  await page.evaluate(async (appid) => {
    const [{ useGameStore }, { useReviewStore }, { useAchievementsStore }, { useBackgroundFetchStore }] = await Promise.all([
      import("/src/stores/gameStore.ts"), import("/src/stores/reviewStore.ts"),
      import("/src/stores/achievementsStore.ts"), import("/src/stores/backgroundFetchStore.ts"),
    ]);
    useBackgroundFetchStore.getState().stopDetailsFetch();
    const now = Date.now();
    const store = useGameStore.getState();
    store.setBulkDetails(Object.values(store.games).map((game, index) => ({
      app_id: game.appid, name: game.name, cache_schema: 2, fetched_at: now,
      genres: ["Action", "Roguelike"], tags: [], categories: [], developers: ["Supergiant Games"], publishers: [], supported_languages: [],
      release_date: game.appid === appid ? "Sep 17, 2020" : `Jan ${index + 1}, 2010`, store_release_date: null, store_release_date_fetched_at: now,
      metacritic_score: 93, platforms: { windows: true, mac: false, linux: false },
      header_image: null, capsule_image: null, price_initial: 2450, price_final: 2450, price_currency: "EUR", price_country_code: "IT", is_free: false,
    })));
    useAchievementsStore.setState({ summaries: { [appid]: { total: 49, achieved: 12, achievements: [] } } });
    useReviewStore.setState({ reviews: { [appid]: { ...useReviewStore.getState().reviews[appid], rating: 9 } } });
    store.setViewMode("list");
  }, HADES);
  return { header: page.getByTestId("game-list-header"), row: page.locator(".game-row", { hasText: "Hades" }).first() };
}

const item = (page: Page, name: string) => page.getByRole("menuitemcheckbox", { name, exact: true });
const pageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
  await page.addInitScript(() => {
    const settings = JSON.parse(localStorage.getItem("repressurizer-settings") ?? "{}");
    localStorage.setItem("repressurizer-settings", JSON.stringify({ ...settings, libraryRefreshCacheMode: "none", currency: "EUR", storeCountryCode: "IT" }));
  });
  await page.goto("/");
});

test("right-clicking the headings adds and removes columns and remembers them", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  let { header, row } = await openList(page);
  await expect(header.getByRole("button", { name: "Release Date" })).toHaveCount(0);

  await header.getByRole("button", { name: "Hours Played" }).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Columns" });
  await expect(item(page, "Hours Played")).toBeChecked();
  await expect(item(page, "Release Date")).not.toBeChecked();
  await item(page, "Release Date").click();
  await item(page, "Developer").click();
  await item(page, "Review Count").click();
  await expect(menu).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath("menu.png") });
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await expect(row).toContainText("Sep 17, 2020");
  await expect(row).toContainText("Supergiant Games");
  await expect(header.getByRole("button", { name: "Review Count" })).toHaveCount(0);

  await header.getByRole("button", { name: "Release Date" }).click();
  await expect(header.getByRole("button", { name: "Release Date" })).toHaveAttribute("aria-pressed", "true");
  await header.getByRole("button", { name: "Release Date" }).click();
  await expect(page.locator(".game-row").first()).toContainText("Hades");

  await page.reload();
  ({ header, row } = await openList(page));
  await expect(header.getByRole("button", { name: "Release Date" })).toBeVisible();
  await expect(row).toContainText("Sep 17, 2020");

  await header.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitem", { name: "Reset defaults" }).click();
  await expect(header.getByRole("button", { name: "Release Date" })).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Review Count" })).toBeVisible();
});

test("every column fits its heading and scrolls sideways in the smallest window", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const { header, row } = await openList(page);
  await header.getByRole("button", { name: "Columns" }).click();
  for (const box of await page.getByRole("menuitemcheckbox", { checked: false }).all()) await box.evaluate((node) => (node as HTMLElement).dataset.pick = "1");
  for (const box of await page.locator("[data-pick]").all()) await box.click();
  await expect(page.getByRole("menuitemcheckbox", { checked: false })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Reset defaults" })).toBeInViewport();
  await page.keyboard.press("Escape");

  for (const text of ["93", "9/10", "24%", "Sep 17, 2020", "24.50", "Supergiant Games", "Action, Roguelike"]) await expect(row).toContainText(text);
  const offsets = await page.evaluate(() => {
    const headings = [...document.querySelector('[data-testid="game-list-header"]')!.children].slice(1, -1);
    const cells = [...document.querySelectorAll(".game-row")[0].querySelectorAll("[data-column]")];
    return headings.map((heading, index) => {
      const a = heading.getBoundingClientRect(), b = cells[index].getBoundingClientRect();
      return Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right));
    });
  });
  expect(offsets).toHaveLength(13);
  expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
  expect(await pageOverflow(page)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("narrow.png") });

  await page.locator("[data-library-scroll]").evaluate((node) => { node.scrollLeft = node.scrollWidth; });
  await expect(row.locator('[data-column="collections"]')).toBeInViewport({ ratio: 1 });
  await expect(header.getByRole("button", { name: "Columns" })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("narrow-scrolled.png") });
});

test("the column menu works from the keyboard and allows the name alone", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { header, row } = await openList(page);
  await header.getByRole("button", { name: "Columns" }).focus();
  await page.keyboard.press("Enter");
  await expect(item(page, "Steam Reviews")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(item(page, "Steam Reviews")).not.toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Review Count")).toBeFocused();
  for (const name of ["Review Count", "HLTB Length", "Hours Played", "Collections · Tags"]) await item(page, name).click();
  await page.keyboard.press("Escape");
  await expect(header.getByRole("button", { name: "Columns" })).toBeFocused();
  await expect(row.locator("[data-column]")).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Name" })).toBeVisible();
});

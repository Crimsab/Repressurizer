import { expect, test, type Page } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

const SCORES = [95, 80, 65, 50, 20];

async function openWithScores(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
  await page.evaluate(async (scores) => {
    const [{ useGameStore }, { useBackgroundFetchStore }] = await Promise.all([
      import("/src/stores/gameStore.ts"),
      import("/src/stores/backgroundFetchStore.ts"),
    ]);
    useBackgroundFetchStore.getState().stopDetailsFetch();
    const now = Date.now();
    useGameStore.getState().setBulkDetails(Object.values(useGameStore.getState().games).map((game, index) => ({
      app_id: game.appid, name: game.name, cache_schema: 2, fetched_at: now,
      genres: [], tags: [], categories: [], developers: [], publishers: [], supported_languages: [],
      release_date: "Sep 17, 2020", store_release_date: "Sep 17, 2020", store_release_date_fetched_at: now,
      metacritic_score: scores[index] ?? null,
      platforms: { windows: true, mac: false, linux: false },
      header_image: null, capsule_image: null, price_initial: null, price_final: null, price_currency: null, is_free: false,
    })));
  }, SCORES);
  await page.getByRole("button", { name: /Auto-Categorize/ }).click();
  return page.getByRole("dialog", { name: "Auto-Categorize" });
}

test("Metacritic categories use a remembered prefix, also in Run all", async ({ page }, testInfo) => {
  await installTauriMock(page);
  await page.addInitScript(() => {
    const settings = JSON.parse(window.localStorage.getItem("repressurizer-settings") ?? "{}");
    settings.libraryRefreshCacheMode = "none";
    window.localStorage.setItem("repressurizer-settings", JSON.stringify(settings));
  });

  let dialog = await openWithScores(page);
  await dialog.getByRole("button", { name: /^By Metacritic/ }).click();
  const prefix = dialog.getByPlaceholder(/Hours: /);
  await expect(prefix).toHaveValue("");
  await expect(dialog.getByText("Must-Play", { exact: true })).toBeVisible();
  await prefix.fill("(Meta) ");
  await expect(dialog.getByText("(Meta) Must-Play", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("metacritic-prefix.png") });

  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  for (const name of ["Must-Play", "Great", "Good", "Mixed", "Poor"]) {
    await expect(dialog.getByRole("button", { name: new RegExp(`^\\(Meta\\) ${name} `) })).toBeVisible();
  }
  await dialog.getByRole("button", { name: "Choose", exact: true }).click();

  await page.reload();
  dialog = await openWithScores(page);
  await dialog.getByTestId("autocat-builtin-check-score").check();
  await dialog.getByRole("button", { name: "Run all 1", exact: true }).click();
  await expect(dialog.getByRole("button", { name: /^\(Meta\) Good / })).toBeVisible();
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog.getByText("Done!", { exact: true })).toBeVisible();

  const names = await page.evaluate(async () => {
    const { useCategoryStore } = await import("/src/stores/categoryStore.ts");
    return useCategoryStore.getState().collections.map((item) => item.name);
  });
  expect(names).toContain("(Meta) Must-Play");
  expect(names).toContain("(Meta) Poor");
  expect(names).not.toContain("Poor");
});

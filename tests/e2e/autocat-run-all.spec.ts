import { expect, test, type Page } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

async function seedFreshMetadata(page: Page) {
  await page.evaluate(async () => {
    const [{ useGameStore }, { useSteamRatingsStore }, { useBackgroundFetchStore }] =
      await Promise.all([
        import("/src/stores/gameStore.ts"),
        import("/src/stores/steamRatingsStore.ts"),
        import("/src/stores/backgroundFetchStore.ts"),
      ]);

    const now = Date.now();
    useBackgroundFetchStore.getState().stopDetailsFetch();
    useBackgroundFetchStore.getState().stopRatingsFetch();
    const games = Object.values(useGameStore.getState().games);

    useGameStore.getState().setBulkDetails(
      games.map((game, index) => ({
        app_id: game.appid,
        name: game.name,
        cache_schema: 2,
        fetched_at: now,
        genres: [index % 2 === 0 ? "Action" : "RPG"],
        tags: ["Indie"],
        categories: ["Single-player"],
        release_date: index % 2 === 0 ? "Sep 17, 2020" : "Oct 15, 2019",
        store_release_date: index % 2 === 0 ? "Sep 17, 2020" : "Oct 15, 2019",
        store_release_date_fetched_at: now,
        metacritic_score: index % 2 === 0 ? 93 : 82,
        developers: ["Demo Studio"],
        publishers: ["Demo Publisher"],
        supported_languages: ["English"],
        platforms: { windows: true, mac: index % 2 === 0, linux: true },
        header_image: null,
        capsule_image: null,
        price_initial: null,
        price_final: null,
        price_currency: null,
        is_free: false,
      })),
    );

    useSteamRatingsStore.getState().setBulkRatings(
      games.map((game) => ({
        app_id: game.appid,
        review_score: 9,
        review_score_desc: "Overwhelmingly Positive",
        total_positive: 960,
        total_negative: 40,
        total_reviews: 1000,
        positive_percentage: 96,
        fetched_at: now,
      })),
    );
  });
}

test("Run all panel is visible with zero saved presets and runs all 13 built-in rules", async ({ page }) => {
  await installTauriMock(page);
  await page.addInitScript(() => {
    const settings = JSON.parse(window.localStorage.getItem("repressurizer-settings") ?? "{}");
    settings.libraryRefreshCacheMode = "none";
    window.localStorage.setItem("repressurizer-settings", JSON.stringify(settings));
  });

  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
  await seedFreshMetadata(page);

  await page.getByRole("button", { name: /Auto-Categorize/ }).click();
  const dialog = page.getByRole("dialog", { name: "Auto-Categorize" });
  const batchPanel = dialog.getByTestId("autocat-batch-panel");

  await expect(batchPanel).toBeVisible();
  await expect(dialog.getByText(/No saved rules yet/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Run all", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Run cached", exact: true })).toBeDisabled();

  await dialog.getByTestId("autocat-select-all-empty").click();
  const runAllButton = dialog.getByRole("button", { name: "Run all 13", exact: true });
  await expect(runAllButton).toBeEnabled();
  await expect(dialog.getByText("13 built-in selected")).toBeVisible();

  await runAllButton.click();
  await expect(dialog.getByText("Preview sort")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /\(Name\) H/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /\(Platform\) Windows/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /\(Steam\) D:/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Action / })).toBeVisible();

  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await expect(dialog.getByTestId("autocat-batch-panel")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Run all 13", exact: true })).toBeVisible();
});

test("combines saved and built-in rules, persists toggles, and captures chooser screenshots", async ({ page }, testInfo) => {
  await installTauriMock(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.addInitScript(() => {
    const settings = JSON.parse(window.localStorage.getItem("repressurizer-settings") ?? "{}");
    settings.libraryRefreshCacheMode = "none";
    window.localStorage.setItem("repressurizer-settings", JSON.stringify(settings));
    if (!window.localStorage.getItem("repressurizer-autocategorize")) {
      window.localStorage.setItem(
        "repressurizer-autocategorize",
        JSON.stringify({
          lastType: "custom",
          lastStep: "choose",
          presets: [
            {
              id: "saved-custom-h",
              name: "Starts with H",
              type: "custom",
              target: "collections",
              config: {
                schema: "repressurizer.customAutoCat",
                version: 1,
                output: { categoryName: "Starts With H" },
                logic: {
                  op: "all",
                  conditions: [
                    { id: "c1", kind: "title", op: "startsWith", value: "H" },
                  ],
                },
              },
              createdAt: 1,
              updatedAt: 1,
            },
          ],
          selectedBuiltIns: ["name", "hours"],
        }),
      );
    }
  });

  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();

  await page.getByRole("button", { name: /Auto-Categorize/ }).click();
  const dialog = page.getByRole("dialog", { name: "Auto-Categorize" });

  await expect(dialog.getByText("1 saved · 2 built-in")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Run all 3", exact: true })).toBeVisible();

  await page.screenshot({ path: testInfo.outputPath("autocat-run-all-desktop.png") });

  const savedCheckbox = dialog.getByTestId("autocat-preset-check-saved-custom-h");
  const platformCheckbox = dialog.getByTestId("autocat-builtin-check-platform");
  await savedCheckbox.uncheck();
  await expect(dialog.getByRole("button", { name: "Run all 2", exact: true })).toBeVisible();
  await expect(dialog.getByText("2 built-in selected")).toBeVisible();

  await platformCheckbox.check();
  await expect(dialog.getByRole("button", { name: "Run all 3", exact: true })).toBeVisible();
  await expect(dialog.getByText("3 built-in selected")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
  await page.getByRole("button", { name: /Auto-Categorize/ }).click();
  const reopened = page.getByRole("dialog", { name: "Auto-Categorize" });
  await expect(reopened.getByTestId("autocat-builtin-check-name")).toBeChecked();
  await expect(reopened.getByTestId("autocat-builtin-check-hours")).toBeChecked();
  await expect(reopened.getByTestId("autocat-builtin-check-platform")).toBeChecked();
  await expect(reopened.getByTestId("autocat-preset-check-saved-custom-h")).not.toBeChecked();
  await expect(reopened.getByRole("button", { name: "Run all 3", exact: true })).toBeVisible();

  await reopened.getByTestId("autocat-preset-check-saved-custom-h").check();
  await reopened.getByTestId("autocat-builtin-check-platform").uncheck();
  await expect(reopened.getByRole("button", { name: "Run all 3", exact: true })).toBeVisible();

  await reopened.getByRole("button", { name: "Run all 3", exact: true }).click();
  await expect(reopened.getByText("Preview sort")).toBeVisible();
  await expect(reopened.getByRole("button", { name: /Starts With H/ })).toBeVisible();
  await expect(reopened.getByRole("button", { name: /\(Name\) H/ })).toBeVisible();

  await reopened.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(reopened.getByText("Done!", { exact: true })).toBeVisible();

  const names = await page.evaluate(async () => {
    const { useCategoryStore } = await import("/src/stores/categoryStore.ts");
    return useCategoryStore.getState().collections.map((item) => item.name);
  });
  expect(names).toContain("Starts With H");
  expect(names).toContain("(Name) H");
  expect(names).toContain("Unplayed");
});

test("Run all chooser wraps cleanly on narrow mobile viewports", async ({ page }, testInfo) => {
  await installTauriMock(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const settings = JSON.parse(window.localStorage.getItem("repressurizer-settings") ?? "{}");
    settings.libraryRefreshCacheMode = "none";
    window.localStorage.setItem("repressurizer-settings", JSON.stringify(settings));
    if (!window.localStorage.getItem("repressurizer-autocategorize")) {
      window.localStorage.setItem(
        "repressurizer-autocategorize",
        JSON.stringify({
          lastType: "custom",
          lastStep: "choose",
          presets: [
            {
              id: "saved-custom-h",
              name: "Starts with H",
              type: "custom",
              target: "collections",
              config: {
                schema: "repressurizer.customAutoCat",
                version: 1,
                output: { categoryName: "Starts With H" },
                logic: {
                  op: "all",
                  conditions: [
                    { id: "c1", kind: "title", op: "startsWith", value: "H" },
                  ],
                },
              },
              createdAt: 1,
              updatedAt: 1,
            },
          ],
          selectedBuiltIns: ["name", "hours"],
        }),
      );
    }
  });

  await page.goto("/");
  const autoCategorize = page.getByRole("button", { name: /Auto-Categorize/ });
  if (await autoCategorize.isVisible()) {
    await autoCategorize.click();
  } else {
    await page.getByRole("button", { name: "More tools" }).click();
    await page.getByRole("menuitem", { name: /Auto-Categorize/ }).click();
  }
  const dialog = page.getByRole("dialog", { name: "Auto-Categorize" });
  const batchPanel = dialog.getByTestId("autocat-batch-panel");
  await expect(batchPanel).toBeVisible();

  const runAllBox = await dialog.getByRole("button", { name: "Run all 3", exact: true }).boundingBox();
  const panelBox = await batchPanel.boundingBox();
  expect(runAllBox).not.toBeNull();
  expect(panelBox).not.toBeNull();
  expect(runAllBox!.x + runAllBox!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width + 1);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("autocat-run-all-mobile.png") });
});

test("reopens on the chooser unless a computed preview is waiting", async ({ page }, testInfo) => {
  await installTauriMock(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();

  const openDialog = async () => {
    await page.getByRole("button", { name: /Auto-Categorize/ }).click();
    return page.getByRole("dialog", { name: "Auto-Categorize" });
  };
  const closeDialog = async () => {
    await page.getByRole("dialog", { name: "Auto-Categorize" }).getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Auto-Categorize" })).toBeHidden();
  };

  let dialog = await openDialog();
  await dialog.getByRole("button", { name: /^Custom rule/ }).click();
  await expect(dialog.getByPlaceholder("Short RPG not in Backlog")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("autocat-configure-steps.png") });
  await closeDialog();

  dialog = await openDialog();
  await expect(dialog.getByTestId("autocat-batch-panel")).toBeVisible();

  await dialog.getByRole("button", { name: /^By Name/ }).click();
  await dialog.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(dialog.getByTestId("autocat-batch-panel")).toBeVisible();

  await dialog.getByTestId("autocat-builtin-check-name").check();
  await dialog.getByRole("button", { name: "Run all 1", exact: true }).click();
  await expect(dialog.getByText("Preview sort")).toBeVisible();
  await closeDialog();

  dialog = await openDialog();
  await expect(dialog.getByText("Preview sort")).toBeVisible();
  await dialog.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(dialog.getByTestId("autocat-batch-panel")).toBeVisible();
});

test("brings back a custom rule that was run but not saved", async ({ page }) => {
  await installTauriMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: /Auto-Categorize/ }).click();
  let dialog = page.getByRole("dialog", { name: "Auto-Categorize" });
  await dialog.getByRole("button", { name: /^Custom rule/ }).click();
  await dialog.getByPlaceholder("Short RPG not in Backlog").fill("Weekend picks");
  await dialog.getByRole("button", { name: "Title starts" }).click();
  await dialog.locator('input[value="A"]').fill("H");
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await expect(dialog.getByText("Preview sort")).toBeVisible();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  const category = dialog.getByPlaceholder("Short RPG not in Backlog");
  const ruleName = await category.inputValue();
  expect(ruleName).not.toBe("");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: /Auto-Categorize/ }).click();
  dialog = page.getByRole("dialog", { name: "Auto-Categorize" });
  await expect(dialog.getByTestId("autocat-batch-panel")).toBeVisible();
  await dialog.getByRole("button", { name: /^Custom rule/ }).click();
  await expect(category).toHaveValue(ruleName);
  await expect(dialog.locator('input[value="H"]')).toBeVisible();

  await dialog.getByRole("button", { name: "New rule" }).click();
  await expect(category).toHaveValue("");
});

test("a run left behind for Choose does not reopen its preview", async ({ page }) => {
  await installTauriMock(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
  await page.evaluate(() => {
    const scope = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (command: string, ...rest: unknown[]) => Promise<unknown> };
      releaseRun?: () => void;
      runSettled?: boolean;
    };
    const original = scope.__TAURI_INTERNALS__.invoke;
    scope.__TAURI_INTERNALS__.invoke = async (command, ...rest) => {
      if (command !== "run_name_categorizer") return original(command, ...rest);
      await new Promise<void>((resolve) => { scope.releaseRun = resolve; });
      const result = await original(command, ...rest);
      setTimeout(() => { scope.runSettled = true; }, 100);
      return result;
    };
  });

  await page.getByRole("button", { name: /Auto-Categorize/ }).click();
  const dialog = page.getByRole("dialog", { name: "Auto-Categorize" });
  await dialog.getByRole("button", { name: /^By Name/ }).click();
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(() => "releaseRun" in window);
  await dialog.getByRole("button", { name: "Choose", exact: true }).click();
  await page.evaluate(() => (window as unknown as { releaseRun: () => void }).releaseRun());
  await page.waitForFunction(() => (window as unknown as { runSettled?: boolean }).runSettled === true);

  await expect(dialog.getByTestId("autocat-batch-panel")).toBeVisible();
  await expect(dialog.getByText("Preview sort")).toBeHidden();
});

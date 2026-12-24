import { expect, test, type Locator, type Page } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

/** The smallest window the desktop app allows. */
const SMALL_WINDOW = { width: 900, height: 600 };

async function openAutoCategorize(page: Page) {
  const button = page.getByRole("button", { name: /Auto-Categorize/ });
  if (await button.isVisible()) {
    await button.click();
  } else {
    await page.getByRole("button", { name: "More tools" }).click();
    await page.getByRole("menuitem", { name: /Auto-Categorize/ }).click();
  }
  return page.getByRole("dialog", { name: "Auto-Categorize" });
}

async function expectFullyVisible(...buttons: Locator[]) {
  for (const button of buttons) {
    await expect(button).toBeInViewport({ ratio: 1 });
    // The resize handle sits in the same corner and must not cover any part of the button.
    const covered = await button.evaluate((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return [[left + 6, top + 6], [right - 6, bottom - 6], [right - 6, top + 6]]
        .some(([x, y]) => !element.contains(document.elementFromPoint(x, y)));
    });
    expect(covered).toBe(false);
  }
}

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
});

for (const viewport of [SMALL_WINDOW, { width: 390, height: 844 }]) {
  test(`AutoCat keeps its actions visible without scrolling at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    const dialog = await openAutoCategorize(page);
    const back = dialog.getByRole("button", { name: "Back", exact: true });
    const run = dialog.getByRole("button", { name: "Run", exact: true });

    await dialog.getByRole("button", { name: /^Custom rule/ }).click();
    await expect(dialog.getByTestId("rule-inspector")).toBeAttached();
    await expectFullyVisible(back, run);
    await page.screenshot({ path: testInfo.outputPath("configure.png") });

    // A blocked run explains itself next to the button, wherever the form is scrolled.
    await dialog.getByRole("button", { name: "Title starts" }).click();
    await dialog.locator('input[value="A"]').fill("");
    await dialog.getByTestId("rule-inspector").scrollIntoViewIfNeeded();
    await run.click();
    await expect(dialog.getByText(/Fix or disable 1 incomplete/)).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("configure-error.png") });

    await back.click();
    await dialog.getByRole("button", { name: /^By Name/ }).click();
    await run.click();
    await expect(dialog.getByText("Preview sort")).toBeAttached();
    await expectFullyVisible(back, dialog.getByRole("button", { name: "Export diff" }), dialog.getByRole("button", { name: "Apply", exact: true }));
    await page.screenshot({ path: testInfo.outputPath("preview.png") });
  });
}

test("Export keeps its action visible without scrolling", async ({ page }, testInfo) => {
  await page.setViewportSize(SMALL_WINDOW);
  const exportButton = page.getByRole("button", { name: "Export", exact: true });
  if (await exportButton.isVisible()) {
    await exportButton.click();
  } else {
    await page.getByRole("button", { name: "More tools" }).click();
    await page.getByRole("menuitem", { name: "Export" }).click();
  }
  const dialog = page.getByRole("dialog", { name: "Export" });
  await expectFullyVisible(dialog.getByRole("button", { name: "Export", exact: true }));
  await page.screenshot({ path: testInfo.outputPath("export.png") });
});

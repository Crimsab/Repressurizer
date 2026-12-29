import { expect, test, type Page } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

const collection = (id: string, name: string, added: number[], is_dynamic = false) =>
  ({ id, key: id, name, added, removed: [], timestamp: 1, is_deleted: false, is_dynamic });

const COLLECTIONS = [
  collection("rpg", "(Tag) RPG", [632470, 39140, 1462040, 2499860]),
  collection("story", "(Tag) Story Rich", [632470, 1145360]),
  collection("favorites", "Favorites", [1145360, 753640]),
  collection("dynamic", "Steam Deck", [], true),
];

const readTags = (page: Page) => page.evaluate(() =>
  JSON.parse(localStorage.getItem("repressurizer-app-data:tags.json") ?? "{}") as Record<string, string[]>);

const row = (page: Page, name: string) => page.locator("aside [data-library-row]").filter({ hasText: name });

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
  await page.addInitScript((collections) => {
    localStorage.setItem("repressurizer-mock-steam-collections", JSON.stringify(collections));
  }, COLLECTIONS);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
});

test("adds selected categories as tags, keeps them after a restart and leaves categories alone", async ({ page }, testInfo) => {
  await row(page, "(Tag) RPG").click();
  await row(page, "(Tag) Story Rich").click({ modifiers: ["ControlOrMeta"] });
  await page.screenshot({ path: testInfo.outputPath("sidebar.png") });
  await row(page, "(Tag) RPG").click({ button: "right" });
  await page.screenshot({ path: testInfo.outputPath("menu.png") });
  await page.getByRole("button", { name: "Add as tags…" }).last().click();

  const dialog = page.getByRole("dialog", { name: "Add categories as tags" });
  await expect(dialog.getByRole("checkbox", { name: /\(Tag\) RPG/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /Story Rich/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /Favorites/ })).not.toBeChecked();
  await expect(dialog.getByText("Steam Deck")).toHaveCount(0);
  await expect(dialog.getByText("#story rich")).toBeVisible();
  await expect(dialog.getByRole("status")).toHaveText("New tags: 2 · Games: 5");
  await page.screenshot({ path: testInfo.outputPath("dialog.png") });

  // Sidebar shortcuts stay off while the dialog is open.
  await dialog.getByRole("button", { name: "Cancel" }).focus();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.getByRole("button", { name: "Add as tags…" }).click();

  await dialog.getByRole("button", { name: "Add tags", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Tags added: 2 · Games: 5")).toBeVisible();
  expect(await readTags(page)).toEqual({
    632470: ["rpg", "story rich"], 39140: ["rpg"], 1462040: ["rpg"], 2499860: ["rpg"], 1145360: ["story rich"],
  });
  const names = await page.evaluate(async () => {
    const { useCategoryStore } = await import("/src/stores/categoryStore.ts");
    return useCategoryStore.getState().collections.map((item) => [item.name, item.added.length]);
  });
  expect(names).toEqual(expect.arrayContaining([["(Tag) RPG", 4], ["(Tag) Story Rich", 2]]));

  await page.reload();
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
  await page.getByRole("button", { name: "Tags:" }).click();
  await page.getByRole("button", { name: "story rich", exact: true }).click();
  await expect(page.locator(".game-card")).toHaveCount(2);

  // A second run has nothing left to add.
  await row(page, "(Tag) RPG").click({ button: "right" });
  await page.getByRole("button", { name: "Add as tags…" }).click();
  await expect(dialog.getByRole("status")).toHaveText("No new tags to add.");
  await expect(dialog.getByRole("button", { name: "Add tags", exact: true })).toBeDisabled();
});

test("selects every category at once, keeps prefixes on request and undoes the change", async ({ page }) => {
  await row(page, "(Tag) RPG").click({ button: "right" });
  await page.getByRole("button", { name: "Add as tags…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add categories as tags" });

  await dialog.getByRole("searchbox", { name: "Find a category" }).fill("nothing like this");
  await expect(dialog.getByText("No matching categories.")).toBeVisible();
  await dialog.getByRole("searchbox", { name: "Find a category" }).fill("");
  await dialog.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("New tags: 3 · Games: 6");
  await dialog.getByRole("checkbox", { name: /Leave out prefixes/ }).uncheck();
  await expect(dialog.getByText("#(tag) rpg")).toBeVisible();

  await dialog.getByRole("button", { name: "Add tags", exact: true }).click();
  expect((await readTags(page))[1145360].sort()).toEqual(["(tag) story rich", "favorites"]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => readTags(page)).toEqual({});
});

test("a long category list keeps the actions in view in the smallest window", async ({ page }, testInfo) => {
  await page.evaluate(async () => {
    const [{ useCategoryStore }, { applyTheme }] = await Promise.all([
      import("/src/stores/categoryStore.ts"), import("/src/stores/settingsStore.ts"),
    ]);
    applyTheme("light");
    const extra = Array.from({ length: 300 }, (_, index) => ({
      id: `extra-${index}`, key: `extra-${index}`, name: `(Tag) Very long community category name number ${index}`,
      added: [632470], removed: [], timestamp: 1, is_deleted: false, is_dynamic: false,
    }));
    useCategoryStore.getState().setCollections([...useCategoryStore.getState().collections, ...extra]);
  });
  await row(page, "(Tag) RPG").click({ button: "right" });
  await page.getByRole("button", { name: "Add as tags…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add categories as tags" });
  await dialog.getByRole("button", { name: "Select all", exact: true }).click();
  await page.setViewportSize({ width: 900, height: 600 });
  await expect(dialog.getByRole("button", { name: "Add tags", exact: true })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("status")).toHaveText("New tags: 303 · Games: 6");
  await page.screenshot({ path: testInfo.outputPath("small.png") });
});

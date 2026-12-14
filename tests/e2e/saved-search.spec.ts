import { expect, test } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

test("Save search keeps Final Fantasy limited to unplayed games after reopening", async ({ page }) => {
  await installTauriMock(page);
  await page.goto("/");
  const search = page.locator("[data-search-input]");
  const unplayed = page.getByRole("button", { name: /^(Unplayed only|Solo non giocati)$/ });
  await expect(page.getByRole("button", { name: /All 11|Tutti 11/ })).toBeVisible();
  await search.fill("Final Fantasy");
  await search.blur();
  await unplayed.click();
  const save = page.getByRole("button", { name: /^(Save search|Salva ricerca)$/ });
  await save.click();
  const dialog = page.locator("[data-library-tool=lists]");
  const original = dialog.getByRole("combobox", { name: "FINAL FANTASY VII", exact: true });
  const remake = dialog.getByRole("combobox", { name: "FINAL FANTASY VII REMAKE INTERGRADE", exact: true });
  await expect(original).toBeVisible();
  await expect(remake).toHaveCount(0);
  await dialog.getByLabel(/Collection name|Nome raccolta/).fill("FF backlog");
  await dialog.getByRole("button", { name: /Save smart collection|Salva dinamica/ }).click();
  await expect(dialog.getByRole("checkbox", { name: /FF backlog.*1/ })).toBeChecked();
  await dialog.getByRole("button", { name: /^(Close|Chiudi)$/ }).click();

  await unplayed.click();
  await search.fill("");
  await page.getByRole("button", { name: /^(More tools|Altri strumenti)$/ }).click();
  await page.getByRole("menuitem", { name: /Folders and collections|Cartelle e raccolte/ }).click();
  await dialog.getByRole("button", { name: /^(Rules|Regole)$/ }).click();
  await expect(original).toBeVisible();
  await expect(remake).toHaveCount(0);
  await dialog.getByRole("button", { name: /Remove Unplayed only|Rimuovi Solo non giocati/ }).click();
  await expect(remake).toBeVisible();
});

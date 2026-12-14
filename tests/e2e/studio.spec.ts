import { test, expect, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { installTauriMock } from "./tauriMock";

const shot = async (page: Page, name: string) => {
  if (!process.env.STUDIO_SCREENSHOTS) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images]
        .filter((el) => el.getBoundingClientRect().top < innerHeight)
        .map((el) => el.decode().catch(() => {})),
    );
  });
  await page.screenshot({ path: process.env.STUDIO_SCREENSHOTS + "/" + name + ".png", animations: "disabled" });
};
const click = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
async function demo(page: Page) {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.route("https://**", (route) => route.abort());
  await page.goto(process.env.STUDIO_HTML ? pathToFileURL(process.env.STUDIO_HTML).href : "/demo.html");
  await expect(page.locator(".rp-game-title")).toHaveText("Hades");
}
test("Studio shares the desktop search and returns to the library", async ({ page }) => {
  await installTauriMock(page);
  await page.goto("/");
  await click(page, "Shelves & tools");
  await page.locator("[data-search-input]").fill("hades");
  await expect(page.locator(".rp-tile").first()).toContainText(/hades/i);
  await click(page, "Back to library");
  await expect(page.locator("[data-search-input]")).toHaveValue("hades");
});
test("Studio collection from a natural search, folder and undo", async ({ page }) => {
  await demo(page);
  await shot(page, "scaffali");
  await page.getByRole("searchbox").fill("Giochi installati da finire in meno di 9 ore");
  await expect(page.locator(".rp-grid .rp-tile")).toHaveCount(3);
  await shot(page, "ricerca");
  await click(page, "Salva ricerca");
  await page.getByLabel("Nome raccolta").fill("Una sera");
  await click(page, "Salva dinamica");
  await page.getByLabel("Percorso cartella").fill("Backlog / Brevi");
  await click(page, "Crea cartella");
  await page.getByLabel("Cartella", { exact: true }).selectOption("");
  await page.getByLabel("Sposta Una sera", { exact: true }).selectOption("Backlog / Brevi");
  await shot(page, "collezioni");
  await click(page, "Annulla modifica");
  await expect(page.getByLabel("Sposta Una sera", { exact: true })).toHaveValue("");
  await click(page, "Scaffali");
  await click(page, "Chiudi risultati");
  await expect(page.locator(".rp-shelf").first()).toContainText("Una sera");
});
test("Steam Deck responds to directional keys and simulated gamepad", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await demo(page);
  await click(page, "Modalità controller");
  const current = page.locator("dialog [data-active=true]");
  await expect(current).toContainText("Hades");
  await page.keyboard.press("ArrowRight");
  await expect(current).toContainText("Hollow Knight");
  await shot(page, "deck");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => [{ buttons: [{ pressed: true }], axes: [] }],
    });
  });
  await expect(page.locator("dialog article")).toContainText("Hollow Knight");
  await page.evaluate(() => {
    Reflect.deleteProperty(navigator, "getGamepads");
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("PageDown");
  await expect(page.locator("dialog button[aria-pressed=true]")).toHaveText("Installati");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveCount(0);
});
test("Studio pages fit desktop and compact windows", async ({ page }) => {
  await demo(page);
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
    for (const name of ["Scaffali", "Organizza", "Catalogo", "Progressi", "Importa", "Salvataggi", "Collezioni"]) {
      await click(page, name);
      await expect(page.locator("main h1")).toHaveText(name);
      if (name !== "Scaffali") await expect(page.locator(".rp-content > .rp-stack")).toBeVisible();
      if (width === 1366 || name === "Scaffali") await shot(page, name + "-" + width);
      const overflow = await page.locator(".rp-main").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect.soft(overflow, name + " at " + width).toBeLessThanOrEqual(1);
    }
  }
});
test("Studio imports, restores and verifies saves without a native bridge", async ({ page }) => {
  await demo(page);
  await click(page, "Importa");
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "games.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Name,Platform\nLocal Test,GOG\nPortal,Steam"),
    });
  await expect(page.getByText("Anteprima importazione")).toBeVisible();
  await page.getByRole("button", { name: /Importa in locale/ }).click();
  await click(page, "Scaffali");
  await expect(page.locator(".rp-shelf").last()).toContainText("Local Test");
  await click(page, "Importa");
  await click(page, "Annulla importazione");
  await click(page, "Salvataggi");
  const chooser = page.waitForEvent("filechooser");
  await click(page, "Scegli salvataggi");
  await (
    await chooser
  ).setFiles({ name: "game.sav", mimeType: "application/octet-stream", buffer: Buffer.from("demo save") });
  await expect(page.getByText("SHA-256 verificato")).toBeVisible();
  const pending = page.waitForEvent("download");
  await click(page, "Scarica copia");
  const file = await pending;
  await page.locator('input[accept=".rpsave"]').setInputFiles(await file.path());
  await expect(page.getByRole("button", { name: "Scarica copia" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Scarica game.sav" })).toBeVisible();
});
test("Progress export and library checks", async ({ page }) => {
  await demo(page);
  await click(page, "Progressi");
  await click(page, "Wrapped");
  await shot(page, "wrapped");
  const exportFile = page.waitForEvent("download");
  await click(page, "Salva immagine (PNG)");
  expect((await exportFile).suggestedFilename()).toMatch(/png$/);
  await click(page, "Sfide backlog");
  await click(page, "Nuova sfida");
  await page.getByLabel(/Nome della sfida/).fill("Tre nuovi giochi");
  await click(page, "Salva sfida");
  await expect(page.getByText("Tre nuovi giochi", { exact: true })).toBeVisible();
  await shot(page, "sfide");
  await click(page, "Calendario");
  await click(page, "Pianifica sessione");
  await page.locator("form select").selectOption("504230");
  await click(page, "Salva sessione");
  await expect(page.getByRole("button", { name: "Gioca a Celeste" })).toBeVisible();
  await shot(page, "calendario");
  await click(page, "Organizza");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: /^Anteprima/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await click(page, "Applica alla bozza");
  await expect(page.locator(".rp-dirty")).toBeVisible();
  await page.locator(".rp-dirty button").click();
  await expect(page.locator(".rp-dirty")).toHaveCount(0);
  await click(page, "Library Doctor");
  await shot(page, "doctor");
  await click(page, "Catalogo");
  for (const name of ["Edizioni", "DLC", "Immagini"]) {
    await click(page, name);
    await shot(page, name);
  }
});

test("queue, search conversion and artwork previews are reversible", async ({ page }) => {
  await demo(page);
  const search = page.getByRole("searchbox");
  await search.fill("Giochi mai giocati");
  await click(page, "Modifica operatori");
  await expect(search).toHaveValue("hours:0");
  await click(page, "Ripristina frase");
  await expect(search).toHaveValue("Giochi mai giocati");
  await search.fill("Celeste");
  await click(page, "Aggiungi alla coda · Celeste");
  await click(page, "Chiudi risultati");
  await expect(page.locator(".rp-shelf").first()).toContainText("Celeste");
  await page.reload();
  await expect(page.locator(".rp-shelf").first()).toContainText("In coda");
  await page.locator(".rp-shelf").first().getByRole("button", { name: "Rimuovi dalla coda · Celeste" }).click();
  await expect(page.locator(".rp-shelf").first()).toContainText("Continua a giocare");
  await click(page, "Catalogo");
  await click(page, "Immagini");
  await page.locator(".rp-catalog textarea").fill("620 | https://example.com/art.jpg");
  await click(page, "Anteprima");
  await click(page, "Applica modifiche (1)");
  await expect(page.getByText("Immagini personalizzate (1)")).toBeVisible();
  await click(page, "Annulla ultimo lotto");
  await click(page, "Applica modifiche (1)");
  await expect(page.getByText("Immagini personalizzate (0)")).toBeVisible();
});

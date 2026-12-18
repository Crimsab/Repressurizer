import { expect, test, type Locator, type Page } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

const cacheKey = "repressurizer-app-data:steam_family_token.json";
const oldCache = { accessToken: "mock-old", savedAt: 123, lastValidatedAt: 456 };
const freshToken = "mock.fresh.token";

async function installFamilyRecoveryMock(page: Page, onboarding: boolean) {
  await installTauriMock(page);
  await page.addInitScript(({ onboarding, cacheKey, oldCache, freshToken }) => {
    const settings = JSON.parse(localStorage.getItem("repressurizer-settings")!);
    settings.onboardingComplete = !onboarding;
    localStorage.setItem("repressurizer-settings", JSON.stringify(settings));
    localStorage.setItem(cacheKey, JSON.stringify(oldCache));
    const { __TAURI_INTERNALS__: runtime } = window as unknown as {
      __TAURI_INTERNALS__: {
        invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    };
    const invoke = runtime.invoke;
    runtime.invoke = async (cmd, args) => {
      if (cmd === "plugin:shell|open") {
        localStorage.setItem("family-opened-url", String(args?.path));
        return null;
      }
      if (cmd === "fetch_family_library" && args?.accessToken !== freshToken) {
        if (!args?.accessToken) throw "Steam Family group API returned status 403 Forbidden.";
        if (args.accessToken === "mock-outage") throw "Steam Family group API returned status 503.";
        throw "Steam Family group API returned status 401 Unauthorized. The Steam Store webapi_token may be expired or not tied to this Steam account.";
      }
      return invoke(cmd, args);
    };
  }, { onboarding, cacheKey, oldCache, freshToken });
}

async function paste(field: Locator, text: string) {
  await field.evaluate((input, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", value);
    input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  }, text);
}

for (const onboarding of [false, true]) {
  test(`recovers a rejected Steam Family token during ${onboarding ? "onboarding" : "settings"}`, async ({ page }) => {
    await installFamilyRecoveryMock(page, onboarding);
    await page.goto("/");
    if (onboarding) {
      for (let step = 0; step < 3; step++) {
        await page.getByRole("button", { name: "Next", exact: true }).click();
      }
    } else {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: "Steam", exact: true }).click();
    }

    const field = page.getByLabel("Steam Store access token");
    const probe = page.getByRole("button", { name: onboarding ? "Retry probe" : "Probe", exact: true });
    await expect(field).toHaveValue(oldCache.accessToken);
    if (!onboarding) await probe.click();
    await expect(page.getByText("Steam rejected the Store token (401). Check your account and import the library file.", { exact: true })).toBeVisible();
    await expect(page.getByText(/Download the library, then import the file here/)).toBeVisible();
    await page.getByRole("button", { name: "Open Steam Families" }).click();
    expect(await page.evaluate(() => localStorage.getItem("family-opened-url"))).toBe("https://store.steampowered.com/account/familymanagement");

    await paste(field, '{"logged_in":true,"token":"mock-chat"}');
    await expect(page.getByText(/Paste a Steam Store token or JSON/)).toBeVisible();
    await expect(field).toHaveValue(oldCache.accessToken);
    await field.fill("");
    await probe.click();
    await expect(page.getByText(/Steam rejected the Web API key \(403\)/)).toBeVisible();
    await paste(field, "mock-outage");
    await probe.click();
    await expect(page.getByText(/returned status 503\.$/)).toBeVisible();
    const readCache = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), cacheKey);
    expect(await readCache()).toEqual(oldCache);

    await paste(field, freshToken);
    await expect(field).toHaveValue(freshToken);
    await probe.click();
    await expect(page.getByText(onboarding ? "Family library connected" : "Steam Family loaded with access_token.")).toBeVisible();
    expect(await readCache()).toMatchObject({ accessToken: freshToken, lastValidatedAt: expect.any(Number) });
  });
}

test("imports a Steam Family download for the active account without saving a credential", async ({ page }) => {
  await installFamilyRecoveryMock(page, false);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("button", { name: "Steam", exact: true }).click();
  await dialog.getByRole("button", { name: "Download library" }).click();
  expect(await page.evaluate(() => localStorage.getItem("family-opened-url"))).toBe(
    "https://store.steampowered.com/um/FamilyGroups/GetSharedLibraryApps/?input_protobuf_encoded=CQAAAAAAAAAAEAEYATgB",
  );

  async function importFile(buffer: Buffer) {
    const chooser = page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: "Import file", exact: true }).click();
    await (await chooser).setFiles({ name: "GetSharedLibraryApps", mimeType: "application/octet-stream", buffer });
  }

  // One shared app (42), owned by another member. The final fixed64 identifies the signed-in user.
  const owner = BigInt(await page.evaluate(() =>
    JSON.parse(localStorage.getItem("repressurizer-settings")!).steamId64,
  ));
  const bytes = Buffer.from([10, 11, 8, 42, 17, ...Array(8).fill(0), 17, ...Array(8).fill(0)]);
  bytes.writeBigUInt64LE(owner + 1n, 5);
  bytes.writeBigUInt64LE(owner + 1n, 14);
  await importFile(bytes);
  await expect(dialog.getByText(/Check that you’re signed in/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("repressurizer-app-data:steam_family.json"))).toBeNull();

  bytes.writeBigUInt64LE(owner, 14);
  await importFile(bytes);
  await expect(dialog.getByText("Steam Family library imported.")).toBeVisible();
  const family = await page.evaluate(() => JSON.parse(localStorage.getItem("repressurizer-app-data:steam_family.json")!));
  expect(family.apps).toMatchObject([{ appid: 42, is_family_shared: true }]);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), cacheKey)).toEqual(oldCache);
});

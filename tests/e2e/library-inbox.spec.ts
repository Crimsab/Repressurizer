import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

async function seedInbox(page: Page) {
  await page.evaluate(async () => {
    const { useLibraryInboxStore } = await import("/src/stores/libraryInboxStore.ts");
    const base = { occurredAt: Date.now() - 60_000, lastObservedAt: Date.now(), status: "unread" as const, snoozedUntil: null, confidence: "high" as const };
    useLibraryInboxStore.setState({
      hydrated: true,
      events: [
        { ...base, id: "new", kind: "games-added", category: "library", importance: "important", source: "Steam Web API", recommendedAction: "review", appIds: [1145360], count: 1 },
        { ...base, id: "diary", kind: "diary-started-not-started", category: "diary", importance: "important", source: "Steam playtime + Diary", recommendedAction: "fix-diary", appIds: [1145360], count: 1, context: "1145360" },
        { ...base, id: "provider", kind: "provider-error", category: "provider", importance: "error", source: "hltb", recommendedAction: "refresh-provider", appIds: [], count: 0, provider: "hltb", context: "rate-limited" },
      ],
      history: [],
      disabledCategories: [],
    });
  });
}

async function openInbox(page: Page) {
  const direct = page.getByRole("button", { name: "Library Changes Inbox" });
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole("button", { name: "More tools" }).click();
    await page.getByRole("menuitem", { name: "Library Changes Inbox" }).click();
  }
  return page.getByRole("dialog", { name: "Library Changes Inbox" });
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
});

test("Inbox filters, previews bulk actions, and records reversible Diary fixes", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/");
  await seedInbox(page);
  const dialog = await openInbox(page);

  await expect(dialog.getByTestId("inbox-event-games-added")).toBeVisible();
  await dialog.getByRole("button", { name: "Errors" }).click();
  await expect(dialog.getByTestId("inbox-event-provider-error")).toBeVisible();
  await dialog.getByRole("button", { name: "New" }).click();

  await dialog.getByTestId("inbox-event-games-added").getByRole("checkbox").check();
  await dialog.getByTestId("inbox-event-diary-started-not-started").getByRole("checkbox").check();
  await dialog.locator("footer").getByRole("button", { name: "Accept" }).click();
  await expect(dialog.getByRole("alertdialog", { name: "Preview bulk action" })).toContainText("2 Inbox items");
  await dialog.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();

  const state = await page.evaluate(async () => {
    const { useLibraryInboxStore } = await import("/src/stores/libraryInboxStore.ts");
    const { useStatusStore } = await import("/src/stores/statusStore.ts");
    const { useDiaryActionHistoryStore } = await import("/src/stores/diaryActionHistoryStore.ts");
    return {
      statuses: useLibraryInboxStore.getState().events.map((event) => [event.id, event.status]),
      gameStatus: useStatusStore.getState().statuses[1145360],
      diaryHistory: useDiaryActionHistoryStore.getState().entries.length,
    };
  });
  expect(state.statuses).toEqual(expect.arrayContaining([["new", "accepted"], ["diary", "accepted"]]));
  expect(state.gameStatus).toBe("playing");
  expect(state.diaryHistory).toBeGreaterThan(0);

  await capture(page, testInfo, "library-inbox-desktop");
});

test("Inbox preferences and filters remain usable on mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await seedInbox(page);
  const dialog = await openInbox(page);
  await dialog.getByRole("button", { name: "Notification categories" }).click();
  await expect(dialog.getByTestId("inbox-preferences")).toBeVisible();
  await dialog.getByText("Provider errors", { exact: true }).locator("..").getByRole("checkbox").uncheck();

  const disabled = await page.evaluate(async () => {
    const { useLibraryInboxStore } = await import("/src/stores/libraryInboxStore.ts");
    return useLibraryInboxStore.getState().disabledCategories;
  });
  expect(disabled).toContain("provider");
  const overflow = await page.evaluate(() => ({ clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  await capture(page, testInfo, "library-inbox-mobile");
});

test("issue 127: retry only failed achievement games and clear the warning without refreshing the library", async ({page},testInfo)=>{
  await page.goto("/");
  await expect(page.getByRole("button",{name:/All 11/})).toBeVisible();
  await page.evaluate(async()=>{
    const {useProviderHealthStore:health}=await import("/src/stores/providerHealthStore.ts");
    const {useLibraryInboxStore:inbox}=await import("/src/stores/libraryInboxStore.ts");
    const at=Date.now()-3_600_000;
    health.getState().recordBatch("steam-achievements",[
      {appId:753640,outcome:"success",observedAt:at},
      {appId:632470,outcome:"transient-error",observedAt:at+10},
      {appId:1145360,outcome:"transient-error",observedAt:at+20},
    ]);
    inbox.setState({events:[],history:[],hydrated:true});
    inbox.getState().observeProviderHealth(health.getState().providers);
    const api=(window as any).__TAURI_INTERNALS__;
    const invoke=api.invoke.bind(api);
    const calls:number[]=[];
    (window as any).retryCalls=calls;
    api.invoke=async(cmd:string,args:any,options:any)=>{
      if(cmd==="fetch_library")calls.push(-1);
      if(cmd==="fetch_achievements_summary")calls.push(args.appId);
      return invoke(cmd,args,options);
    };
  });
  const dialog=await openInbox(page);
  const event=dialog.getByTestId("inbox-event-provider-error");
  await expect(event).toContainText("Steam achievements update failed");
  await expect(event).toContainText("Hades");
  await expect(event).not.toContainText("transient-error");
  await expect(event).not.toContainText("steam-achievements");
  await expect(event).not.toContainText("Outer Wilds");
  await expect(event.getByRole("button",{name:"Accept"})).toHaveCount(0);
  await capture(page,testInfo,"achievement-inbox");
  await page.setViewportSize({width:320,height:760});
  expect(await event.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({width:390,height:844});
  await capture(page,testInfo,"achievement-inbox-mobile");
  await page.setViewportSize({width:1366,height:900});
  if(process.env.ISSUE_SHOTS)await event.screenshot({path:process.env.ISSUE_SHOTS+"/achievement-inbox.png", animations:"disabled"});
  await event.getByRole("button",{name:"Retry achievements"}).click();
  await expect(event).toHaveCount(0);
  await expect(page.getByText("Achievements updated.", {exact:true})).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(()=>(window as any).retryCalls.sort((a:number,b:number)=>a-b))).toEqual([632470,1145360]);
  await expect(page.getByRole("button",{name:/All 11/})).toBeVisible();
});

test("issue 127: recover on launch from a persisted v1.0.0 achievement warning",async({page})=>{
  await page.addInitScript(()=>{
    const provider="steam-achievements";
    const attempt=Date.now()-5000;
    localStorage.setItem("repressurizer-app-data:library-inbox.json",JSON.stringify({
      version:1,events:[{id:"old",kind:"provider-error",provider,category:"provider",status:"unread",source:provider,
        occurredAt:attempt,lastObservedAt:Date.now(),context:"transient-error",appIds:[],count:0,importance:"error",
        confidence:"high",recommendedAction:"refresh-provider"}],
    }));
    localStorage.setItem("repressurizer-app-data:provider-health.json",JSON.stringify({
      version:1,providers:{[provider]:{provider,lastOutcome:"success",lastSuccessAt:attempt,lastAttemptAt:attempt,
        consecutiveFailures:0,successCount:1,failureCount:1,missingCount:0}},games:{},
    }));
  });
  await page.goto("/");
  await expect(page.getByRole("button",{name:/All 11/})).toBeVisible();
  const dialog=await openInbox(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("inbox-event-provider-error")).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem("repressurizer-app-data:library-inbox.json")!).events.some((e:any)=>e.id==="old"))).toBe(false);
});

test("issue 127: Steam rate limits disable retries, and private or unknown data has an actionable fallback", async ({page})=>{
  await page.goto("/");
  await expect(page.getByRole("button",{name:/All 11/})).toBeVisible();
  await page.evaluate(async()=>{
    const {useProviderHealthStore:health}=await import("/src/stores/providerHealthStore.ts");
    const {useLibraryInboxStore:inbox}=await import("/src/stores/libraryInboxStore.ts");
    health.getState().record("steam-achievements","rate-limited",1145360);
    inbox.getState().observeProviderHealth(health.getState().providers);
  });
  const dialog=await openInbox(page);
  const event=dialog.getByTestId("inbox-event-provider-error").filter({hasText:"Steam achievements"});
  await expect(event.getByRole("button",{name:"Retry achievements"})).toBeDisabled();
  await expect(event).toContainText("Retry after");
  await page.evaluate(async()=>{
    const {useProviderHealthStore:health}=await import("/src/stores/providerHealthStore.ts");
    const {useLibraryInboxStore:inbox}=await import("/src/stores/libraryInboxStore.ts");
    health.getState().record("steam-achievements","private",1145360);
    inbox.getState().observeProviderHealth(health.getState().providers);
  });
  await expect(event).toContainText("profile privacy");
  await event.getByRole("button",{name:"Open Metadata Health"}).click();
  await expect(page.getByRole("dialog",{name:"Metadata Health Center"})).toBeVisible();
});

for (const rotateKey of [true, false]) {
  test(`issue 127: achievement detail recovery with ${rotateKey ? "a replaced" : "the current"} API key`, async ({page}) => {
    await page.goto("/");
    await expect(page.getByRole("button", {name:/All 11/})).toBeVisible();
    await page.evaluate(() => {
      const api = (window as any).__TAURI_INTERNALS__;
      const invoke = api.invoke.bind(api);
      api.invoke = async (command: string, args: unknown, options: unknown) => {
        if (command === "fetch_achievements") {
          await new Promise<void>(resolve => { (window as any).releaseDetail = resolve; });
          const response = await invoke(command, args, options);
          (window as any).detailResolved = true;
          return response;
        }
        return invoke(command, args, options);
      };
    });
    await page.locator(".game-card").filter({hasText:"Hades"}).dblclick();
    await page.getByTestId("game-detail-tabs").getByRole("button", {name:/Achievements/}).click();
    await page.waitForFunction(() => !!(window as any).releaseDetail);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("game-detail-tabs")).toHaveCount(0);
    await page.evaluate(async (rotate) => {
      const {useProviderHealthStore:health} = await import("/src/stores/providerHealthStore.ts");
      const {useLibraryInboxStore:inbox} = await import("/src/stores/libraryInboxStore.ts");
      const {useSettingsStore:settings} = await import("/src/stores/settingsStore.ts");
      if (rotate) settings.setState({apiKey:"new-test-key"});
      health.getState().record("steam-achievements","auth",1145360);
      inbox.getState().observeProviderHealth(health.getState().providers);
      (window as any).releaseDetail();
    },rotateKey);
    await page.waitForFunction(() => !!(window as any).detailResolved);
    const state = await page.evaluate(async () => {
      const {useProviderHealthStore:health} = await import("/src/stores/providerHealthStore.ts");
      const {useLibraryInboxStore:inbox} = await import("/src/stores/libraryInboxStore.ts");
      return {
        outcome: health.getState().providers["steam-achievements"]?.lastOutcome,
        warning: inbox.getState().events.some(row => row.provider === "steam-achievements"),
      };
    });
    expect(state).toEqual({outcome:rotateKey ? "auth" : "success",warning:rotateKey});
  });
}

async function seedMetadata(page: Page, ignoredOnly = false) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /All 11/ })).toBeVisible();
  await page.evaluate(async (ignoredOnly) => {
    const { useBackgroundFetchStore: background } = await import("/src/stores/backgroundFetchStore.ts");
    const { useGameStore: library } = await import("/src/stores/gameStore.ts");
    const { useSettingsStore: settings } = await import("/src/stores/settingsStore.ts");
    const { useFailedGamesStore: failed } = await import("/src/stores/failedGamesStore.ts");
    const { useLibraryInboxStore: inbox } = await import("/src/stores/libraryInboxStore.ts");
    const { DETAILS_CACHE_SCHEMA_VERSION } = await import("/src/lib/detailsCache.ts");
    background.getState().stopDetailsFetch();
    settings.setState({ steamDetailsDelayMs: 100, detailsCacheMaxAgeDays: 30, storeCountryCode: "IT", currency: "EUR" });
    const games = library.getState().games;
    const ids = Object.keys(games).map(Number);
    const old = Date.now() - 40 * 86_400_000;
    const details = Object.fromEntries(ids.filter(id => ignoredOnly || id !== 753640).map(id => [id, {
      app_id: id, name: games[id].name, cache_schema: DETAILS_CACHE_SCHEMA_VERSION,
      fetched_at: id === 39140 || (!ignoredOnly && [632470, 1145360].includes(id)) ? old : Date.now(),
      price_currency: "EUR", price_country_code: id === 632470 && !ignoredOnly ? "DE" : "IT",
      price_initial: 1000, price_final: 1000, genres: [], categories: [], developers: [], publishers: [],
      supported_languages: [], platforms: { windows: true, mac: false, linux: false },
    }]));
    library.setState({ details });
    failed.setState({ fails: { 39140: 3 } });
    inbox.setState({ events: [], history: [], disabledCategories: [], snapshot: null, hydrated: true });
    inbox.getState().observe({
      games, steamLibraryAppIds: ids, installedAppIds: [], familyAppIds: [], familyObservedAt: null,
      collections: [], details, ignoredDetailFails: failed.getState().fails, detailsMaxAgeDays: 30,
      hltbData: {}, hltbTimeMode: "main_story", statuses: {}, diaryEntries: {},
    });
    if (!ignoredOnly) {
      // A game outside the notification becomes stale before the click.
      library.setState({ details: { ...details, 12100: { ...details[12100], fetched_at: old } } });
    }
    const api = (window as any).__TAURI_INTERNALS__;
    const invoke = api.invoke.bind(api);
    const calls: number[] = [];
    (window as any).metadataCalls = calls;
    api.invoke = async (command: string, args: any, options: any) => {
      if (command === "fetch_library" || command === "fetch_game_price_overviews") calls.push(-1);
      if (command === "fetch_game_details") {
        calls.push(args.appId);
        if (args.appId === 1145360 && calls.filter(id => id === 1145360).length === 1) {
          throw new Error("Store API returned failure");
        }
      }
      return invoke(command, args, options);
    };
  }, ignoredOnly);
}

test("issue 130: refresh only the games on each card and retain failed details for retry", async ({ page }) => {
  await seedMetadata(page);
  const inbox = await openInbox(page);
  const stale = inbox.getByTestId("inbox-event-metadata-stale");
  const missing = inbox.getByTestId("inbox-event-metadata-missing");
  await expect(stale).toContainText("Disco Elysium");
  await expect(stale).not.toContainText("FINAL FANTASY");
  await stale.getByRole("button", { name: "Refresh Steam details (2)" }).click();
  await expect(stale).not.toContainText("Disco Elysium");
  await expect(stale).toContainText("Hades");
  await stale.getByRole("button", { name: "Refresh Steam details (1)" }).click();
  await expect(stale).toHaveCount(0);
  await expect(missing).toContainText("Outer Wilds");
  await missing.getByRole("button", { name: "Refresh Steam details (1)" }).click();
  await expect(missing).toHaveCount(0);
  await expect(inbox).toBeVisible();
  expect(await page.evaluate(() => (window as any).metadataCalls)).toEqual([632470, 1145360, 1145360, 753640]);
});

test("issue 131: ignored details are skipped consistently by AutoCat and collection refresh", async ({ page }) => {
  await seedMetadata(page, true);
  await page.getByRole("button", { name: /Auto-Categorize/ }).click();
  const auto = page.getByRole("dialog", { name: "Auto-Categorize" });
  await expect(auto).toContainText("Ignored entries (1)");
  await expect(auto).not.toContainText("Outdated details");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /RPG/ }).click({ button: "right" });
  await page.getByRole("button", { name: /Refresh cache/ }).click();
  const dialog = page.getByRole("dialog", { name: "Refresh cached metadata" });
  await dialog.getByLabel("Refresh even when details are still current").uncheck();
  await expect(dialog.getByRole("checkbox", { name: /Steam details 0/ })).toBeChecked();
  await expect(dialog).toContainText("Ignored entries (1)");
  await page.evaluate(async () => {
    const { useFailedGamesStore } = await import("/src/stores/failedGamesStore.ts");
    useFailedGamesStore.getState().resetFailure(39140);
  });
  await expect(dialog.getByRole("checkbox", { name: /Steam details 1/ })).toBeChecked();
  await expect(dialog).not.toContainText("Ignored entries (1)");
});

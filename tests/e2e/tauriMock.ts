import type { Page, Route } from "@playwright/test";
import { readFileSync } from "node:fs";

// Seed the "last seen version" marker with the currently bundled app version so
// the "What's new" changelog dialog never opens during the default e2e run.
// Tests that exercise the dialog override this value explicitly.
export const currentAppVersion = (
  JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  ) as { version: string }
).version;

export async function installTauriMock(page: Page) {
  const fulfillSteamHeader = async (route: Route) => {
    const appId =
      route
        .request()
        .url()
        .match(/\/apps\/(\d+)\//)?.[1] ?? "0";
    const hue = Number(appId) % 360;
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="920" height="430" viewBox="0 0 920 430">
        <defs>
          <linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stop-color="hsl(${hue}, 58%, 28%)"/>
            <stop offset="100%" stop-color="hsl(${(hue + 70) % 360}, 42%, 12%)"/>
          </linearGradient>
        </defs>
        <rect width="920" height="430" fill="url(#g)"/>
        <rect x="32" y="32" width="856" height="366" rx="28" fill="rgba(0,0,0,0.22)" stroke="rgba(255,255,255,0.16)"/>
        <text x="56" y="360" fill="rgba(255,255,255,0.72)" font-family="Arial, sans-serif" font-size="42" font-weight="700">APP ${appId}</text>
      </svg>
    `;
    await route.fulfill({ contentType: "image/svg+xml", body: svg });
  };

  if (process.env.REPRESSURIZER_REAL_STEAM_IMAGES !== "1") {
    await page.route(
      "https://cdn.akamai.steamstatic.com/steam/apps/*/header.jpg",
      fulfillSteamHeader,
    );
    await page.route(
      "https://cdn.akamai.steamstatic.com/steam/apps/*/capsule_231x87.jpg",
      fulfillSteamHeader,
    );
    await page.route(
      "https://steamcdn-a.akamaihd.net/steam/apps/*/header.jpg",
      fulfillSteamHeader,
    );
    await page.route(
      "https://steamcdn-a.akamaihd.net/steam/apps/*/capsule_231x87.jpg",
      fulfillSteamHeader,
    );
    await page.route(
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/**/header.jpg*",
      fulfillSteamHeader,
    );
    await page.route(
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/**/capsule_231x87.jpg*",
      fulfillSteamHeader,
    );
    await page.route(
      "https://shared.fastly.steamstatic.com/community_assets/images/apps/**",
      fulfillSteamHeader,
    );
  }

  await page.addInitScript((currentVersion) => {
    const settings = {
      steamPath: "C:\\\\Program Files (x86)\\\\Steam",
      steamId3: "123456",
      steamId64: "76561198000000000",
      steamPersonaName: "DemoUser",
      apiKey: "mock-key",
      setupComplete: true,
      showDynamicCategories: false,
      pinFavorites: true,
      accentColor: "",
      sidebarWidth: 232,
      theme: "dark",
      language: "en",
      showSmartLists: true,
      showEmptyLists: false,
      showNowPlaying: true,
      showDiary: true,
      diaryFinishedPrompts: false,
      showFilterBar: true,
      hltbConcurrency: 5,
      achievementsConcurrency: 5,
      steamToolsEnabled: false,
      steamToolsAchievementWritesEnabled: false,
      steamToolsCardFarmingEnabled: false,
      steamToolsMaxConcurrentIdleApps: 8,
      steamToolsMinPlaytimeMinutes: 180,
      currency: "EUR",
      onboardingComplete: true,
      categoryOrder: [],
      minimizeToTray: false,
      trayCloseChoiceMade: false,
      startOnLogin: false,
      startOnLoginMode: "tray",
      desktopNotifications: true,
      checkUpdatesOnStartup: true,
      updateChannel: "stable",
      includeSteamFamilyNonGames: false,
      automationPublishEnabled: true,
      automationPublishUrl:
        "http://example.local:3045/api/steam/repressurizer/import",
      automationPublishBearerToken: "",
      automationPublishIntervalHours: 24,
      automationPublishLastChecksum: "a32:1fdd332b",
      automationPublishLastPublishedAt: "2026-06-18T21:25:19.000Z",
      automationPublishLastAttemptedAt: "2026-06-18T21:25:19.000Z",
      automationPublishLastStatus: "success",
      automationPublishLastMessage:
        "Automation export published with HTTP 200.",
      automationPublishLastHttpStatus: 200,
      automationPublishLogs: [
        {
          id: "success-1",
          timestamp: "2026-06-18T21:25:19.000Z",
          status: "success",
          message: "Automation export published with HTTP 200.",
          httpStatus: 200,
        },
        {
          id: "skipped-1",
          timestamp: "2026-06-18T20:25:19.000Z",
          status: "skipped",
          message:
            "Automation export skipped: snapshot checksum has not changed.",
          httpStatus: 0,
        },
        {
          id: "failed-1",
          timestamp: "2026-06-18T19:25:19.000Z",
          status: "failed",
          message: "Automation export returned HTTP 500: unavailable",
          httpStatus: 500,
        },
      ],
    };

    const games = [
      {
        appid: 632470,
        name: "Disco Elysium - The Final Cut",
        playtime_forever: 720,
        img_icon_url: null,
        rtime_last_played: 1_775_000_000,
      },
      {
        appid: 1145360,
        name: "Hades",
        playtime_forever: 1800,
        img_icon_url: null,
        rtime_last_played: 1_776_000_000,
      },
      {
        appid: 753640,
        name: "Outer Wilds",
        playtime_forever: 0,
        img_icon_url: null,
        rtime_last_played: 0,
      },
      {
        appid: 39140,
        name: "FINAL FANTASY VII",
        playtime_forever: 0,
        img_icon_url: null,
        rtime_last_played: 0,
      },
      {
        appid: 12100,
        name: "Grand Theft Auto III",
        playtime_forever: 90,
        img_icon_url: null,
        rtime_last_played: 0,
      },
      {
        appid: 1546970,
        name: "Grand Theft Auto III – The Definitive Edition",
        playtime_forever: 0,
        img_icon_url: null,
        rtime_last_played: 0,
      },
      {
        appid: 1462040,
        name: "FINAL FANTASY VII REMAKE INTERGRADE",
        playtime_forever: 240,
        img_icon_url: null,
        rtime_last_played: 0,
      },
      {
        appid: 3280350,
        name: "DEATH STRANDING 2: ON THE BEACH",
        playtime_forever: 0,
        img_icon_url: null,
        rtime_last_played: 0,
      },
      {
        appid: 2499860,
        name: "DRAGON QUEST VII Reimagined",
        playtime_forever: 0,
        img_icon_url: null,
        rtime_last_played: 0,
      },
      {
        appid: 1643320,
        name: "S.T.A.L.K.E.R. 2: Heart of Chornobyl",
        playtime_forever: 0,
        img_icon_url: null,
        rtime_last_played: 0,
      },
    ];

    const collections = [
      {
        id: "rpg",
        key: "rpg",
        name: "RPG",
        added: [632470, 39140, 1462040, 2499860],
        removed: [],
        timestamp: 1,
        is_deleted: false,
        is_dynamic: false,
      },
      {
        id: "favorites",
        key: "favorite",
        name: "Favorites",
        added: [1145360, 753640],
        removed: [],
        timestamp: 1,
        is_deleted: false,
        is_dynamic: false,
      },
    ];

    const familyCache = {
      authUsed: "access_token",
      ownerSteamId: "76561198000000000",
      lastFetched: Date.now(),
      apps: [
        {
          appid: 1426210,
          name: "It Takes Two",
          owner_steamids: ["76561198111111111"],
          exclude_reason: 0,
          playtime_forever: 120,
          rtime_last_played: 1_777_000_000,
          img_icon_hash: null,
          app_type: 1,
          is_non_game: false,
          is_owned_by_current_user: false,
          is_family_shared: true,
        },
      ],
    };

    const appData: Record<string, string> = {
      "play_history.json": JSON.stringify({
        version: 1,
        snapshots: {
          1145360: {
            appid: 1145360,
            name: "Hades",
            playtime: 1800,
            lastPlayed: 1_776_000_000,
            observedAt: 1_776_000_100,
          },
        },
        sessions: [
          {
            id: "1145360-1776000100-1800",
            appid: 1145360,
            name: "Hades",
            minutes: 65,
            playedAt: 1_776_000_000,
            observedAt: 1_776_000_100,
            previousPlaytime: 1735,
            currentPlaytime: 1800,
          },
          {
            id: "632470-1775000050-90",
            appid: 632470,
            name: "Disco Elysium - The Final Cut",
            minutes: 90,
            playedAt: 1_775_000_050,
            observedAt: 1_775_000_100,
            previousPlaytime: 630,
            currentPlaytime: 720,
          },
          {
            id: "12100-1775100000-60",
            appid: 12100,
            name: "Grand Theft Auto III",
            minutes: 60,
            playedAt: 1_775_100_000,
            observedAt: 1_775_100_050,
            previousPlaytime: 30,
            currentPlaytime: 90,
          },
        ],
      }),
    };
    const mockFiles: Record<string, string> = {};
    const rememberMockFiles = () =>
      window.localStorage.setItem(
        "repressurizer-mock-files",
        JSON.stringify(mockFiles),
      );

    window.localStorage.setItem(
      "repressurizer-settings",
      JSON.stringify(settings),
    );
    const diaryBackups: Array<{
      name: string;
      description: string;
      created_at_ms: number;
      files: string[];
    }> = [];
    const diaryBackupFiles: Record<string, Record<string, string>> = {};
    let diaryBackupCounter = 0;
    if (
      window.localStorage.getItem("repressurizer-last-seen-version") == null
    ) {
      window.localStorage.setItem(
        "repressurizer-last-seen-version",
        currentVersion,
      );
    }
    let autostartEnabled = settings.startOnLogin;
    const notifications: Array<{ title: string; body?: string }> = [];
    const readSettings = () => {
      try {
        return {
          ...settings,
          ...JSON.parse(
            window.localStorage.getItem("repressurizer-settings") ?? "{}",
          ),
        };
      } catch {
        return settings;
      }
    };
    const mockAchievementStates = () => {
      const count = Number(
        window.localStorage.getItem("repressurizer-achievement-count") ?? 3,
      );
      if (count <= 3) {
        return [
          {
            apiName: "ACH_START",
            achieved: true,
            unlockTime: 1_700_000_000,
            valid: true,
          },
          {
            apiName: "ACH_SECRET",
            achieved: false,
            unlockTime: 0,
            valid: true,
          },
          {
            apiName: "ACH_COMPLETE",
            achieved: false,
            unlockTime: 0,
            valid: true,
          },
        ];
      }
      return Array.from({ length: count }, (_, index) => ({
        apiName: `ACH_CAT_${index + 1}`,
        achieved: index === 0,
        unlockTime: index === 0 ? 1_700_000_000 : 0,
        valid: true,
      }));
    };
    const mockAchievements = () =>
      mockAchievementStates().map((state, index) => ({
        api_name: state.apiName,
        name:
          state.apiName === "ACH_START"
            ? "Begin"
            : state.apiName === "ACH_SECRET"
              ? "Secret route"
              : state.apiName === "ACH_COMPLETE"
                ? "Complete"
                : `Cat ${index + 1}`,
        description:
          state.apiName === "ACH_START"
            ? "Start the game."
            : state.apiName === "ACH_SECRET"
              ? "Find a hidden route."
              : state.apiName === "ACH_COMPLETE"
                ? "Finish the game."
                : "ok",
        achieved: state.achieved,
        unlock_time: state.unlockTime,
        icon:
          state.apiName === "ACH_START"
            ? "https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/1623730/4fdae6f7bfdc6bf912aa5d72eb133ca75fd666a9.jpg"
            : null,
        icon_gray: null,
      }));

    class MockNotification {
      static permission: NotificationPermission = "granted";
      title: string;
      body?: string;

      constructor(title: string, options?: NotificationOptions) {
        this.title = title;
        this.body = options?.body;
        notifications.push({ title, body: options?.body });
      }

      static requestPermission(): Promise<NotificationPermission> {
        MockNotification.permission = "granted";
        return Promise.resolve("granted");
      }
    }

    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: MockNotification,
    });

    const tauriInternals = {
      invoke: async (
        cmd: string,
        args?: Record<string, unknown>,
        invokeOptions?: { headers?: Record<string, string> },
      ) => {
        switch (cmd) {
          case "detect_steam":
          case "detect_steam_at":
            return {
              steam_path: settings.steamPath,
              users: [
                {
                  id3: settings.steamId3,
                  id64: settings.steamId64,
                  persona_name: settings.steamPersonaName,
                  has_collections: true,
                },
                {
                  id3: "654321",
                  id64: "76561198000000001",
                  persona_name: "DeckUser",
                  has_collections: false,
                },
              ],
            };
          case "plugin:log|log":
            return null;
          case "plugin:event|listen":
            return 1;
          case "plugin:event|unlisten":
            return null;
          case "plugin:notification|is_permission_granted":
            return true;
          case "plugin:updater|check":
            window.localStorage.setItem(
              "repressurizer-last-updater-target",
              String(args?.target ?? ""),
            );
            window.localStorage.setItem(
              "repressurizer-last-updater-allow-downgrades",
              String(args?.allowDowngrades ?? false),
            );
            return null;
          case "plugin:dialog|confirm":
            window.localStorage.setItem(
              "repressurizer-last-confirm-message",
              String(args?.message ?? ""),
            );
            return true;
          case "plugin:dialog|message":
            window.localStorage.setItem(
              "repressurizer-last-confirm-message",
              String(args?.message ?? ""),
            );
            return "Ok";
          case "plugin:dialog|open": {
            const options = args?.options as
              { defaultPath?: string } | undefined;
            const backupPath =
              "C:\\\\Users\\\\DemoUser\\\\AppData\\\\Roaming\\\\Repressurizer\\\\sam_backups\\\\1145360\\\\mock-before.json";
            window.localStorage.setItem(
              "repressurizer-last-dialog-default-path",
              String(options?.defaultPath ?? ""),
            );
            return (
              window.localStorage.getItem("repressurizer-mock-open-path") ??
              backupPath
            );
          }
          case "plugin:dialog|save": {
            const options = args?.options as
              { defaultPath?: string } | undefined;
            const exportPath = `C:\\Users\\DemoUser\\Documents\\${String(
              options?.defaultPath ?? "repressurizer-export.json",
            )}`;
            window.localStorage.setItem(
              "repressurizer-last-save-path",
              exportPath,
            );
            return exportPath;
          }
          case "plugin:fs|write_text_file": {
            const payload = args as unknown;
            const writtenText =
              Array.isArray(payload) || payload instanceof Uint8Array
                ? new TextDecoder().decode(new Uint8Array(payload as number[]))
                : String(payload);
            const path = decodeURIComponent(invokeOptions?.headers?.path ?? "");
            if (path) {
              mockFiles[path] = writtenText;
              rememberMockFiles();
            }
            window.localStorage.setItem(
              "repressurizer-last-written-text",
              writtenText,
            );
            return null;
          }
          case "plugin:fs|read_text_file": {
            const body =
              mockFiles[String(args?.path ?? "")] ??
              window.localStorage.getItem("repressurizer-mock-read-text") ??
              "";
            return Array.from(new TextEncoder().encode(body));
          }
          case "plugin:fs|read_dir": {
            const folder = String(args?.path ?? "").replace(/[\\/]+$/, "");
            return Object.keys(mockFiles)
              .filter(
                (path) =>
                  path.startsWith(`${folder}/`) &&
                  !path.slice(folder.length + 1).includes("/"),
              )
              .map((path) => ({
                name: path.slice(folder.length + 1),
                isDirectory: false,
                isFile: true,
                isSymlink: false,
              }));
          }
          case "plugin:fs|rename": {
            const oldPath = String(args?.oldPath ?? args?.old_path ?? "");
            const newPath = String(args?.newPath ?? args?.new_path ?? "");
            mockFiles[newPath] = mockFiles[oldPath];
            delete mockFiles[oldPath];
            rememberMockFiles();
            return null;
          }
          case "plugin:fs|remove":
            delete mockFiles[String(args?.path ?? "")];
            rememberMockFiles();
            return null;
          case "plugin:autostart|is_enabled":
            return autostartEnabled;
          case "plugin:autostart|enable":
            autostartEnabled = true;
            return null;
          case "plugin:autostart|disable":
            autostartEnabled = false;
            return null;
          case "get_startup_context": {
            const requestedKind = new URLSearchParams(
              window.location.search,
            ).get("updater-kind");
            const updaterKind =
              requestedKind === "windows-portable"
                ? "windows-portable"
                : requestedKind === "linux-system-package"
                  ? "linux-system-package"
                  : "windows-installer";
            return {
              launchedFromAutostart: false,
              mainWindowCreated: true,
              updaterKind,
              updaterCanInstall: updaterKind === "windows-installer",
              updaterTarget: "windows-x86_64",
            };
          }
          case "fetch_library":
            return games;
          case "test_steam_api_key": {
            const key = String(args?.apiKey ?? "").trim();
            if (!key) {
              throw new Error("Steam Web API key is required.");
            }
            return {
              persona_name: readSettings().steamPersonaName || "DemoUser",
              game_count: games.length,
              library_likely_private: false,
            };
          }
          case "load_installed_library":
            return [632470, 1145360, 39140];
          case "load_storage_inventory":
            return {
              libraries: [
                {
                  path: "C:\\Program Files (x86)\\Steam",
                  drive: "C:",
                  totalBytes: 512 * 1024 ** 3,
                  freeBytes: 76 * 1024 ** 3,
                },
                {
                  path: "D:\\SteamLibrary",
                  drive: "D:",
                  totalBytes: 1024 * 1024 ** 3,
                  freeBytes: 420 * 1024 ** 3,
                },
              ],
              installs: [
                {
                  appid: 632470,
                  libraryPath: "C:\\Program Files (x86)\\Steam",
                  installPath:
                    "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Disco Elysium",
                  gameBytes: 18 * 1024 ** 3,
                  workshopBytes: 1 * 1024 ** 3,
                  shaderCacheBytes: 200 * 1024 ** 2,
                  compatdataBytes: 800 * 1024 ** 2,
                  totalBytes: 20 * 1024 ** 3,
                  scannedAt: 1_787_000_000,
                },
                {
                  appid: 1145360,
                  libraryPath: "D:\\SteamLibrary",
                  installPath: "D:\\SteamLibrary\\steamapps\\common\\Hades",
                  gameBytes: 14 * 1024 ** 3,
                  workshopBytes: 0,
                  shaderCacheBytes: 100 * 1024 ** 2,
                  compatdataBytes: 400 * 1024 ** 2,
                  totalBytes: 14.5 * 1024 ** 3,
                  scannedAt: 1_787_000_000,
                },
                {
                  appid: 39140,
                  libraryPath: "C:\\Program Files (x86)\\Steam",
                  installPath:
                    "C:\\Program Files (x86)\\Steam\\steamapps\\common\\FINAL FANTASY VII",
                  gameBytes: 3 * 1024 ** 3,
                  workshopBytes: 0,
                  shaderCacheBytes: 0,
                  compatdataBytes: 0,
                  totalBytes: 3 * 1024 ** 3,
                  scannedAt: 1_787_000_000,
                },
              ],
            };
          case "fetch_steam_app_list":
            if (!args?.apiKey) throw new Error("Steam Web API key is required");
            return [
              { appid: 43160, name: "Metro: Last Light Complete Edition" },
              { appid: 632470, name: "Disco Elysium - The Final Cut" },
              { appid: 1145360, name: "Hades" },
            ];
          case "fetch_game_details": {
            const appId = Number(args?.appId ?? args?.app_id ?? 0);
            const names: Record<number, string> = {
              1426210: "It Takes Two",
              632470: "Disco Elysium - The Final Cut",
              753640: "Outer Wilds",
              1145360: "Hades",
              12100: "Grand Theft Auto III",
              39140: "FINAL FANTASY VII",
              1462040: "FINAL FANTASY VII REMAKE INTERGRADE",
              1546970: "Grand Theft Auto III – The Definitive Edition",
              1643320: "S.T.A.L.K.E.R. 2: Heart of Chornobyl",
              2499860: "DRAGON QUEST VII Reimagined",
              3280350: "DEATH STRANDING 2: ON THE BEACH",
            };
            const years: Record<number, string> = {
              39140: "Jul 24, 2013",
              1462040: "Jun 17, 2022",
              1643320: "Nov 20, 2024",
              3280350: "Mar 19, 2026",
              2499860: "Feb 5, 2026",
            };
            const hashedImages: Record<
              number,
              { header: string; capsule: string }
            > = {
              3280350: {
                header:
                  "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3280350/6270c77b0729e2df0a17d660286eeddfd9169386/header.jpg",
                capsule:
                  "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3280350/6e07f61e2585bae97d2406d45666a7ee70543792/capsule_231x87.jpg",
              },
              2499860: {
                header:
                  "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2499860/ea0c655407c078a8994b7e91256c79d90169133a/header.jpg",
                capsule:
                  "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2499860/9d1e5917fb47c7af55a5134a6f7eb302fea2fb16/capsule_231x87.jpg",
              },
            };
            return {
              app_id: appId,
              name: names[appId] ?? `App ${appId}`,
              genres: [39140, 1462040, 2499860].includes(appId)
                ? ["RPG"]
                : ["Adventure"],
              categories:
                appId === 1145360
                  ? ["Single-player", "Steam Achievements"]
                  : ["Single-player"],
              release_date: years[appId] ?? "Jan 4, 2008",
              metacritic_score: appId === 12100 ? 93 : null,
              developers: ["Demo Studio"],
              publishers: ["Demo Publisher"],
              supported_languages: ["English"],
              platforms: { windows: true, mac: false, linux: false },
              header_image:
                hashedImages[appId]?.header ??
                `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
              capsule_image:
                hashedImages[appId]?.capsule ??
                `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/capsule_231x87.jpg`,
              price_initial: null,
              price_final: null,
              price_currency: null,
              is_free: false,
              estimated_install_bytes: (4 + (appId % 20)) * 1024 ** 3,
              deck_status: appId % 3 === 0 ? "playable" : "verified",
              full_controller_support: true,
              external_launcher: false,
              offline_support: true,
              first_launch_online: false,
            };
          }
          case "fetch_protondb_summary": {
            const appId = Number(args?.appId ?? 0);
            const tier = appId === 1145360 ? "platinum" : appId === 632470 ? "gold" : "silver";
            return {
              appId,
              tier,
              bestReportedTier: tier,
              trendingTier: tier,
              confidence: "strong",
              score: 0.9,
              total: 320,
              fetchedAt: Date.now(),
            };
          }
          case "fetch_steam_review_summary": {
            const appId = Number(args?.appId ?? args?.app_id ?? 0);
            return {
              app_id: appId,
              review_score: 8,
              review_score_desc: "Very Positive",
              total_positive: 850,
              total_negative: 150,
              total_reviews: 1000,
              positive_percentage: 85,
              fetched_at: Date.now(),
            };
          }
          case "fetch_store_release_date":
            return {
              app_id: Number(args?.appId ?? args?.app_id ?? 0),
              release_date: "1 Jan, 2020",
            };
          case "fetch_store_release_dates":
            return ((args?.appIds ?? args?.app_ids ?? []) as number[]).map(
              (appId) => ({
                app_id: Number(appId),
                release_date: "1 Jan, 2020",
              }),
            );
          case "fetch_gg_deals_price": {
            const requestCount = Number(
              window.localStorage.getItem(
                "repressurizer-gg-deals-request-count",
              ) ?? "0",
            );
            window.localStorage.setItem(
              "repressurizer-gg-deals-request-count",
              String(requestCount + 1),
            );
            return {
              appId: Number(args?.appId ?? 0),
              url: "https://gg.deals/game/hades/",
              currency: "€",
              currentRetail: 12.49,
              currentKeyshops: 10.99,
              historicalRetail: 8.49,
              historicalKeyshops: 7.99,
            };
          }
          case "load_collections":
            return JSON.parse(
              window.localStorage.getItem(
                "repressurizer-mock-steam-collections",
              ) ?? JSON.stringify(collections),
            );
          case "save_collections":
            window.localStorage.setItem(
              "repressurizer-mock-saved-collections",
              JSON.stringify(args?.collections ?? []),
            );
            return null;
          case "fetch_family_library":
            return {
              auth_used: "access_token",
              family_groupid: "mock-family",
              owner_steamid: "76561198000000000",
              total_apps: 1,
              owned_apps: 0,
              shared_apps: 1,
              excluded_apps: 0,
              non_game_apps: 0,
              playtime_entries: 1,
              playtime_unavailable_reason: null,
              apps: familyCache.apps,
            };
          case "create_manual_backup":
            return null;
          case "load_details_cache":
            return window.localStorage.getItem(
              "repressurizer-mock-details-cache",
            );
          case "load_failed_cache":
            return window.localStorage.getItem(
              "repressurizer-mock-failed-cache",
            );
          case "load_achievements_cache":
          case "load_friends_cache":
          case "load_wishlist_cache":
            return null;
          case "load_hltb_cache":
            return (
              window.localStorage.getItem("repressurizer-mock-hltb-cache") ??
              JSON.stringify({
                10: { main_story: 22, main_extra: 32, completionist: 55 },
                1426210: { main_story: 14, main_extra: 16, completionist: 20 },
                632470: { main_story: 22, main_extra: 32, completionist: 55 },
                753640: { main_story: 16, main_extra: 22, completionist: 28 },
                1145360: { main_story: 22, main_extra: 50, completionist: 95 },
                1643320: { main_story: 36, main_extra: 60, completionist: 100 },
                3280350: { main_story: 40, main_extra: 60, completionist: 100 },
              })
            );
          case "load_app_data": {
            const key = String(args?.key ?? "");
            if (key === "steam_family.json")
              return JSON.stringify(familyCache);
            return appData[key] ?? window.localStorage.getItem(`repressurizer-app-data:${key}`);
          }
          case "save_app_data":
            if (args?.key && typeof args.data === "string") {
              appData[String(args.key)] = args.data;
              window.localStorage.setItem(
                `repressurizer-app-data:${String(args.key)}`,
                args.data,
              );
            }
            return null;
          case "write_export_file":
            window.localStorage.setItem(
              "repressurizer-last-written-text",
              String(args?.contents ?? ""),
            );
            window.localStorage.setItem(
              "repressurizer-last-export-path",
              String(args?.path ?? ""),
            );
            return null;
          case "write_export_bundle": {
            const files = (args?.files ?? {}) as Record<string, string>;
            window.localStorage.setItem(
              "repressurizer-last-export-bundle",
              JSON.stringify(Object.keys(files)),
            );
            window.localStorage.setItem(
              "repressurizer-last-written-text",
              files["index.json"] ?? "",
            );
            window.localStorage.setItem(
              "repressurizer-last-export-path",
              String(args?.root ?? ""),
            );
            return null;
          }
          case "list_diary_backups":
            return diaryBackups;
          case "create_diary_backup": {
            diaryBackupCounter += 1;
            const backupName = `diary-backup-20260819_12000${diaryBackupCounter}`;
            const files = [
              "diary.json",
              "diary-templates.json",
              "diary-status-events.json",
              "diary-achievements.json",
              "reviews.json",
              "notes.json",
              "statuses.json",
            ];
            diaryBackups.unshift({
              name: backupName,
              description: String(args?.description ?? ""),
              created_at_ms: Date.now(),
              files,
            });
            diaryBackupFiles[backupName] = Object.fromEntries(
              files.map((key) => [key, `backup:${key}`]),
            );
            window.localStorage.setItem(
              "repressurizer-last-diary-backup",
              backupName,
            );
            return backupName;
          }
          case "restore_diary_backup": {
            const restored = diaryBackups.find(
              (backup) => backup.name === String(args?.name ?? ""),
            );
            if (!restored) throw new Error("Diary backup not found");
            window.localStorage.setItem(
              "repressurizer-last-diary-restore",
              restored.name,
            );
            return null;
          }
          case "read_diary_backup_file": {
            const files = diaryBackupFiles[String(args?.name ?? "")];
            return files?.[String(args?.key ?? "")] ?? null;
          }
          case "restore_diary_backup_files": {
            const name = String(args?.name ?? "");
            const restored = diaryBackups.find(
              (backup) => backup.name === name,
            );
            if (!restored) throw new Error("Diary backup not found");
            const keys = ((args?.keys ?? []) as unknown[])
              .map(String)
              .filter((key) => restored.files.includes(key));
            window.localStorage.setItem(
              "repressurizer-last-diary-restore",
              JSON.stringify({ name, keys }),
            );
            return keys;
          }
          case "delete_diary_backup": {
            const index = diaryBackups.findIndex(
              (backup) => backup.name === String(args?.name ?? ""),
            );
            if (index === -1) throw new Error("Diary backup not found");
            diaryBackups.splice(index, 1);
            delete diaryBackupFiles[String(args?.name ?? "")];
            return null;
          }
          case "fetch_hltb":
            return { main_story: 12, main_extra: 18, completionist: 30 };
          case "run_hours_categorizer": {
            const games = (args?.games ?? []) as Array<{
              appid: number;
              playtime_forever?: number;
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              rules?: Array<{ name: string; min_hours: number; max_hours: number }>;
            };
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const game of games) {
              const hours = (game.playtime_forever ?? 0) / 60;
              const matched = (config.rules ?? []).find(
                (rule) => hours >= rule.min_hours && (rule.max_hours === 0 || hours < rule.max_hours),
              );
              if (!matched) continue;
              const name = `${config.prefix ?? ""}${matched.name}`;
              assignments[name] = [...(assignments[name] ?? []), game.appid];
              gamesCategorized += 1;
            }
            return { assignments, games_processed: games.length, games_categorized: gamesCategorized };
          }
          case "run_genre_categorizer": {
            const gameDetails = (args?.gameDetails ?? []) as Array<{
              app_id: number;
              genres?: string[];
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              max_categories?: number;
              ignored_genres?: string[];
            };
            const ignored = new Set((config.ignored_genres ?? []).map((item) => item.toLowerCase()));
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const detail of gameDetails) {
              let added = 0;
              for (const genre of detail.genres ?? []) {
                if (ignored.has(genre.toLowerCase())) continue;
                if (config.max_categories && added >= config.max_categories) break;
                const name = `${config.prefix ?? ""}${genre}`;
                assignments[name] = [...(assignments[name] ?? []), detail.app_id];
                added += 1;
              }
              if (added > 0) gamesCategorized += 1;
            }
            return { assignments, games_processed: gameDetails.length, games_categorized: gamesCategorized };
          }
          case "run_tags_categorizer": {
            const gameDetails = (args?.gameDetails ?? []) as Array<{
              app_id: number;
              tags?: string[];
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              max_tags?: number;
              included_tags?: string[];
            };
            const included = new Set((config.included_tags ?? []).map((item) => item.toLowerCase()));
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const detail of gameDetails) {
              let added = 0;
              for (const tag of detail.tags ?? []) {
                if (included.size > 0 && !included.has(tag.toLowerCase())) continue;
                if (config.max_tags && config.max_tags > 0 && added >= config.max_tags) break;
                const name = `${config.prefix ?? ""}${tag}`;
                assignments[name] = [...(assignments[name] ?? []), detail.app_id];
                added += 1;
              }
              if (added > 0) gamesCategorized += 1;
            }
            return { assignments, games_processed: gameDetails.length, games_categorized: gamesCategorized };
          }
          case "run_year_categorizer": {
            const gameDetails = (args?.gameDetails ?? []) as Array<{
              app_id: number;
              release_date?: string | null;
              store_release_date?: string | null;
              store_release_date_fetched_at?: number | null;
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              grouping?: "None" | "HalfDecade" | "Decade";
              include_unknown?: boolean;
              unknown_text?: string;
            };
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const detail of gameDetails) {
              const rawDate = detail.store_release_date?.trim()
                ? detail.store_release_date
                : detail.store_release_date_fetched_at != null
                  ? detail.release_date
                  : null;
              const year = rawDate
                ?.split(/\D+/)
                .map(Number)
                .find((value) => value >= 1970 && value <= 2100);
              let label: string | null = null;
              if (year != null) {
                if (config.grouping === "HalfDecade") {
                  const start = year - (year % 5);
                  label = `${start}-${start + 4}`;
                } else if (config.grouping === "Decade") {
                  const start = year - (year % 10);
                  label = `${start}-${start + 9}`;
                } else {
                  label = String(year);
                }
              } else if (config.include_unknown) {
                label = config.unknown_text || "Unknown";
              }
              if (!label) continue;
              const name = `${config.prefix ?? ""}${label}`;
              assignments[name] = [...(assignments[name] ?? []), detail.app_id];
              gamesCategorized += 1;
            }
            return { assignments, games_processed: gameDetails.length, games_categorized: gamesCategorized };
          }
          case "run_score_categorizer": {
            const gameDetails = (args?.gameDetails ?? []) as Array<{
              app_id: number;
              metacritic_score?: number | null;
            }>;
            const rules = [
              { name: "Must-Play", min: 90, max: 100 },
              { name: "Great", min: 75, max: 89 },
              { name: "Good", min: 60, max: 74 },
              { name: "Mixed", min: 40, max: 59 },
              { name: "Poor", min: 0, max: 39 },
            ];
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const detail of gameDetails) {
              if (detail.metacritic_score == null) continue;
              const matched = rules.find(
                (rule) => detail.metacritic_score! >= rule.min && detail.metacritic_score! <= rule.max,
              );
              if (!matched) continue;
              const categoryName = `${args?.prefix ?? ""}${matched.name}`;
              assignments[categoryName] = [...(assignments[categoryName] ?? []), detail.app_id];
              gamesCategorized += 1;
            }
            return { assignments, games_processed: gameDetails.length, games_categorized: gamesCategorized };
          }
          case "run_devpub_categorizer": {
            const gameDetails = (args?.gameDetails ?? []) as Array<{
              app_id: number;
              developers?: string[];
              publishers?: string[];
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              include_developers?: boolean;
              include_publishers?: boolean;
              selected?: string[];
              min_games?: number;
            };
            const selected = new Set((config.selected ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean));
            const perGame = gameDetails.map((detail) => {
              const seen = new Set<string>();
              const values: string[] = [];
              const add = (value: string) => {
                const clean = value.trim();
                if (!clean || seen.has(clean)) return;
                seen.add(clean);
                values.push(clean);
              };
              if (config.include_developers !== false) (detail.developers ?? []).forEach(add);
              if (config.include_publishers !== false) (detail.publishers ?? []).forEach(add);
              return { appId: detail.app_id, names: values };
            });
            const counts = new Map<string, number>();
            for (const item of perGame) {
              for (const name of item.names) counts.set(name, (counts.get(name) ?? 0) + 1);
            }
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const item of perGame) {
              let added = false;
              for (const rawName of item.names) {
                if (selected.size > 0 && !selected.has(rawName.toLowerCase())) continue;
                if (config.min_games && (counts.get(rawName) ?? 0) < config.min_games) continue;
                const name = `${config.prefix ?? ""}${rawName}`;
                assignments[name] = [...(assignments[name] ?? []), item.appId];
                added = true;
              }
              if (added) gamesCategorized += 1;
            }
            return { assignments, games_processed: gameDetails.length, games_categorized: gamesCategorized };
          }
          case "run_platform_categorizer": {
            const gameDetails = (args?.gameDetails ?? []) as Array<{
              app_id: number;
              platforms?: { windows?: boolean; mac?: boolean; linux?: boolean };
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              include_windows?: boolean;
              include_mac?: boolean;
              include_linux?: boolean;
            };
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const detail of gameDetails) {
              let added = false;
              const entries: Array<[string, boolean]> = [
                ["Windows", config.include_windows !== false && Boolean(detail.platforms?.windows)],
                ["macOS", config.include_mac !== false && Boolean(detail.platforms?.mac)],
                ["Linux", config.include_linux !== false && Boolean(detail.platforms?.linux)],
              ];
              for (const [label, supported] of entries) {
                if (!supported) continue;
                const name = `${config.prefix ?? ""}${label}`;
                assignments[name] = [...(assignments[name] ?? []), detail.app_id];
                added = true;
              }
              if (added) gamesCategorized += 1;
            }
            return { assignments, games_processed: gameDetails.length, games_categorized: gamesCategorized };
          }
          case "run_name_categorizer": {
            const games = (args?.games ?? []) as Array<{
              appid: number;
              name: string;
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              skip_leading_the?: boolean;
              group_numbers?: boolean;
              group_other?: boolean;
            };
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const game of games) {
              const rawTitle = String(game.name ?? "").trim();
              const title =
                config.skip_leading_the === false
                  ? rawTitle
                  : rawTitle.replace(/^the\s+/i, "");
              const first = [...title].find(
                (character) => !/\s/.test(character),
              );
              if (!first) continue;
              const bucket = /[A-Za-z]/.test(first)
                ? first.toUpperCase()
                : /\d/.test(first) && config.group_numbers !== false
                  ? "#"
                  : config.group_other !== false
                    ? "Other"
                    : null;
              if (!bucket) continue;
              const name = `${config.prefix ?? ""}${bucket}`;
              assignments[name] = [...(assignments[name] ?? []), game.appid];
              gamesCategorized += 1;
            }
            return {
              assignments,
              games_processed: games.length,
              games_categorized: gamesCategorized,
            };
          }
          case "run_flags_categorizer": {
            const gameDetails = (args?.gameDetails ?? []) as Array<{
              app_id: number;
              categories?: string[];
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              max_flags?: number;
              included_flags?: string[];
            };
            const included = new Set(
              (config.included_flags ?? []).map((item) => item.toLowerCase()),
            );
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const detail of gameDetails) {
              let added = 0;
              for (const flag of detail.categories ?? []) {
                if (included.size > 0 && !included.has(flag.toLowerCase()))
                  continue;
                if (config.max_flags && added >= config.max_flags) break;
                const name = `${config.prefix ?? ""}${flag}`;
                assignments[name] = [
                  ...(assignments[name] ?? []),
                  detail.app_id,
                ];
                added += 1;
              }
              if (added > 0) gamesCategorized += 1;
            }
            return {
              assignments,
              games_processed: gameDetails.length,
              games_categorized: gamesCategorized,
            };
          }
          case "run_language_categorizer": {
            const gameDetails = (args?.gameDetails ?? []) as Array<{
              app_id: number;
              supported_languages?: string[];
            }>;
            const config = (args?.config ?? {}) as {
              prefix?: string;
              max_languages?: number;
              included_languages?: string[];
            };
            const included = new Set(
              (config.included_languages ?? []).map((item) =>
                item.toLowerCase(),
              ),
            );
            const assignments: Record<string, number[]> = {};
            let gamesCategorized = 0;
            for (const detail of gameDetails) {
              let added = 0;
              for (const language of detail.supported_languages ?? []) {
                if (included.size > 0 && !included.has(language.toLowerCase()))
                  continue;
                if (config.max_languages && added >= config.max_languages)
                  break;
                const name = `${config.prefix ?? ""}${language}`;
                assignments[name] = [
                  ...(assignments[name] ?? []),
                  detail.app_id,
                ];
                added += 1;
              }
              if (added > 0) gamesCategorized += 1;
            }
            return {
              assignments,
              games_processed: gameDetails.length,
              games_categorized: gamesCategorized,
            };
          }
          case "fetch_achievements":
            return {
              total: mockAchievements().length,
              achieved: mockAchievements().filter(
                (achievement) => achievement.achieved,
              ).length,
              achievements: mockAchievements(),
            };
          case "fetch_achievements_summary":
            return [
              mockAchievementStates().length,
              mockAchievementStates().filter(
                (achievement) => achievement.achieved,
              ).length,
            ];
          case "load_sam_achievement_schema":
          case "refresh_sam_achievement_schema":
            window.localStorage.setItem(
              "repressurizer-sam-schema-refresh-count",
              String(
                Number(
                  window.localStorage.getItem(
                    "repressurizer-sam-schema-refresh-count",
                  ) ?? 0,
                ) + 1,
              ),
            );
            return mockAchievementStates().map((achievement) => {
              const runtimeOnly =
                window.localStorage.getItem(
                  "repressurizer-runtime-only-achievement",
                ) === achievement.apiName;
              return {
                apiName: achievement.apiName,
                permission: 0,
                protectedAchievement: false,
                permissionVerified: !runtimeOnly,
                source: runtimeOnly ? "steamRuntime" : "steamLocalSchema",
                flags: runtimeOnly
                  ? ["RuntimeVerified", "PermissionUnavailable"]
                  : ["None"],
              };
            });
          case "probe_sam_bridge": {
            const currentSettings = readSettings();
            const ready =
              currentSettings.steamToolsEnabled &&
              currentSettings.steamToolsAchievementWritesEnabled;
            return {
              appId: Number(args?.appId ?? 0),
              platform: "windows",
              source: "Repressurizer SAM bridge",
              referenceSource: "Steam Achievement Manager architecture",
              sourceLicense: "zlib-compatible architecture reference",
              dataSource: "samLocalBridge",
              available: ready,
              readiness: ready ? "ready" : "steamNotRunning",
              bridgeInvoked: true,
              steamPathExists: true,
              steamRunning: ready,
              steamClientLibraryFound: true,
              steamClientLibraryPath:
                "C:\\\\Program Files (x86)\\\\Steam\\\\steamclient64.dll",
              localBridgeFound: true,
              localBridgePath:
                "C:\\\\Program Files\\\\Repressurizer\\\\Repressurizer.exe",
              writesSteam: ready,
              capabilities: [
                {
                  id: "webApiAchievements",
                  label: "Steam Web API achievement summaries",
                  status: "ready",
                  writesSteam: false,
                  reason:
                    "Already used by Repressurizer for read-only achievement progress.",
                },
                {
                  id: "samProbe",
                  label: "SAM local preflight",
                  status: "ready",
                  writesSteam: false,
                  reason:
                    "Checks Steam install, Steam client library, embedded bridge mode, and Steam process status.",
                },
                {
                  id: "samReadAchievements",
                  label: "SAM local achievement read",
                  status: ready ? "ready" : "blocked",
                  writesSteam: false,
                  reason: ready
                    ? "Steam client is available to the embedded bridge."
                    : "Requires the embedded bridge mode and running Steam before Repressurizer can read via Steamworks.",
                },
                {
                  id: "samWriteAchievements",
                  label: "SAM unlock / lock",
                  status: ready ? "ready" : "locked",
                  writesSteam: true,
                  reason: ready
                    ? "Achievement write actions are enabled and still require per-action confirmation."
                    : "Requires the local bridge plus advanced write settings and per-action confirmation.",
                },
              ],
              notes: ready
                ? ["Embedded Repressurizer SAM bridge was invoked."]
                : [
                    "Steam does not appear to be running; SAM-style local reads require the Steam client and logged-in user.",
                  ],
            };
          }
          case "sam_backup_dir":
            return "C:\\\\Users\\\\DemoUser\\\\AppData\\\\Roaming\\\\Repressurizer\\\\sam_backups\\\\1145360";
          case "list_sam_backups":
            return [
              {
                filename: "mock-after.json",
                path: "C:\\\\Users\\\\DemoUser\\\\AppData\\\\Roaming\\\\Repressurizer\\\\sam_backups\\\\1145360\\\\mock-after.json",
                appId: Number(args?.appId ?? 0),
                action: "unlock_selected",
                phase: "after",
                capturedAt: "2026-06-20T12:00:01.000Z",
                achievementCount: mockAchievementStates().length,
                unlockedCount: mockAchievementStates().filter(
                  (achievement) => achievement.achieved,
                ).length,
                canRestoreUnlockTimes: false,
              },
              {
                filename: "mock-before.json",
                path: "C:\\\\Users\\\\DemoUser\\\\AppData\\\\Roaming\\\\Repressurizer\\\\sam_backups\\\\1145360\\\\mock-before.json",
                appId: Number(args?.appId ?? 0),
                action: "unlock_selected",
                phase: "before",
                capturedAt: "2026-06-20T12:00:00.000Z",
                achievementCount: mockAchievementStates().length,
                unlockedCount: 1,
                canRestoreUnlockTimes: false,
              },
              {
                filename: "mock-lock-after.json",
                path: "C:\\\\Users\\\\DemoUser\\\\AppData\\\\Roaming\\\\Repressurizer\\\\sam_backups\\\\1145360\\\\mock-lock-after.json",
                appId: Number(args?.appId ?? 0),
                action: "lock_selected",
                phase: "after",
                capturedAt: "2026-06-19T10:30:00.000Z",
                achievementCount: mockAchievementStates().length,
                unlockedCount: 0,
                canRestoreUnlockTimes: false,
              },
            ];
          case "open_sam_backup_dir":
            window.localStorage.setItem(
              "repressurizer-open-sam-backup-dir-app-id",
              String(args?.appId ?? 0),
            );
            return null;
          case "sam_achievement_action": {
            const delayMs = Number(
              window.localStorage.getItem(
                "repressurizer-sam-action-delay-ms",
              ) ?? 0,
            );
            if (delayMs > 0) {
              await new Promise((resolve) =>
                window.setTimeout(resolve, delayMs),
              );
            }
            const input = args?.input as {
              appId?: number;
              action?: string;
              achievementIds?: string[];
              backupPath?: string | null;
              allowUnverifiedPermissions?: boolean;
            };
            const action = input?.action ?? "unlock";
            window.localStorage.setItem(
              "repressurizer-last-sam-action",
              action,
            );
            window.localStorage.setItem(
              "repressurizer-last-sam-backup-path",
              String(input?.backupPath ?? ""),
            );
            window.localStorage.setItem(
              "repressurizer-last-sam-allow-unverified",
              String(input?.allowUnverifiedPermissions ?? false),
            );
            const requested = new Set(input?.achievementIds ?? []);
            const after = mockAchievementStates().map((achievement) => {
              const targeted =
                action === "unlock_all" ||
                action === "lock_all" ||
                requested.has(achievement.apiName);
              if (!targeted) return achievement;
              const achieved =
                action === "unlock" ||
                action === "unlock_selected" ||
                action === "unlock_all";
              return {
                ...achievement,
                achieved,
                unlockTime: achieved ? 1_777_777_777 : 0,
              };
            });
            const changed = after.filter((achievement) => {
              const before = mockAchievementStates().find(
                (state) => state.apiName === achievement.apiName,
              );
              return before?.achieved !== achievement.achieved;
            }).length;
            return {
              appId: Number(input?.appId ?? 0),
              action,
              changed,
              failed: [],
              diagnostics: [
                `action=${action}`,
                `target_count=${requested.size}`,
                "local_state_after_set=desired",
                "store_stats=true",
                "post_store_target_state=desired",
              ],
              beforeBackupPath:
                "C:\\\\Users\\\\DemoUser\\\\AppData\\\\Roaming\\\\Repressurizer\\\\sam_backups\\\\1145360\\\\mock-before.json",
              afterBackupPath:
                "C:\\\\Users\\\\DemoUser\\\\AppData\\\\Roaming\\\\Repressurizer\\\\sam_backups\\\\1145360\\\\mock-after.json",
              before: {
                version: 1,
                appId: Number(input?.appId ?? 0),
                action,
                phase: "before",
                capturedAt: "2026-06-20T12:00:00.000Z",
                canRestoreUnlockTimes: false,
                note: "Mock backup. Steamworks cannot restore original unlock timestamps.",
                achievements: mockAchievementStates(),
              },
              after: {
                version: 1,
                appId: Number(input?.appId ?? 0),
                action,
                phase: "after",
                capturedAt: "2026-06-20T12:00:01.000Z",
                canRestoreUnlockTimes: false,
                note: "Mock backup. Steamworks cannot restore original unlock timestamps.",
                achievements: after,
              },
              storeStats: changed > 0,
              unlockTimesRestorable: false,
              message: "Mock achievement action stored.",
            };
          }
          default:
            return null;
        }
      },
      transformCallback: () => 1,
      unregisterCallback: () => null,
      convertFileSrc: (path: string) => path,
    };

    (
      window as unknown as { __TAURI_INTERNALS__: typeof tauriInternals }
    ).__TAURI_INTERNALS__ = tauriInternals;
    (
      window as unknown as {
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => void };
      }
    ).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: () => {},
    };
  }, currentAppVersion);
}

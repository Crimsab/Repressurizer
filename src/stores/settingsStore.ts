import { enqueuePersistence, flushPersistence } from "../lib/persistenceQueue";
import { invalidateRuntime } from "../lib/runtimeGeneration";
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  AppTheme,
  AutomationPublishPayloadSettings,
  HltbTimeMode,
  LibraryRefreshCacheMode,
  ProxyProfile,
  ProxyRotationMode,
  ProxyType,
} from "../lib/types";
import { isHltbTimeMode } from "../lib/hltb";
import { normalizeCategoryColors } from "../lib/categoryColors";
import { DEFAULT_CATEGORY_CHIP_STYLE, normalizeCategoryChipStyle } from "../lib/categoryChipStyles";
import { DEFAULT_LIST_COLUMNS, normalizeListColumns } from "../lib/listColumns";
import { DEFAULT_DETAILS_CACHE_MAX_AGE_DAYS } from "../lib/detailsCache";
import {
  DEFAULT_HIDDEN_TOOLS,
  DEFAULT_PINNED_TOOLS,
  DEFAULT_TOOLBAR_ORDER,
  normalizeToolbarIds,
} from "../lib/toolbarTools";
import {
  DEFAULT_STORE_COUNTRY_CODE,
  currencyForStoreCountry,
  normalizeStoreCountryCode,
  storeCountryCodeForCurrency,
} from "../lib/steamRegions";

interface SettingsState extends Omit<AppSettings, "storeCountryCode"> {
  storeCountryCode: string;
  hydrateFromDisk: () => Promise<void>;
  setSettings: (settings: Partial<AppSettings>) => void;
  reset: () => void;
}

type NormalizedAppSettings = Omit<AppSettings, "storeCountryCode"> & { storeCountryCode: string };

function detectSystemLanguage(): string {
  if (typeof navigator === "undefined") return "en";
  return navigator.languages?.[0] ?? navigator.language ?? "en";
}

const defaults: NormalizedAppSettings = {
  steamPath: "",
  steamId3: "",
  steamId64: "",
  steamPersonaName: "",
  apiKey: "",
  ggDealsEnabled: false,
  ggDealsApiKey: "",
  setupComplete: false,
  showDynamicCategories: false,
  pinFavorites: true,
  accentColor: "",
  recentAccentColors: [],
  sidebarWidth: 224,
  theme: "dark",
  language: detectSystemLanguage(),
  categoryChipStyle: DEFAULT_CATEGORY_CHIP_STYLE,
  showSmartLists: true,
  showEmptyLists: false,
  showNowPlaying: true,
  showDiary: true,
  diaryFinishedPrompts: true,
  diaryRatingEmojis: ["😫", "😖", "😕", "😐", "🙂", "😊", "😄", "🤩", "🔥", "🏆"],
  showFilterBar: true,
  hideCollectionOnlyGames: false,
  showDetailHltb: true,
  showDetailMetacritic: true,
  showDetailPrice: true,
  toolbarToolOrder: DEFAULT_TOOLBAR_ORDER,
  toolbarPinnedToolIds: DEFAULT_PINNED_TOOLS,
  toolbarHiddenToolIds: DEFAULT_HIDDEN_TOOLS,
  toolbarVisibleCount: 6,
  listColumns: DEFAULT_LIST_COLUMNS,
  hltbConcurrency: 5,
  achievementsConcurrency: 5,
  steamDetailsDelayMs: 1200,
  detailsCacheMaxAgeDays: DEFAULT_DETAILS_CACHE_MAX_AGE_DAYS,
  steamRatingsDelayMs: 1200,
  steamRatingsCooldownMinutes: 5,
  hltbBatchDelayMs: 500,
  achievementsBatchDelayMs: 300,
  hltbTimeMode: "main_story",
  autoFetchDetailsOnRefresh: true,
  autoFetchHltbOnRefresh: true,
  libraryRefreshCacheMode: "full",
  proxySettings: {
    enabled: false,
    mode: "roundRobin",
    activeProfileId: "",
    scopes: {
      steamApi: true,
      steamStore: true,
      hltb: true,
      automation: false,
    },
    profiles: [],
  },
  steamToolsEnabled: false,
  steamToolsAchievementWritesEnabled: false,
  steamToolsCardFarmingEnabled: false,
  steamToolsMaxConcurrentIdleApps: 8,
  steamToolsMinPlaytimeMinutes: 180,
  currency: "EUR",
  storeCountryCode: DEFAULT_STORE_COUNTRY_CODE,
  onboardingComplete: false,
  categoryColors: {},
  minimizeToTray: false,
  trayCloseChoiceMade: false,
  startOnLogin: false,
  startOnLoginMode: "tray",
  desktopNotifications: true,
  checkUpdatesOnStartup: true,
  updateAutoCheckIntervalHours: 12,
  updateChannel: "stable",
  saleNotifyEnabled: false,
  saleNotifyThreshold: 50,
  saleAlertRules: {},
  saleNotifiedSales: {},
  autoRefreshLibraryEnabled: false,
  libraryAutoRefreshIntervalMinutes: 30,
  automationPublishEnabled: false,
  automationPublishUrl: "",
  automationPublishBearerToken: "",
  automationPublishIntervalHours: 24,
  automationPublishLastChecksum: "",
  automationPublishLastPublishedAt: "",
  automationPublishLastAttemptedAt: "",
  automationPublishLastStatus: "",
  automationPublishLastMessage: "",
  automationPublishLastHttpStatus: 0,
  automationPublishLogs: [],
  automationPublishPayload: {
    categoryMode: "all",
    categoryKeys: [],
    includeCollectionOnlyGames: true,
    requireDetails: false,
    requireHltb: false,
    minSteamHours: null,
    maxSteamHours: null,
    skipEmptyCollections: false,
    includeDetails: true,
    includeHltb: true,
    includeAchievements: true,
    includeWishlist: true,
    includeOwnership: true,
  },
  mcpEnabled: false,
  mcpPermissionMode: "readOnly",
  apiEnabled: false,
  apiPort: 47831,
  includeSteamFamilyNonGames: false,
};

const PROXY_TYPES: ProxyType[] = ["http", "https", "socks5"];
const PROXY_MODES: ProxyRotationMode[] = ["fixed", "roundRobin", "batch", "random"];
const LIBRARY_REFRESH_CACHE_MODES: LibraryRefreshCacheMode[] = ["none", "basic", "full"];

function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeProxyProfile(raw: Partial<ProxyProfile>, index: number): ProxyProfile {
  const type = PROXY_TYPES.includes(raw.type as ProxyType) ? raw.type as ProxyType : "http";
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id : `proxy-${index + 1}`,
    name: typeof raw.name === "string" ? raw.name : `Proxy ${index + 1}`,
    type,
    host: typeof raw.host === "string" ? raw.host : "",
    port: clampInteger(raw.port, 8080, 1, 65535),
    username: typeof raw.username === "string" ? raw.username : "",
    password: typeof raw.password === "string" ? raw.password : "",
    enabled: raw.enabled !== false,
    batchSize: clampInteger(raw.batchSize, 1, 1, 100),
    lastTestStatus: raw.lastTestStatus === "ok" || raw.lastTestStatus === "failed" ? raw.lastTestStatus : "",
    lastTestMessage: typeof raw.lastTestMessage === "string" ? raw.lastTestMessage : "",
    lastTestLatencyMs: clampInteger(raw.lastTestLatencyMs, 0, 0, Number.MAX_SAFE_INTEGER),
    lastTestAt: clampInteger(raw.lastTestAt, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function normalizeNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

function normalizeAutomationPublishPayload(raw: Partial<AutomationPublishPayloadSettings> | undefined): AutomationPublishPayloadSettings {
  const fallback = defaults.automationPublishPayload;
  return {
    categoryMode: raw?.categoryMode === "custom" ? "custom" : "all",
    categoryKeys: Array.isArray(raw?.categoryKeys)
      ? raw.categoryKeys.filter((key): key is string => typeof key === "string" && key.trim().length > 0)
      : fallback.categoryKeys,
    includeCollectionOnlyGames: raw?.includeCollectionOnlyGames !== false,
    requireDetails: raw?.requireDetails === true,
    requireHltb: raw?.requireHltb === true,
    minSteamHours: normalizeNullableNumber(raw?.minSteamHours),
    maxSteamHours: normalizeNullableNumber(raw?.maxSteamHours),
    skipEmptyCollections: raw?.skipEmptyCollections === true,
    includeDetails: raw?.includeDetails !== false,
    includeHltb: raw?.includeHltb !== false,
    includeAchievements: raw?.includeAchievements !== false,
    includeWishlist: raw?.includeWishlist !== false,
    includeOwnership: raw?.includeOwnership !== false,
  };
}

function normalizeLibraryRefreshCacheMode(raw: Partial<AppSettings>): LibraryRefreshCacheMode {
  if (LIBRARY_REFRESH_CACHE_MODES.includes(raw.libraryRefreshCacheMode as LibraryRefreshCacheMode)) {
    return raw.libraryRefreshCacheMode as LibraryRefreshCacheMode;
  }
  if (raw.autoFetchDetailsOnRefresh === false && raw.autoFetchHltbOnRefresh === false) return "none";
  return defaults.libraryRefreshCacheMode;
}

const SETTINGS_STORAGE_KEY = "repressurizer-settings";
const SETTINGS_DISK_SYNCED_KEY = "repressurizer-settings-disk-synced";

function isTauriDesktopRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function markSettingsDiskSynced(synced: boolean) {
  try {
    if (synced) localStorage.setItem(SETTINGS_DISK_SYNCED_KEY, "1");
    else localStorage.removeItem(SETTINGS_DISK_SYNCED_KEY);
  } catch {}
}

function wasSettingsDiskSynced(): boolean {
  try {
    return localStorage.getItem(SETTINGS_DISK_SYNCED_KEY) === "1";
  } catch {
    return false;
  }
}

function loadFromStorage(): NormalizedAppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) return normalizeSettings(JSON.parse(raw));
  } catch {}
  return defaults;
}

function normalizeSettings(raw: Partial<AppSettings>): NormalizedAppSettings {
  const storeCountryCode = normalizeStoreCountryCode(raw.storeCountryCode, raw.currency);
  const currency = currencyForStoreCountry(storeCountryCode);
  const proxySettings = raw.proxySettings ?? defaults.proxySettings;
  const proxyMode = PROXY_MODES.includes(proxySettings.mode as ProxyRotationMode)
    ? proxySettings.mode as ProxyRotationMode
    : defaults.proxySettings.mode;
  const usesLegacyToolbarDefaults =
    (raw.toolbarVisibleCount === 4 &&
      JSON.stringify(raw.toolbarPinnedToolIds) ===
        JSON.stringify(["inbox", "recommend", "storage", "time-machine"]) &&
      Array.isArray(raw.toolbarHiddenToolIds) &&
      raw.toolbarHiddenToolIds.length === 0) ||
    (raw.toolbarVisibleCount === 3 &&
      JSON.stringify(raw.toolbarPinnedToolIds) ===
        JSON.stringify(["inbox", "recommend", "storage"]) &&
      JSON.stringify(raw.toolbarHiddenToolIds) ===
        JSON.stringify(DEFAULT_HIDDEN_TOOLS));

  return {
    ...defaults,
    ...raw,
    currency,
    storeCountryCode,
    diaryRatingEmojis: Array.from({ length: 10 }, (_, index) => {
      const value = raw.diaryRatingEmojis?.[index];
      return typeof value === "string" && value.trim() ? Array.from(value.trim()).slice(0, 4).join("") : defaults.diaryRatingEmojis[index];
    }),
    hltbConcurrency: clampInteger(raw.hltbConcurrency, defaults.hltbConcurrency, 1, 10),
    achievementsConcurrency: clampInteger(raw.achievementsConcurrency, defaults.achievementsConcurrency, 1, 10),
    steamDetailsDelayMs: clampInteger(raw.steamDetailsDelayMs, defaults.steamDetailsDelayMs, 100, 30_000),
    detailsCacheMaxAgeDays: clampInteger(raw.detailsCacheMaxAgeDays, defaults.detailsCacheMaxAgeDays, 0, 3650),
    steamRatingsDelayMs: clampInteger(raw.steamRatingsDelayMs, defaults.steamRatingsDelayMs, 100, 30_000),
    steamRatingsCooldownMinutes: clampInteger(raw.steamRatingsCooldownMinutes, defaults.steamRatingsCooldownMinutes, 1, 60),
    hltbBatchDelayMs: clampInteger(raw.hltbBatchDelayMs, defaults.hltbBatchDelayMs, 100, 30_000),
    achievementsBatchDelayMs: clampInteger(raw.achievementsBatchDelayMs, defaults.achievementsBatchDelayMs, 100, 30_000),
    hltbTimeMode: isHltbTimeMode(raw.hltbTimeMode) ? raw.hltbTimeMode as HltbTimeMode : defaults.hltbTimeMode,
    libraryRefreshCacheMode: normalizeLibraryRefreshCacheMode(raw),
    categoryColors: normalizeCategoryColors(raw.categoryColors),
    categoryChipStyle: normalizeCategoryChipStyle(raw.categoryChipStyle),
    toolbarToolOrder: normalizeToolbarIds(raw.toolbarToolOrder, true),
    toolbarPinnedToolIds: normalizeToolbarIds(
      usesLegacyToolbarDefaults
        ? DEFAULT_PINNED_TOOLS
        : (raw.toolbarPinnedToolIds ?? DEFAULT_PINNED_TOOLS),
      false,
    ),
    toolbarHiddenToolIds: normalizeToolbarIds(
      usesLegacyToolbarDefaults
        ? DEFAULT_HIDDEN_TOOLS
        : (raw.toolbarHiddenToolIds ?? DEFAULT_HIDDEN_TOOLS),
      false,
    ),
    toolbarVisibleCount: usesLegacyToolbarDefaults
      ? defaults.toolbarVisibleCount
      : clampInteger(
          raw.toolbarVisibleCount,
          defaults.toolbarVisibleCount,
          0,
          8,
        ),
    listColumns: normalizeListColumns(raw.listColumns),
    updateChannel: raw.updateChannel === "beta" ? "beta" : "stable",
    saleNotifyEnabled: raw.saleNotifyEnabled === true,
    saleNotifyThreshold: clampInteger(raw.saleNotifyThreshold, defaults.saleNotifyThreshold, 10, 90),
    saleAlertRules: Object.fromEntries(
      Object.entries(raw.saleAlertRules && typeof raw.saleAlertRules === "object" ? raw.saleAlertRules : {})
        .filter(([key, rule]) => {
          if (!/^\d+$/.test(key) || !rule || typeof rule !== "object") return false;
          const candidate = rule as { mode?: unknown; value?: unknown };
          return (candidate.mode === "off" || candidate.mode === "percent" || candidate.mode === "price") && typeof candidate.value === "number";
        })
        .map(([key, rule]) => {
          const candidate = rule as { mode: "off" | "percent" | "price"; value: number };
          return [key, { mode: candidate.mode, value: Math.max(0, Math.floor(candidate.value)) }];
        })
        .slice(0, 5000),
    ),
    saleNotifiedSales: Object.fromEntries(
      Object.entries(raw.saleNotifiedSales && typeof raw.saleNotifiedSales === "object" ? raw.saleNotifiedSales : {})
        .filter(([, value]) => typeof value === "number")
        .slice(0, 5000),
    ),
    automationPublishPayload: normalizeAutomationPublishPayload(raw.automationPublishPayload),
    mcpPermissionMode: raw.mcpPermissionMode === "manageLibrary" || raw.mcpPermissionMode === "full"
      ? raw.mcpPermissionMode
      : defaults.mcpPermissionMode,
    apiEnabled: raw.apiEnabled === true,
    apiPort: clampInteger(raw.apiPort, defaults.apiPort, 1024, 65535),
    proxySettings: {
      ...defaults.proxySettings,
      ...proxySettings,
      mode: proxyMode,
      scopes: {
        ...defaults.proxySettings.scopes,
        ...proxySettings.scopes,
      },
      profiles: (proxySettings.profiles ?? []).map(normalizeProxyProfile),
    },
  };
}

let lastHttpPolicy = "";
function syncHttpPolicy(proxySettings: AppSettings["proxySettings"]) {
  const serialized = JSON.stringify(proxySettings);
  if (serialized === lastHttpPolicy) return;
  lastHttpPolicy = serialized;
  // Browser previews and documentation builds do not expose the Tauri bridge.
  // Skipping the native-only command there keeps the console actionable while
  // Tauri and the E2E bridge continue to receive the policy normally.
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  try {
    invoke("configure_http_policy", { settings: proxySettings }).catch((error) => {
      lastHttpPolicy = "";
      console.warn("[Settings] Failed to configure HTTP policy:", error);
    });
  } catch (error) {
    console.warn("[Settings] Failed to configure HTTP policy:", error);
  }
}

function saveToStorage(state: AppSettings) {
  const data = JSON.stringify(state);
  try { localStorage.setItem(SETTINGS_STORAGE_KEY, data); } catch {}
  void enqueuePersistence("settings.json", () => data,
    async (payload) => {
      await invoke("save_app_data", { key: "settings.json", data: payload });
      if (isTauriDesktopRuntime()) markSettingsDiskSynced(true);
    }).catch(() => {});
  syncHttpPolicy(state.proxySettings);
}

// Preset accent palettes — each has main, hover, muted
export const ACCENT_PRESETS = [
  { id: "emerald", label: "Emerald", accent: "#10b981", hover: "#34d399", muted: "#065f46" },
  { id: "blue",    label: "Blue",    accent: "#3b82f6", hover: "#60a5fa", muted: "#1e3a5f" },
  { id: "purple",  label: "Purple",  accent: "#8b5cf6", hover: "#a78bfa", muted: "#3b0764" },
  { id: "rose",    label: "Rose",    accent: "#f43f5e", hover: "#fb7185", muted: "#4c0519" },
  { id: "orange",  label: "Orange",  accent: "#f97316", hover: "#fb923c", muted: "#431407" },
  { id: "cyan",    label: "Cyan",    accent: "#06b6d4", hover: "#22d3ee", muted: "#083344" },
  { id: "yellow",  label: "Yellow",  accent: "#eab308", hover: "#facc15", muted: "#422006" },
] as const;

/** Apply an accent hex color to CSS custom properties at runtime */
export function applyAccentColor(hex: string) {
  const root = document.documentElement;
  if (!hex) {
    root.style.removeProperty("--color-repressurizer-accent");
    root.style.removeProperty("--color-repressurizer-accent-hover");
    root.style.removeProperty("--color-repressurizer-accent-muted");
    return;
  }
  const preset = ACCENT_PRESETS.find((p) => p.accent === hex);
  if (preset) {
    root.style.setProperty("--color-repressurizer-accent", preset.accent);
    root.style.setProperty("--color-repressurizer-accent-hover", preset.hover);
    root.style.setProperty("--color-repressurizer-accent-muted", preset.muted);
  } else {
    root.style.setProperty("--color-repressurizer-accent", hex);
    root.style.setProperty("--color-repressurizer-accent-hover", lightenHex(hex, 0.2));
    root.style.setProperty("--color-repressurizer-accent-muted", darkenHex(hex, 0.6));
  }
}

/** Apply theme class to document root */
export function applyTheme(theme: AppTheme) {
  const root = document.documentElement;
  root.classList.remove("theme-dark", "theme-dim", "theme-light");
  root.classList.add(`theme-${theme}`);
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function rgbToHex(r: number, g: number, b: number): string {
  return "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}

function lightenHex(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
}

function darkenHex(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * (1 - amount), g * (1 - amount), b * (1 - amount));
}

let settingsRevision = 0;
const initialSettings = loadFromStorage();

export const useSettingsStore = create<SettingsState>((set) => ({
  ...initialSettings,
  hydrateFromDisk: async () => {
    const revision = settingsRevision;
    try {
      await flushPersistence("settings.json");
      const raw = await invoke<string | null>("load_app_data", { key: "settings.json" });
      if (!raw) {
        // If settings.json was previously synced on desktop and is now missing
        // (e.g. user deleted AppData to reset config), clear stale WebView
        // localStorage instead of resurrecting deleted credentials.
        if (isTauriDesktopRuntime() && wasSettingsDiskSynced() && settingsRevision === revision) {
          markSettingsDiskSynced(false);
          try { localStorage.removeItem(SETTINGS_STORAGE_KEY); } catch {}
          invalidateRuntime();
          syncHttpPolicy(defaults.proxySettings);
          set(defaults);
        }
        return;
      }
      if (isTauriDesktopRuntime()) markSettingsDiskSynced(true);
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      set((state) => {
        if (settingsRevision !== revision) return state;
        const source = { ...state, ...parsed } as Partial<AppSettings>;
        // Settings written before regional pricing stored only a currency.
        // Prefer its deterministic legacy market when no country was saved.
        if (!Object.hasOwn(parsed, "storeCountryCode") && Object.hasOwn(parsed, "currency")) {
          source.storeCountryCode = storeCountryCodeForCurrency(parsed.currency);
        }
        const next = normalizeSettings(source);
        if (next.steamId64 !== state.steamId64 || next.steamId3 !== state.steamId3 || next.steamPath !== state.steamPath) invalidateRuntime();
        try { localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next)); } catch {}
        syncHttpPolicy(next.proxySettings);
        return next;
      });
    } catch {
      // Disk settings are a best-effort sync source for native background updates.
    }
  },
  setSettings: (settings) =>
    set((state) => {
      if (Object.entries(settings).every(([key, value]) => Object.is(state[key as keyof AppSettings], value))) return state;
      const source = { ...state, ...settings } as Partial<AppSettings>;
      // Keep callers that still set `currency` working during migration.
      if (!Object.hasOwn(settings, "storeCountryCode") && Object.hasOwn(settings, "currency")) {
        source.storeCountryCode = storeCountryCodeForCurrency(settings.currency);
      }
      const next = normalizeSettings(source);
      if (next.steamId64 !== state.steamId64 || next.steamId3 !== state.steamId3 || next.steamPath !== state.steamPath) invalidateRuntime();
      settingsRevision += 1;
      saveToStorage(next);
      return next;
    }),
  reset: () => {
    settingsRevision += 1;
    invalidateRuntime();
    saveToStorage(defaults);
    set(defaults);
  },
}));

syncHttpPolicy(initialSettings.proxySettings);

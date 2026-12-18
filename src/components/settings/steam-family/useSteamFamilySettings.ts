import { useEffect, useState } from "react";
import type { ClipboardEvent } from "react";
import { open } from "@tauri-apps/plugin-shell";
import { familyAppsToOwnedGames } from "../../../lib/familyLibrary";
import { useT } from "../../../lib/i18n";
import {
  clearSteamFamilyToken,
  extractStoreWebApiToken,
  familyAuthFailureStatus,
  STEAM_FAMILY_ACCOUNT_URL,
  isSteamFamilyTokenRefreshRecommended,
  loadSteamFamilyToken,
  saveSteamFamilyToken,
  type SteamFamilyTokenCache,
} from "../../../lib/steamFamilyToken";
import { fetchFamilyLibrary, type FamilyLibraryResult } from "../../../lib/tauri";
import { useFamilyStore } from "../../../stores/familyStore";
import { useGameStore } from "../../../stores/gameStore";
import { useSettingsStore } from "../../../stores/settingsStore";
import { useProviderHealthStore } from "../../../stores/providerHealthStore";
import { useLibraryInboxStore } from "../../../stores/libraryInboxStore";
import { runtimeGeneration } from "../../../lib/runtimeGeneration";

type SetTransientMessage = (message: string, ttlMs?: number) => void;

export interface SteamFamilySettingsController {
  accessToken: string;
  setAccessToken: (value: string) => void;
  tokenSavedAt: number | null;
  tokenValidatedAt: number | null;
  tokenRefreshRecommended: boolean;
  checking: boolean;
  result: FamilyLibraryResult | null;
  lastFetched: number | null;
  hasStoreToken: boolean;
  hasWebApiKey: boolean;
  includeNonGames: boolean;
  setIncludeNonGames: (value: boolean) => void;
  handleTokenPaste: (event: ClipboardEvent<HTMLInputElement>) => void;
  openTokenPage: () => Promise<void>;
  saveToken: () => Promise<void>;
  clearToken: () => Promise<void>;
  probe: () => Promise<void>;
  importDownload: (result: FamilyLibraryResult) => void;
  setMessage: SetTransientMessage;
}

function redactTail(value: string | null | undefined): string | null {
  if (!value) return null;
  return `***${value.slice(-4)}`;
}

export function useSteamFamilySettings(
  setMessage: SetTransientMessage
): SteamFamilySettingsController {
  const t = useT();
  const apiKey = useSettingsStore((state) => state.apiKey);
  const steamId64 = useSettingsStore((state) => state.steamId64);
  const includeNonGames = useSettingsStore(
    (state) => state.includeSteamFamilyNonGames ?? false
  );
  const setSettings = useSettingsStore((state) => state.setSettings);
  const mergeGames = useGameStore((state) => state.mergeGames);
  const lastFetched = useFamilyStore((state) => state.lastFetched);
  const [accessToken, setAccessToken] = useState("");
  const [tokenSavedAt, setTokenSavedAt] = useState<number | null>(null);
  const [tokenValidatedAt, setTokenValidatedAt] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<FamilyLibraryResult | null>(null);

  const applyTokenCache = (cache: SteamFamilyTokenCache) => {
    setAccessToken(cache.accessToken);
    setTokenSavedAt(cache.savedAt);
    setTokenValidatedAt(cache.lastValidatedAt);
  };

  useEffect(() => {
    let cancelled = false;
    loadSteamFamilyToken()
      .then((cache) => {
        if (cancelled || !cache) return;
        setAccessToken(cache.accessToken);
        setTokenSavedAt(cache.savedAt);
        setTokenValidatedAt(cache.lastValidatedAt);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTokenPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text");
    const token = extractStoreWebApiToken(pasted, steamId64);
    event.preventDefault();
    if (!token) {
      setMessage(t("settings.family.tokenRequired"));
      return;
    }
    setAccessToken(token);
    setMessage(token !== pasted.trim() ? t("settings.family.tokenExtracted") : "", 2000);
  };

  const saveToken = async () => {
    const token = extractStoreWebApiToken(accessToken, steamId64);
    if (!token) {
      setMessage(t("settings.family.tokenRequired"));
      return;
    }
    setAccessToken(token);
    try {
      const cache = await saveSteamFamilyToken(token, false);
      if (cache) {
        applyTokenCache(cache);
        setMessage(t("settings.family.tokenSaved"), 2000);
      }
    } catch (error) {
      setMessage(String(error));
    }
  };

  const clearToken = async () => {
    try {
      await clearSteamFamilyToken();
      setAccessToken("");
      setTokenSavedAt(null);
      setTokenValidatedAt(null);
      setMessage(t("settings.family.tokenCleared"), 2000);
    } catch (error) {
      setMessage(String(error));
    }
  };

  const openTokenPage = async () => {
    try {
      await open(STEAM_FAMILY_ACCOUNT_URL);
      setMessage(t("settings.family.tokenPageOpened"), 2000);
    } catch (error) {
      setMessage(t("settings.family.tokenPageFailed", { error: String(error) }));
    }
  };

  const applyFamilyResult = (familyResult: FamilyLibraryResult) => {
    const games = familyAppsToOwnedGames(familyResult.apps);
    setResult(familyResult);
    useFamilyStore.getState().setResult(familyResult);
    useProviderHealthStore.getState().record("steam-family", "success");
    useLibraryInboxStore.getState().observeFamily(games.map((game) => game.appid));
    useLibraryInboxStore.getState().observeProviderHealth(useProviderHealthStore.getState().providers);
    mergeGames(games);
  };

  const probe = async () => {
    setChecking(true);
    setResult(null);
    setMessage("");
    const normalizedAccessToken = extractStoreWebApiToken(accessToken, steamId64);
    if (normalizedAccessToken && normalizedAccessToken !== accessToken) {
      setAccessToken(normalizedAccessToken);
    }
    const startedAt = performance.now();
    const generation = runtimeGeneration();
    console.groupCollapsed("[Repressurizer] Steam Family probe");
    console.info("Starting Steam Family probe", {
      hasSavedWebApiKey: Boolean(apiKey),
      hasStoreWebApiToken: Boolean(normalizedAccessToken),
      includeNonGames,
      steamId64: redactTail(steamId64),
    });
    try {
      const familyResult = await fetchFamilyLibrary(
        apiKey,
        normalizedAccessToken || undefined,
        steamId64 || undefined,
        includeNonGames
      );
      if (generation !== runtimeGeneration()) return;
      console.info("Steam Family probe result", {
        authUsed: familyResult.auth_used,
        familyGroupId: redactTail(familyResult.family_groupid),
        ownerSteamId: redactTail(familyResult.owner_steamid),
        totalApps: familyResult.total_apps,
        ownedApps: familyResult.owned_apps,
        sharedApps: familyResult.shared_apps,
        excludedApps: familyResult.excluded_apps,
        nonGameApps: familyResult.non_game_apps,
        playtimeEntries: familyResult.playtime_entries,
        playtimeUnavailable: Boolean(familyResult.playtime_unavailable_reason),
        durationMs: Math.round(performance.now() - startedAt),
      });
      applyFamilyResult(familyResult);
      if (familyResult.auth_used === "access_token" && normalizedAccessToken) {
        const cache = await saveSteamFamilyToken(normalizedAccessToken, true);
        if (generation !== runtimeGeneration()) return;
        if (cache) applyTokenCache(cache);
      }
      setMessage(t("settings.family.loaded", { auth: familyResult.auth_used }));
    } catch (error) {
      if (generation !== runtimeGeneration()) return;
      useProviderHealthStore.getState().recordError("steam-family", error);
      useLibraryInboxStore.getState().observeProviderHealth(useProviderHealthStore.getState().providers);
      console.error("Steam Family probe failed", {
        error: String(error),
        durationMs: Math.round(performance.now() - startedAt),
      });
      const status = familyAuthFailureStatus(error);
      setMessage(
        status
          ? t(normalizedAccessToken ? "settings.family.expiredHint" : "onboarding.family.apiRejected", { status })
          : t("settings.family.failed", { error: String(error) }),
      );
    } finally {
      console.groupEnd();
      setChecking(false);
    }
  };

  return {
    accessToken,
    setAccessToken,
    tokenSavedAt,
    tokenValidatedAt,
    tokenRefreshRecommended:
      tokenSavedAt != null &&
      isSteamFamilyTokenRefreshRecommended({
        savedAt: tokenSavedAt,
        lastValidatedAt: tokenValidatedAt,
      }),
    checking,
    result,
    lastFetched,
    hasStoreToken: Boolean(extractStoreWebApiToken(accessToken, steamId64)),
    hasWebApiKey: Boolean(apiKey),
    includeNonGames,
    setIncludeNonGames: (value) => setSettings({ includeSteamFamilyNonGames: value }),
    handleTokenPaste,
    openTokenPage,
    saveToken,
    clearToken,
    probe,
    importDownload: (download) => {
      applyFamilyResult(download);
      setMessage(t("settings.family.imported"));
    },
    setMessage,
  };
}

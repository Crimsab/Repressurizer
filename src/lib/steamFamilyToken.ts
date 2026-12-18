import { loadAppData, saveAppData } from "./tauri";

const STORAGE_KEY = "steam_family_token.json";
export const STEAM_FAMILY_ACCOUNT_URL = "https://store.steampowered.com/account/familymanagement";
export const STEAM_FAMILY_TOKEN_REFRESH_REMINDER_MS = 7 * 24 * 60 * 60 * 1000;

export interface SteamFamilyTokenCache {
  accessToken: string;
  savedAt: number;
  lastValidatedAt: number | null;
}

function normalizeToken(value: unknown): string {
  if (typeof value !== "string") return "";
  const token = value.trim();
  // Accept a bare token, never a URL, cookie, HTML page or arbitrary JSON.
  return /^[A-Za-z0-9._~-]+$/.test(token) ? token : "";
}

export function extractStoreWebApiToken(input: string, account?: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";

  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed === "string") return normalizeToken(parsed);
    const steamId = parsed?.data?.steamid ?? parsed?.steamid;
    if (parsed?.logged_in === false || (account && steamId != null && steamId !== account)) return "";
    return normalizeToken(parsed?.data?.webapi_token ?? parsed?.webapi_token);
  } catch {
    const fragment = trimmed.match(/^"webapi_token"\s*:\s*"([^"]+)"[,]?$/);
    return normalizeToken(fragment?.[1] ?? trimmed);
  }
}

export function familyAuthFailureStatus(error: unknown): string | undefined {
  return String(error).match(/\bstatus (401|403)\b/i)?.[1];
}

export function isSteamFamilyTokenRefreshRecommended(
  cache: Pick<SteamFamilyTokenCache, "savedAt" | "lastValidatedAt">,
  now = Date.now()
): boolean {
  const referenceTime = cache.lastValidatedAt ?? cache.savedAt;
  return (
    !Number.isFinite(referenceTime) ||
    referenceTime <= 0 ||
    now - referenceTime >= STEAM_FAMILY_TOKEN_REFRESH_REMINDER_MS
  );
}

export async function loadSteamFamilyToken(): Promise<SteamFamilyTokenCache | null> {
  const raw = await loadAppData(STORAGE_KEY);
  if (!raw?.trim()) return null;

  try {
    const parsed = JSON.parse(raw);
    const accessToken = extractStoreWebApiToken(String(parsed.accessToken ?? ""));
    if (!accessToken) return null;
    return {
      accessToken,
      savedAt: Number(parsed.savedAt ?? Date.now()),
      lastValidatedAt:
        parsed.lastValidatedAt == null ? null : Number(parsed.lastValidatedAt),
    };
  } catch {
    const accessToken = extractStoreWebApiToken(raw);
    return accessToken
      ? { accessToken, savedAt: Date.now(), lastValidatedAt: null }
      : null;
  }
}

export async function saveSteamFamilyToken(
  accessToken: string,
  validated: boolean
): Promise<SteamFamilyTokenCache | null> {
  const token = extractStoreWebApiToken(accessToken);
  if (!token) return null;

  const now = Date.now();
  const cache: SteamFamilyTokenCache = {
    accessToken: token,
    savedAt: now,
    lastValidatedAt: validated ? now : null,
  };
  await saveAppData(STORAGE_KEY, JSON.stringify(cache));
  return cache;
}

export async function clearSteamFamilyToken(): Promise<void> {
  await saveAppData(STORAGE_KEY, "");
}

import { MAX_FAIL_RUNS } from "./fetchGuards";
import { detailsPriceNeedsCurrencyRefresh } from "./prices";
import type { GameDetails } from "./types";

export const DETAILS_CACHE_SCHEMA_VERSION = 2;
export const DEFAULT_DETAILS_CACHE_MAX_AGE_DAYS = 30;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

function maxAgeMs(maxAgeDays: number): number | null {
  const days = Number(maxAgeDays);
  if (!Number.isFinite(days) || days <= 0) return null;
  return days * MS_PER_DAY;
}

export function isDetailsCacheCurrent(detail: GameDetails | undefined): boolean {
  return !!detail && detail.cache_schema === DETAILS_CACHE_SCHEMA_VERSION;
}

export function detailsCacheNeedsRefresh(
  detail: GameDetails | undefined,
  maxAgeDays = DEFAULT_DETAILS_CACHE_MAX_AGE_DAYS,
  now = Date.now()
): boolean {
  if (!detail || detail.cache_schema !== DETAILS_CACHE_SCHEMA_VERSION) return true;

  const ttlMs = maxAgeMs(maxAgeDays);
  if (ttlMs == null) return false;

  const fetchedAt = Number(detail.fetched_at ?? 0);
  if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return true;
  return now - fetchedAt > ttlMs;
}

// IDs with the high bit set are local shortcuts, without a Steam Store page.
export function isSteamDetailId(appId: number) {
  return Number.isSafeInteger(appId) && appId > 0 && appId < 0x80000000;
}

interface DetailRefreshPolicy {
  detailsMaxAgeDays: number;
  ignoredDetailFails?: Record<number, number>;
  currency?: string;
  storeCountryCode?: string;
  forceDetails?: boolean;
}

/** One reason per game. Inbox checks omit the region because prices alone
 * don't make Store metadata stale. A full detail request also updates prices. */
export function detailRefreshReason(
  appId: number,
  detail: GameDetails | undefined,
  policy: DetailRefreshPolicy,
  now = Date.now(),
) {
  if (!isSteamDetailId(appId)) return null;
  const reason = !detail ? "missing"
    : detailsCacheNeedsRefresh(detail, policy.detailsMaxAgeDays, now) ? "stale"
    : policy.forceDetails ? "forced"
    : policy.currency && detailsPriceNeedsCurrencyRefresh(detail, policy.currency, policy.storeCountryCode) ? "price"
    : null;
  if (reason && (policy.ignoredDetailFails?.[appId] ?? 0) >= MAX_FAIL_RUNS) return "ignored";
  return reason;
}

export function planDetailRefresh(
  appIds: readonly number[],
  details: Record<number, GameDetails>,
  policy: DetailRefreshPolicy,
  now = Date.now(),
) {
  const detailIds: number[] = [];
  const priceOnlyIds: number[] = [];
  let staleCount = 0;
  let ignoredCount = 0;
  for (const id of appIds) {
    const reason = detailRefreshReason(id, details[id], policy, now);
    if (!reason) continue;
    if (reason === "ignored") {
      ignoredCount++;
      continue;
    }
    detailIds.push(id);
    if (reason === "stale") staleCount++;
    if (reason === "price") priceOnlyIds.push(id);
  }
  return { detailIds, priceOnlyIds, staleCount, ignoredCount };
}

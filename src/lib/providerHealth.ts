export type MetadataProvider =
  | "steam-library"
  | "steam-details"
  | "steam-reviews"
  | "steam-achievements"
  | "steam-family"
  | "steam-release-dates"
  | "hltb"
  | "storage";

export type ProviderOutcome =
  | "success"
  | "missing"
  | "private"
  | "unavailable"
  | "rate-limited"
  | "auth"
  | "transient-error";

export interface ProviderHealthRecord {
  provider: MetadataProvider;
  lastAttemptAt: number;
  lastSuccessAt: number | null;
  lastOutcome: ProviderOutcome;
  consecutiveFailures: number;
  successCount: number;
  missingCount: number;
  failureCount: number;
}

export type ProviderDataState =
  | "fresh"
  | "stale"
  | "missing"
  | "private"
  | "unavailable"
  | "rate-limited"
  | "error"
  | "unknown";

export function classifyProviderError(error: unknown): ProviderOutcome {
  const message = String(error).toLowerCase();
  if (/\b429\b|rate[- ]limit|too many requests/.test(message)) return "rate-limited";
  if (/steam web api/.test(message) && /\b(401|403)\b/.test(message)) return "auth";
  if (/\b5\d\d\b|temporarily unavailable|timed? out|timeout/.test(message)) return "transient-error";
  if (message.includes("private") || message.includes("profile is not public")) return "private";
  if (
    message.includes("not found") ||
    message.includes("no achievements") ||
    message.includes("unavailable")
  ) {
    return "unavailable";
  }
  return "transient-error";
}

export function recordProviderObservation(
  current: ProviderHealthRecord | undefined,
  provider: MetadataProvider,
  outcome: ProviderOutcome,
  observedAt = Date.now(),
): ProviderHealthRecord {
  const success = outcome === "success";
  const missing = outcome === "missing";
  const failure = !success && !missing;
  return {
    provider,
    lastAttemptAt: observedAt,
    lastSuccessAt: success ? observedAt : current?.lastSuccessAt ?? null,
    lastOutcome: outcome,
    consecutiveFailures: !failure ? 0 : current?.lastOutcome === outcome ? current.consecutiveFailures + 1 : 1,
    successCount: (current?.successCount ?? 0) + (success ? 1 : 0),
    missingCount: (current?.missingCount ?? 0) + (missing ? 1 : 0),
    failureCount: (current?.failureCount ?? 0) + (failure ? 1 : 0),
  };
}

export function providerDataState(
  record: ProviderHealthRecord | undefined,
  maxAgeMs: number,
  now = Date.now(),
): ProviderDataState {
  if (!record) return "unknown";
  if (record.lastOutcome === "missing") return "missing";
  if (record.lastOutcome === "private") return "private";
  if (record.lastOutcome === "unavailable") return "unavailable";
  if (record.lastOutcome === "rate-limited") return "rate-limited";
  if (record.lastOutcome === "transient-error" || record.lastOutcome === "auth") return "error";
  return now - record.lastAttemptAt > Math.max(0, maxAgeMs) ? "stale" : "fresh";
}

export function stableEventId(parts: Array<string | number | boolean | null | undefined>): string {
  const input = parts.map((part) => String(part ?? "")).join("\u001f");
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `evt_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function providerRefreshAllowed(record: ProviderHealthRecord | undefined, now = Date.now()): { allowed: boolean; retryAt: number | null } {
  if (!record || !["rate-limited", "transient-error"].includes(record.lastOutcome)) return { allowed: true, retryAt: null };
  const base = record.lastOutcome === "rate-limited" ? 5 * 60_000 : 30_000; const wait = Math.min(60 * 60_000, base * 2 ** Math.min(6, Math.max(0, record.consecutiveFailures - 1))); const retryAt = record.lastAttemptAt + wait;
  return { allowed: now >= retryAt, retryAt };
}

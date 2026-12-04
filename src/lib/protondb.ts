import type { ProtonDbSummary } from "./tauri";

export type ProtonDbTier = ProtonDbSummary["tier"];

export const PROTONDB_TIERS: readonly ProtonDbTier[] = [
  "native",
  "platinum",
  "gold",
  "silver",
  "bronze",
  "borked",
  "pending",
] as const;

export const PROTONDB_TIER_RANK: Record<ProtonDbTier, number> = {
  native: 6,
  platinum: 5,
  gold: 4,
  silver: 3,
  bronze: 2,
  borked: 1,
  pending: 0,
};

export function normalizeProtonDbTier(value: string | null | undefined): ProtonDbTier | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if ((PROTONDB_TIERS as readonly string[]).includes(normalized)) {
    return normalized as ProtonDbTier;
  }
  return null;
}

export function protonDbTierLabel(tier: ProtonDbTier): string {
  switch (tier) {
    case "native":
      return "Native";
    case "platinum":
      return "Platinum";
    case "gold":
      return "Gold";
    case "silver":
      return "Silver";
    case "bronze":
      return "Bronze";
    case "borked":
      return "Borked";
    case "pending":
      return "Pending";
  }
}

export function protonDbBadgeClasses(tier: ProtonDbTier): string {
  switch (tier) {
    case "native":
      return "border-emerald-400/35 bg-emerald-500/15 text-emerald-300";
    case "platinum":
      return "border-sky-300/35 bg-sky-400/15 text-sky-200";
    case "gold":
      return "border-amber-400/35 bg-amber-400/15 text-amber-300";
    case "silver":
      return "border-zinc-400/35 bg-zinc-400/15 text-zinc-200";
    case "bronze":
      return "border-orange-500/35 bg-orange-500/15 text-orange-300";
    case "borked":
      return "border-red-500/35 bg-red-500/15 text-red-300";
    case "pending":
      return "border-repressurizer-border bg-repressurizer-bg text-repressurizer-text-faint";
  }
}

export function matchesProtonDbFilter(
  summary: ProtonDbSummary | undefined,
  target: { tier: ProtonDbTier; atLeast: boolean },
): boolean {
  if (!summary) return false;
  const currentRank = PROTONDB_TIER_RANK[summary.tier] ?? 0;
  const targetRank = PROTONDB_TIER_RANK[target.tier] ?? 0;
  if (target.atLeast) {
    return currentRank > 0 && currentRank >= targetRank;
  }
  return summary.tier === target.tier;
}

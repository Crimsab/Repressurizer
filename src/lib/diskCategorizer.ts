import type { CategorizeResult } from "./tauri";
import type { OwnedGame, SteamCollection, StorageInstall, StorageInventory } from "./types";

export interface DiskConfig {
  prefix: string;
  libraryPath: string;
  minMB: number;
  maxMB: number;
}

export const DEFAULT_DISK_CONFIG: DiskConfig = {
  prefix: "(Steam) ",
  libraryPath: "",
  minMB: 0,
  maxMB: 0,
};

// Use the same units as Storage Planner.
export const MB = 1024 ** 2;

export function diskConfigError(config: DiskConfig, inventory: StorageInventory) {
  if (![config.minMB, config.maxMB].every(n => Number.isSafeInteger(n) && n >= 0)
    || (config.maxMB && config.maxMB <= config.minMB)) return "auto.disk.range";
  if (!inventory.libraries.some(lib => !config.libraryPath || lib.path === config.libraryPath)) {
    return "auto.disk.unavailable";
  }
  return null;
}

function sizeRange({ minMB, maxMB }: DiskConfig): string {
  if (minMB && maxMB) return ` · ${minMB}–<${maxMB} MB`;
  if (minMB) return ` · ≥${minMB} MB`;
  if (maxMB) return ` · <${maxMB} MB`;
  return "";
}

// Steam reports "/" for every Unix library. Keep names distinct without
// uploading absolute paths to Steam collections or exported preview diffs.
export function diskLabels(inventory: StorageInventory) {
  const counts = new Map<string, number>();
  for (const { drive } of inventory.libraries) counts.set(drive, (counts.get(drive) ?? 0) + 1);
  const labels = new Map<string, string>();
  for (const { path, drive } of inventory.libraries) {
    if (/^[A-Za-z]:$/.test(drive) && counts.get(drive) === 1) {
      labels.set(path, drive);
    } else {
      let hash = 0;
      for (const char of path) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
      const base = path.split(/[\\/]/).filter(Boolean).at(-1) || "Steam";
      labels.set(path, `${base} · ${hash.toString(36)}`);
    }
  }
  return labels;
}

export function diskGroups(
  config: DiskConfig,
  inventory: StorageInventory,
  games: Record<number, OwnedGame>,
) {
  const labels = diskLabels(inventory);
  const groups = new Map<string, { name: string; installs: StorageInstall[]; bytes: number; partial: boolean }>();
  for (const [path, label] of labels) {
    if (config.libraryPath && config.libraryPath !== path) continue;
    const name = `${config.prefix}${label}${sizeRange(config)}`.trim();
    groups.set(path, { name, installs: [], bytes: 0, partial: false });
  }
  const observed = new Set<number>();
  const uncertain = new Set<number>();
  for (const install of inventory.installs) {
    const { appid, libraryPath, totalBytes, scanTruncated } = install;
    if (!games[appid] || !labels.has(libraryPath)) continue;
    observed.add(appid);
    const group = groups.get(libraryPath);
    if (!group) continue;
    if (config.maxMB && totalBytes >= config.maxMB * MB) continue;
    const belowMin = totalBytes < config.minMB * MB;
    if (scanTruncated && (belowMin || config.maxMB)) {
      uncertain.add(appid);
      continue;
    }
    if (belowMin) continue;
    group.installs.push(install);
    group.bytes += totalBytes;
    group.partial ||= scanTruncated;
  }
  // An app seen on a different drive can be removed from its old drive.
  // Never infer an uninstall from a missing/unreadable manifest.
  for (const id of uncertain) observed.delete(id);
  return { groups: [...groups.values()], processed: [...observed], uncertain: uncertain.size };
}

export function categorizeByDisk(
  config: DiskConfig,
  inventory: StorageInventory,
  games: Record<number, OwnedGame>,
  collections: SteamCollection[],
): CategorizeResult {
  const { groups, processed } = diskGroups(config, inventory, games);
  const existing = new Set(collections.map(c => c.name.trim().toLocaleLowerCase()));
  const matched = new Set<number>();
  const assignments = new Map<string, number[]>();
  for (const { name, installs } of groups) {
    if (!installs.length && !existing.has(name.toLocaleLowerCase())) continue;
    const ids = new Set(installs.map(i => i.appid));
    for (const id of ids) matched.add(id);
    assignments.set(name, [...ids].sort((a, b) => a - b));
  }
  return {
    assignments: Object.fromEntries(assignments),
    games_processed: processed.length,
    games_categorized: matched.size,
    processed_app_ids: processed,
  };
}

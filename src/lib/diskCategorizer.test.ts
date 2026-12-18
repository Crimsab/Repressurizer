import { describe, expect, it } from "vitest";
import { applyAutoCategorizeAssignments } from "./autoCategorizeApply";
import { categorizeByDisk, DEFAULT_DISK_CONFIG as config, diskConfigError, diskGroups, diskLabels, MB } from "./diskCategorizer";
import type { OwnedGame, SteamCollection, StorageInstall, StorageInventory } from "./types";
import { normalizeLoadedState } from "../stores/autoCategorizeStore";

const games = Object.fromEntries([1, 2, 3, 4].map(appid => [appid, { appid } as OwnedGame]));
const libraries = ["C:", "D:"].map(drive => ({ drive, path: drive + "\\Steam", freeBytes: 0, totalBytes: 0 }));
function install(appid: number, disk: number, mb: number, scanTruncated = false): StorageInstall {
  return {
    appid, libraryPath: libraries[disk].path, installPath: "", totalBytes: mb * MB,
    gameBytes: mb * MB, workshopBytes: 0, shaderCacheBytes: 0, compatdataBytes: 0, scannedAt: 1, scanTruncated,
  };
}
const inventory: StorageInventory = {
  libraries, installs: [install(1, 0, 100), install(2, 1, 200), install(1, 1, 150), install(99, 0, 100)],
};

describe("Size on disk", () => {
  it("counts a game once but measures each installation on its own drive", () => {
    const result = categorizeByDisk(config, inventory, games, []);
    expect(result.assignments).toEqual({ "(Steam) C:": [1], "(Steam) D:": [1, 2] });
    expect(result.games_categorized).toBe(2);
    expect(diskGroups(config, inventory, games).groups.map(g => g.bytes / MB)).toEqual([100, 350]);
  });

  it("persists one library and filters exact byte totals with an exclusive upper limit", () => {
    const range = { ...config, minMB: 150, maxMB: 200, libraryPath: libraries[1].path };
    const result = categorizeByDisk(range, inventory, games, []);
    expect(Object.values(result.assignments)).toEqual([[1]]);
    const state = normalizeLoadedState(JSON.parse(JSON.stringify({
      lastType: "disk", diskConfig: range, presets: [{ type: "disk", config: range }],
    })));
    expect(state.lastType).toBe("disk");
    expect(state.diskConfig).toEqual(range);
    expect(state.presets[0].config).toEqual(range);
    expect(diskConfigError({ ...range, minMB: 200 }, inventory)).toBe("auto.disk.range");
    expect(diskConfigError({ ...range, libraryPath: "offline" }, inventory)).toBe("auto.disk.unavailable");
  });

  it("clears moved games from a now empty drive while preserving unobserved games", () => {
    const old = [{ name: "(Steam) C:", added: [1, 3] } as SteamCollection];
    const result = categorizeByDisk(config, { libraries, installs: [install(1, 1, 500)] }, games, old);
    const next = applyAutoCategorizeAssignments(old, result.assignments, 1, { processedAppIds: result.processed_app_ids });
    expect(next.map(c => c.added)).toEqual([[3], [1]]);
  });

  it("never removes uncertain matches after a truncated scan", () => {
    const partial = { libraries, installs: [install(1, 0, 30, true), install(2, 1, 150, true), install(3, 0, 300, true)] };
    const lower = { ...config, minMB: 100 };
    const result = categorizeByDisk(lower, partial, games, []);
    expect(result.processed_app_ids).toEqual([2, 3]);
    expect(result.games_categorized).toBe(2);
    const bounded = categorizeByDisk({ ...lower, maxMB: 200 }, partial, games, []);
    expect(bounded.processed_app_ids).toEqual([3]);
    expect(bounded.games_categorized).toBe(0);
  });

  it("keeps labels distinct and stable for Unix libraries with identical folder names", () => {
    const unix = { libraries: libraries.map(lib => ({ ...lib, drive: "/", path: "/mnt/" + lib.drive + "/Steam" })), installs: [] };
    const labels = diskLabels(unix);
    expect(new Set(labels.values()).size).toBe(2);
    expect([...labels.values()].join(" ")).not.toContain("/mnt/");
    expect(diskLabels({ ...unix, libraries: unix.libraries.reverse() })).toEqual(labels);
  });
});

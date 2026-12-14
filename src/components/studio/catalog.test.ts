import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameDetails, OwnedGame } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { useCustomArtworkStore } from "../../stores/customArtworkStore";
import { preview, stage, undoStage } from "./arrangeChanges";
import { byRelease, collectionIds, findDlc, gamesWithoutDlcData, moveEntry, ordered, replaceEntry, suggestGroups, type Group } from "./catalogModel";
import { applyArt, exportArt, previewArt, previewSessionArt, reverseArt } from "./catalogArtwork";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => false }));

const game = (appid: number, name: string, is_collection_only = false): OwnedGame =>
  ({ appid, name, playtime_forever: 0, img_icon_url: null, rtime_last_played: 0, is_collection_only });
const library = { 1: game(1, "Orbit™"), 2: game(2, "Orbit II"), 3: game(3, "Orbit II: Deluxe Edition"),
  4: game(4, "Orbit III", true), 5: game(5, "Orbit - DLC"), 6: game(6, "Orbit 3 Demo"),
  7: game(7, "Orbit Riders"), 8: game(8, "Orbit Riders Forever") };
const group: Group = { ...suggestGroups(library, "series")[0], preferred: "2" };

describe("catalog groups", () => {
  it("keeps numbers in edition keys and rejects demos, DLC, placeholders and arbitrary shared words", () => {
    expect(suggestGroups(library, "series").map(g => g.name)).toEqual(["Orbit"]);
    expect(group.entries.map(e => e.id)).toEqual([1, 2, 3]);
    const editions = suggestGroups(library, "editions");
    expect(editions).toHaveLength(1);
    expect(editions[0].entries.map(e => e.id)).toEqual([2, 3]);
    expect(suggestGroups({ 1: game(1, "Orbit"), 2: game(2, "Orbit (Remastered)") }, "series")).toEqual([]);
  });

  it("distinguishes subtitles, Arabic numbers and remastered versions", () => {
    const games = { 1: game(1, "Skyfall: Origins"), 2: game(2, "Skyfall 2"), 3: game(3, "Skyfall 2 – Remastered") };
    expect(suggestGroups(games, "series")[0].entries).toHaveLength(3);
    expect(suggestGroups(games, "editions")[0].entries.map(e => e.id)).toEqual([2, 3]);
  });

  it("sorts by the best date, keeps unknowns last and edits each order separately", () => {
    const entries = byRelease(group.entries, {
      1: { release_date: "2020" } as GameDetails,
      2: { release_date: "2024", store_release_date: "15 Aug, 2019" } as GameDetails,
    });
    expect(entries.map(e => e.id)).toEqual([2, 1, 3]);
    const story = moveEntry(group, "story", 2, 1);
    const changed = moveEntry(story, "release", 0, 1);
    expect(ordered(changed, "release").map(e => e.id)).toEqual([2, 1, 3]);
    expect(ordered(changed, "story").map(e => e.id)).toEqual([1, 3, 2]);
    expect(replaceEntry(changed, "2")).toMatchObject({ story: ["1", "3"], preferred: undefined });
  });

  it("links a manual title without changing either order or duplicating a game", () => {
    const manual = { ...group, entries: [...group.entries, { name: "Missing", key: "manual" }],
      story: ["manual", "2", "3", "1"] };
    expect(replaceEntry(manual, "manual", group.entries[0])).toBe(manual);
    const linked = replaceEntry(manual, "manual", { key: "10", id: 10, name: "Found" });
    expect(linked.story).toEqual(["10", "2", "3", "1"]);
    expect(linked.entries[3].id).toBe(10);
  });

  it("stages only current library IDs, preserves pending edits and guards stale undo", () => {
    const mixed = { ...group, entries: [...group.entries, { key: "missing", name: "Orbit IV" },
      { key: "4", id: 4, name: "Orbit III" }, { key: "9", id: 9, name: "Removed" }] };
    expect(collectionIds(mixed, library, true)).toEqual([2]);
    const ids = collectionIds(mixed, library, false);
    expect(ids).toEqual([1, 2, 3]);
    const store = useCategoryStore.getState();
    store.setCollections([]);
    store.addCategory("Other");
    const review = preview({ kind: "create", name: "Orbit", ids })!;
    const after = stage(review)!;
    expect(after.collections[1].added).toEqual(ids);
    expect(preview({ kind: "create", name: " ORBIT ", ids })).toBeNull();
    undoStage(after);
    expect(useCategoryStore.getState().collections.map(c => c.name)).toEqual(["Other"]);
    expect(useCategoryStore.getState().dirty).toBe(true);
    store.addCategory("Another");
    expect(stage(review)).toBeNull();
    undoStage(after);
    expect(useCategoryStore.getState().collections).toHaveLength(2);
  });
});

describe("DLC evidence", () => {
  it("preserves uncertainty and recomputes membership when the library or app index changes", () => {
    const index = { 12: { name: "Orbit - New DLC" } };
    expect(findDlc({}, {}, {}, index)).toEqual([]);
    const rows = findDlc(library, {}, {}, index);
    expect(rows.some(row => row.id === 12)).toBe(true);
    expect(findDlc(library, {}, {}, {}).some(row => row.id === 12)).toBe(false);
    const missing = gamesWithoutDlcData(library, { 1: { name: "Orbit", categories: [], dlc: [] } }, rows);
    expect(missing.map(game => game.appid)).toEqual([2, 3, 6, 7, 8]);
  });

  it("never infers ownership from index matches, collection references or a parent game's DLC list", () => {
    const apps = { ...library, 9: game(9, "Orbit - New DLC", true) };
    const rows = findDlc(apps, { 1: { name: "Orbit", categories: [], dlc: [5, 15, 16, 0] } }, {
      16: { name: "Shared", app_type: 32, is_family_shared: true, is_owned_by_current_user: false, exclude_reason: 0 },
      17: { name: "Bonus", app_type: 32, is_family_shared: false, is_owned_by_current_user: true, exclude_reason: 0 },
    }, { 10: { name: "Orbit - Gold DLC" }, 11: { name: "Other - DLC" } });
    expect(rows.map(r => r.id).sort((a,b) => a - b)).toEqual([5, 9, 10, 15, 16, 17]);
    expect(rows.find(r => r.id === 5)).toMatchObject({ ownership: "owned", evidence: "metadata" });
    expect(rows.find(r => r.id === 16)?.ownership).toBe("shared");
    expect(rows.find(r => r.id === 17)?.ownership).toBe("owned");
    expect(rows.filter(r => r.ownership === "unknown").map(r => r.id).sort((a,b) => a - b)).toEqual([9, 10, 15]);
    expect(rows.find(r => r.id === 10)).toMatchObject({ base: "Orbit™", evidence: "title" });
    expect(findDlc({ 1: library[1] }, {}, {}, {})).toEqual([]);
  });
});

describe("artwork import", () => {
  const a = "https://images.example/a.png";
  const b = "https://images.example/b.jpg";
  beforeEach(() => {
    invoke.mockClear();
    useCustomArtworkStore.setState({ overrides: { 1: { capsuleUrl: b, updatedAt: 1 } }, hydrated: true });
  });

  it("keeps the standalone demo in memory with no native writes", () => {
    useCustomArtworkStore.setState({ overrides: {}, hydrated: false });
    const { changes } = previewArt("1 | " + a, library, {});
    expect(previewSessionArt(changes)).toBe("saved");
    expect(useCustomArtworkStore.getState().overrides[1].headerUrl).toBe(a);
    expect(previewSessionArt(changes)).toBe("stale");
    expect(previewSessionArt(reverseArt(changes))).toBe("saved");
    expect(useCustomArtworkStore.getState().overrides).toEqual({});
    expect(invoke).not.toHaveBeenCalled();
  });

  it("resolves exact IDs and unique names, preserves omitted fields and flushes once per batch", async () => {
    const { changes, issues } = previewArt("1 | " + a + "\nOrbit II\t" + b, library, useCustomArtworkStore.getState().overrides);
    expect(issues).toEqual([]);
    expect(invoke).not.toHaveBeenCalled();
    expect(await applyArt(changes)).toBe("saved");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(useCustomArtworkStore.getState().overrides[1]).toMatchObject({ headerUrl: a, capsuleUrl: b });
    expect(await applyArt(reverseArt(changes))).toBe("saved");
    expect(useCustomArtworkStore.getState().overrides[2]).toBeUndefined();
    expect(useCustomArtworkStore.getState().overrides[1].headerUrl).toBeUndefined();
    expect(useCustomArtworkStore.getState().overrides[1].capsuleUrl).toBe(b);
  });

  it("reports invalid schemes, repeated IDs, unknown and ambiguous names before applying", () => {
    const games = { ...library, 9: game(9, "orbit") };
    const result = previewArt(["Orbit | " + a, "1 | " + b, "1 | " + a, "100 | " + a,
      "2 | http://images.example/", "3 | javascript:alert(1)", "4 | https://user:pass@example.org"].join("\n"), games, {});
    expect(result.issues.map(i => i.issue)).toEqual(["ambiguous", "duplicate", "missing", "url", "url", "url"]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("restores both URL fields for backed up IDs without clearing unrelated games", async () => {
    const snapshot = exportArt({ 1: { headerUrl: b }, 12: { capsuleUrl: a } });
    const restore = previewArt(snapshot, library, useCustomArtworkStore.getState().overrides);
    expect(restore.issues).toEqual([]);
    expect(await applyArt(restore.changes)).toBe("saved");
    expect(useCustomArtworkStore.getState().overrides[1].capsuleUrl).toBeUndefined();
    expect(useCustomArtworkStore.getState().overrides[12].capsuleUrl).toBe(a);
    expect(previewArt(snapshot, library, useCustomArtworkStore.getState().overrides).changes).toEqual([]);
    expect(previewArt('{"images":[]}', library, {}).issues).toHaveLength(1);
  });

  it("rejects stale reviews and rolls back a failed save through the actual store", async () => {
    expect(await applyArt(previewArt("1 | " + a, library, {}).changes)).toBe("stale");
    const { changes } = previewArt("2 | " + b, library, {});
    invoke.mockRejectedValueOnce(new Error("storage unavailable"));
    expect(await applyArt(changes)).toBe("reverted");
    expect(useCustomArtworkStore.getState().overrides[2]).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCollectionSnapshot, createTimelineEvent } from "../../lib/collectionTimeMachine";
import { invalidateRuntime } from "../../lib/runtimeGeneration";
import type { SteamCollection } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { useCollectionTimeMachineStore } from "../../stores/collectionTimeMachineStore";
import { useDiaryStore, type DiaryRevision } from "../../stores/diaryStore";
import { useNotesStore } from "../../stores/notesStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { collectionOptions, diaryOptions, localChange, timelinePairs } from "./historyRestore";
import { History } from "./History";
import { localKey, useLocal } from "./useLocal";

vi.mock("../../lib/tauri", () => ({
  saveAppData: vi.fn(async () => {}), createDiaryBackup: vi.fn(async () => {}),
}));
const old: SteamCollection = { key: "key", id: "a", name: "Old", added: [1, 2], removed: [],
  is_deleted: false, is_dynamic: false, timestamp: 1 };
const next = { ...old, name: "New", added: [2, 3] };
const live = { ...next, added: [2, 3, 5] };
const snapshot = (collections: SteamCollection[]) => createCollectionSnapshot({
  collections, steamAccountId: "alice", steamLibraryPath: "path", deviceId: "test",
});
function pair(left: SteamCollection[], right: SteamCollection[]) {
  const before = snapshot(left), after = snapshot(right);
  return { before, after, event: createTimelineEvent({ before, after, origin: "manual", occurredAt: 12345 })! };
}
const change = pair([old], [next]);
const revision: DiaryRevision = { id: "r", target: "page", targetId: "p", markdown: "<b>Past</b>", title: "Before", createdAt: 23456 };
const page = { id: "p", title: "Now", markdown: "Current", scope: "selected" as const, appIds: [9], createdAt: 1, updatedAt: 2 };
const memory = new Map<string, string>();
const store = useCategoryStore.getState;
beforeEach(() => {
  vi.useFakeTimers();
  memory.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value),
  });
  useSettingsStore.setState({ steamId64: "alice", steamPath: "path" });
  store().setCollections([live]);
  useDiaryStore.setState({ hydrated: true, pages: [page], revisions: [revision] });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Time Machine draft restore", () => {
  it("isolates accounts, paths and snapshot pairs", () => {
    const snapshots = [change.before, change.after];
    expect(timelinePairs("alice", "path", [change.event], snapshots)).toHaveLength(1);
    expect(timelinePairs("bob", "path", [change.event], snapshots)).toEqual([]);
    expect(timelinePairs("alice", "other", [change.event], snapshots)).toEqual([]);
    expect(timelinePairs("alice", "path", [change.event], [snapshots[0], { ...snapshots[1], steamAccountId: "bob" }])).toEqual([]);
  });

  it("previews a delta without writing, applies only that delta and undoes exactly once", () => {
    const options = collectionOptions(change, String, false);
    expect(options[0]).toMatchObject({ from: "New", to: "Old" });
    expect(options[1].to).toContain("+ 1 (#1)");
    expect(options[2].to).toContain("− 3 (#3)");
    expect(store().dirty).toBe(false);
    const undo = options[2].apply()!;
    expect(store().collections).toEqual([{ ...live, added: [2, 5] }]);
    expect(store()._saved).toEqual([live]);
    expect(store().dirty).toBe(true);
    expect(undo()).toBe(true);
    expect(store().collections).toEqual([live]);
    expect(undo()).toBe(false);
  });

  it("can undo creation only if the entire new collection still matches", () => {
    const created = pair([], [next]);
    expect(collectionOptions(created, String, false)).toEqual([]);
    store().setCollections([next]);
    const undo = collectionOptions(created, String, false)[0].apply()!;
    expect(store().collections).toEqual([]);
    expect(undo()).toBe(true);
    expect(store().collections).toEqual([next]);
    expect(collectionOptions({ ...created, after: { ...created.after, steamAccountId: "bob" } }, String, false)).toEqual([]);
  });

  it("recreates a deleted collection without replacing another collection", () => {
    const deleted = pair([old], []);
    expect(collectionOptions(deleted, String, false)).toEqual([]);
    const unrelated = { ...live, id: "other", key: "other" };
    store().setCollections([unrelated]);
    expect(collectionOptions(deleted, String, false)[0].apply()).toBeTypeOf("function");
    expect(store().collections).toEqual([unrelated, old]);
  });

  it("rejects ambiguous, dynamic and malformed collections", () => {
    expect(collectionOptions(pair([old, old], [next]), String, true)).toEqual([]);
    expect(collectionOptions(pair([{ ...old, added: [-1] }], [next]), String, true)).toEqual([]);
    store().setCollections([{ ...live, is_dynamic: true }]);
    expect(collectionOptions(change, String, true)).toEqual([]);
  });

  it("rejects stale previews and does not undo a subsequent edit", () => {
    const [option] = collectionOptions(change, String, true);
    store().markClean();
    expect(option.apply()).toBeNull();
    const undo = collectionOptions(change, String, true)[0].apply()!;
    store().addGameToCategory("key", 77);
    expect(undo()).toBe(false);
    expect(store().collections[0].added).toContain(77);
    const [stale] = collectionOptions(change, String, true);
    invalidateRuntime();
    expect(stale.apply()).toBeNull();
  });
});

describe("Diary revisions", () => {
  it("restores text separately from the page title and scope, and keeps a revision", () => {
    const options = diaryOptions("alice", revision, false);
    expect(options.map(o => o.label)).toEqual(["Title", "Text"]);
    const undo = options[1].apply()!;
    expect(useDiaryStore.getState().pages[0]).toMatchObject({ title: "Now", markdown: revision.markdown, appIds: [9] });
    expect(useDiaryStore.getState().revisions[0].markdown).toBe("Current");
    expect(options[0].apply()).toBeNull();
    expect(undo()).toBe(true);
    expect(useDiaryStore.getState().pages[0].markdown).toBe("Current");
  });

  it("protects later overview edits and rejects mismatched game ids", () => {
    const note = { ...revision, target: "overview" as const, targetId: "overview:9", appId: 9 };
    const mismatch = { ...note, appId: 10 };
    useDiaryStore.setState({ revisions: [note, mismatch] });
    useNotesStore.setState({ notes: { 9: "Before" } });
    expect(diaryOptions("alice", mismatch, true)).toEqual([]);
    const undo = diaryOptions("alice", note, true)[0].apply()!;
    expect(useNotesStore.getState().getNote(9)).toBe(note.markdown);
    useNotesStore.getState().setNote(9, "Later");
    expect(undo()).toBe(false);
    expect(useNotesStore.getState().getNote(9)).toBe("Later");
  });
});

describe("Local history", () => {
  const key = localKey("alice", "queue");
  const raw = JSON.stringify({ value: [1, 2], previous: [2] });
  const read = () => localChange("alice", "queue", raw, "Queue", String, false)!;
  it("timestamps new changes without inventing timestamps for legacy data", () => {
    function Test() {
      const [, setQueue] = useLocal<number[]>("alice", "queue", []);
      setQueue([1]);
      return null;
    }
    renderToStaticMarkup(createElement(Test));
    expect(JSON.parse(memory.get(key)!).changedAt).toBe(Date.now());
    expect(read().at).toBe(0);
  });

  it("swaps only the reviewed bytes, validates both versions and restores original undo data", () => {
    memory.set(key, raw);
    const undo = read().option.apply()!;
    expect(JSON.parse(memory.get(key)!)).toMatchObject({ value: [2], previous: [1, 2] });
    expect(undo()).toBe(true);
    expect(memory.get(key)).toBe(raw);
    const option = read().option;
    memory.set(key, "changed");
    expect(option.apply()).toBeNull();
    expect(localChange("alice", "queue", '{"value":[],"previous":[0]}', "", String, true)).toBeNull();
    expect(localChange("alice", "agenda", raw, "", String, true)).toBeNull();
  });

  it("rejects account switches and failed storage writes without losing the previous version", () => {
    memory.set(key, raw);
    const option = read().option;
    useSettingsStore.setState({ steamId64: "bob" });
    expect(option.apply()).toBeNull();
    useSettingsStore.setState({ steamId64: "alice" });
    vi.stubGlobal("localStorage", { getItem: () => raw, setItem: () => { throw new Error("quota"); } });
    expect(read().option.apply()).toBeNull();
    expect(memory.get(key)).toBe(raw);
  });

  it("orders sources by date, escapes diary text and limits the feed to this account", () => {
    // React server rendering uses Zustand's initial snapshots. Seed only this render.
    const time = useCollectionTimeMachineStore.getInitialState();
    const diary = useDiaryStore.getInitialState();
    const settings = useSettingsStore.getInitialState();
    const originals = [{ ...time }, { ...diary }, { ...settings }];
    Object.assign(time, { snapshots: [change.before, change.after], events: [change.event] });
    Object.assign(diary, { revisions: [revision], pages: [page] });
    Object.assign(settings, { steamPath: "path", steamId64: "alice" });
    memory.set(key, raw);
    const render = (account: string, it: boolean) => renderToStaticMarkup(createElement(History,
      { account, it, demo: false, onGame: vi.fn(), onPlay: vi.fn() }));
    try {
      const html = render("alice", true);
      expect(html).toContain("&lt;b&gt;Past&lt;/b&gt;");
      expect(html).toContain("Modifica manuale");
      expect(html.indexOf("Past")).toBeLessThan(html.indexOf("Modifica manuale"));
      expect(html.indexOf("Modifica manuale")).toBeLessThan(html.indexOf("Coda di gioco"));
      expect(render("bob", false)).not.toMatch(/Play queue|Manual change|Past/);
    } finally {
      [time, diary, settings].forEach((state, index) => Object.assign(state, originals[index]));
    }
  });
});

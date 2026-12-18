import { recordProviderObservation, type ProviderHealthRecord } from "../lib/providerHealth";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/tauri", () => ({ loadAppData: vi.fn(async () => null), saveAppData: vi.fn(async () => undefined) }));

import { useLibraryInboxStore } from "./libraryInboxStore";
import type { LibraryInboxEvent } from "../lib/libraryInbox";

function event(id: string): LibraryInboxEvent {
  return { id, kind: "games-added", category: "library", importance: "important", occurredAt: 1, lastObservedAt: 1, source: "Steam", confidence: "high", recommendedAction: "review", status: "unread", snoozedUntil: null, appIds: [1], count: 1 };
}

describe("libraryInboxStore", () => {
  beforeEach(() => useLibraryInboxStore.setState({ events: [event("one"), event("two")], history: [], disabledCategories: [], snapshot: null, hydrated: true }));

  it("records bulk transitions and can undo them", () => {
    useLibraryInboxStore.getState().transition(["one", "two"], "reviewed");
    expect(useLibraryInboxStore.getState().events.every((item) => item.status === "reviewed")).toBe(true);
    expect(useLibraryInboxStore.getState().undoLastAction()).toBe(true);
    expect(useLibraryInboxStore.getState().events.every((item) => item.status === "unread")).toBe(true);
  });

  it("shrinks saved metadata cards, preserves their status and retires resolved cards and their undo history", () => {
    const store = useLibraryInboxStore.getState();
    const game = { appid: 1, name: "One", playtime_forever: 0, img_icon_url: null, rtime_last_played: 0 };
    const input = {
      games: { 1: game, 2: { ...game, appid: 2 } }, steamLibraryAppIds: [1, 2], installedAppIds: null,
      familyAppIds: [], familyObservedAt: null, collections: [], details: {}, detailsMaxAgeDays: 30,
      hltbData: {}, hltbTimeMode: "main_story" as const, statuses: {}, diaryEntries: {},
    };
    store.observe(input);
    const metadata = () => useLibraryInboxStore.getState().events.find(item => item.kind === "metadata-missing");
    const id = metadata()!.id;
    store.transition([id, "one"], "reviewed");
    const snapshot = useLibraryInboxStore.getState().snapshot;
    store.reconcileMetadata({ ...input, ignoredDetailFails: { 2: 3 } });
    expect(metadata()).toMatchObject({ appIds: [1], count: 1, status: "reviewed" });
    expect(useLibraryInboxStore.getState().snapshot).toBe(snapshot);
    const unchanged = useLibraryInboxStore.getState().events;
    store.reconcileMetadata(input);
    expect(useLibraryInboxStore.getState().events).toBe(unchanged);
    store.reconcileMetadata({ ...input, ignoredDetailFails: { 1: 3, 2: 3 } });
    expect(metadata()).toBeUndefined();
    expect(useLibraryInboxStore.getState().history[0].eventIds).toEqual(["one"]);
    store.observe(input);
    expect(metadata()?.status).toBe("unread");
    store.observe({ ...input, ignoredDetailFails: { 1: 3, 2: 3 } });
    expect(metadata()).toBeUndefined();
    expect(useLibraryInboxStore.getState().events.some(row => row.id === "two")).toBe(true);
  });

  it("deduplicates observations using stable event identifiers", () => {
    const input = {
      games: { 1: { appid: 1, name: "One", playtime_forever: 0, img_icon_url: null, rtime_last_played: 0 } },
      steamLibraryAppIds: [1], installedAppIds: [1], familyAppIds: [], familyObservedAt: null,
      collections: [], details: {}, detailsMaxAgeDays: 30, hltbData: {}, hltbTimeMode: "main_story" as const,
      statuses: {}, diaryEntries: {}, observedAt: 10,
    };
    useLibraryInboxStore.setState({ events: [], snapshot: null });
    useLibraryInboxStore.getState().observe(input);
    useLibraryInboxStore.getState().observe({ ...input, observedAt: 20 });
    const ids = useLibraryInboxStore.getState().events.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("reopens a stable aggregate only when its contents materially change", () => {
    const input = {
      games: { 1: { appid: 1, name: "One", playtime_forever: 0, img_icon_url: null, rtime_last_played: 0 } },
      steamLibraryAppIds: [1], installedAppIds: [1], familyAppIds: [], familyObservedAt: null,
      collections: [], details: {}, detailsMaxAgeDays: 30, hltbData: {}, hltbTimeMode: "main_story" as const,
      statuses: {}, diaryEntries: {}, observedAt: 10,
    };
    useLibraryInboxStore.setState({ events: [], snapshot: null });
    useLibraryInboxStore.getState().observe(input);
    const metadataId = useLibraryInboxStore.getState().events.find((item) => item.kind === "metadata-missing")!.id;
    useLibraryInboxStore.getState().transition([metadataId], "reviewed");
    useLibraryInboxStore.getState().observe({ ...input, observedAt: 20 });
    expect(useLibraryInboxStore.getState().events.find((item) => item.id === metadataId)?.status).toBe("reviewed");

    useLibraryInboxStore.getState().observe({
      ...input,
      observedAt: 30,
      games: { ...input.games, 2: { appid: 2, name: "Two", playtime_forever: 0, img_icon_url: null, rtime_last_played: 0 } },
      steamLibraryAppIds: [1, 2],
    });
    expect(useLibraryInboxStore.getState().events.find((item) => item.id === metadataId)?.status).toBe("unread");
  });
});

describe("provider warnings (issue #127)", () => {
  const provider = "steam-achievements" as const;
  const store = useLibraryInboxStore.getState();
  const events = () => useLibraryInboxStore.getState().events;
  const observe = (record: ProviderHealthRecord) => store.observeProviderHealth({ [provider]: record });
  const failure = recordProviderObservation(undefined, provider, "transient-error", 1_000);
  const outage = recordProviderObservation(failure, provider, "transient-error", 2_000);
  beforeEach(() => useLibraryInboxStore.setState({
    events: [], history: [], disabledCategories: [], snapshot: null, hydrated: true,
  }));

  it("keeps a single transient miss or an unsupported game out of the provider inbox", () => {
    observe(failure);
    expect(events()).toEqual([]);
    observe(recordProviderObservation(failure, provider, "unavailable", 3_000));
    expect(events()).toEqual([]);
  });

  it("uses the time of the failed request, not the next unrelated library refresh", () => {
    observe(outage);
    expect(events()).toMatchObject([{ occurredAt: 2_000, lastObservedAt: 2_000 }]);
    const original = events();
    observe(outage);
    expect(events()).toBe(original);
  });

  it("clears legacy warnings after a successful sync and preserves unrelated rows", () => {
    const other = event("other");
    const legacy = { ...other, id: "legacy", kind: "provider-error" as const, category: "provider" as const,
      provider, context: "transient-error", lastObservedAt: Date.now() };
    useLibraryInboxStore.setState({ events: [legacy, other] });
    observe(recordProviderObservation(outage, provider, "success", 3_000));
    expect(events()).toEqual([other]);
    expect(store.unreadCount()).toBe(1);
    observe(recordProviderObservation(outage, provider, "rate-limited", 4_000));
    expect(events()[0].context).toBe("rate-limited");
    observe(recordProviderObservation(outage, provider, "missing", 5_000));
    expect(events()).toEqual([other]);
  });

  it("keeps a reviewed warning quiet, replaces superseded warnings and reopens after recovery", () => {
    observe(outage);
    store.transition([events()[0].id], "reviewed");
    observe(recordProviderObservation(outage, provider, "transient-error", 3_000));
    expect(store.unreadCount()).toBe(0);
    observe(recordProviderObservation(outage, provider, "rate-limited", 4_000));
    expect(events()).toMatchObject([{context:"rate-limited",status:"unread"}]);
    observe(recordProviderObservation(outage, provider, "success", 5_000));
    observe(recordProviderObservation(outage, provider, "transient-error", 6_000));
    expect(events()).toMatchObject([{context:"transient-error",status:"unread"}]);
    store.undoLastAction();
    expect(events()[0].status).toBe("unread");
  });
});

describe("legacy provider card timestamps", () => {
  it.each(["reviewed", "snoozed"] as const)("repairs both timestamps on a %s card without reopening it", status => {
    const store = useLibraryInboxStore.getState();
    const provider = "steam-achievements";
    const failed = recordProviderObservation(undefined, provider, "rate-limited", 2000);
    useLibraryInboxStore.setState({ events: [], disabledCategories: [], history: [], hydrated: true });
    store.observeProviderHealth({ [provider]: failed });
    const [row] = useLibraryInboxStore.getState().events;
    const snoozedUntil = status === "snoozed" ? Date.now() + 60_000 : null;
    for (const lastObservedAt of [10000, 2000]) {
      useLibraryInboxStore.setState({ events: [{...row, status, snoozedUntil, occurredAt: 10000, lastObservedAt}] });
      store.observeProviderHealth({ [provider]: failed });
      expect(useLibraryInboxStore.getState().events).toMatchObject([
        { id: row.id, occurredAt: 2000, lastObservedAt: 2000, status, snoozedUntil },
      ]);
      expect(store.unreadCount()).toBe(0);
    }
  });
});

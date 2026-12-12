import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { flushPersistence } from "../lib/persistenceQueue";
import { useFailedGamesStore } from "./failedGamesStore";
import { parseHltbIgnored, useHltbIgnoredStore } from "./hltbIgnoredStore";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  useFailedGamesStore.setState({ fails: {} });
  useHltbIgnoredStore.setState({ fails: {} });
});

it("clears imported game failures in one snapshot per provider, preserving unrelated retries", async () => {
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem });
  const fails = { 10: 1, 20: 2, 30: 3 };
  useFailedGamesStore.setState({ fails });
  useHltbIgnoredStore.setState({ fails });
  useFailedGamesStore.getState().resetFailure([10, 30, 30, 99]);
  useHltbIgnoredStore.getState().resetGame([10, 20, 99]);
  await flushPersistence();
  expect(fails).toEqual({ 10: 1, 20: 2, 30: 3 });
  expect(useFailedGamesStore.getState().fails).toEqual({ 20: 2 });
  expect(useHltbIgnoredStore.getState().fails).toEqual({ 30: 3 });
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(parseHltbIgnored(setItem.mock.calls[0][1])).toEqual({ 30: 3 });
  expect(invoke).toHaveBeenCalledWith("save_failed_cache", { data: '{"20":2}' });
  expect(invoke).toHaveBeenCalledWith("save_app_data", { key: "hltb_ignored.json", data: setItem.mock.calls[0][1] });
  useFailedGamesStore.getState().resetFailure(20);
  useHltbIgnoredStore.getState().resetGame(30);
  await flushPersistence();
  expect(useFailedGamesStore.getState().fails).toEqual({});
  expect(useHltbIgnoredStore.getState().fails).toEqual({});
});

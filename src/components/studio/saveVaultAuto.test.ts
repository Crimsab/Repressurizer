import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { startSaveBackups, wakeSaveBackups, watchSaveBackups } from "./saveVaultAuto";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("automatic save backup worker", () => {
  const call = vi.mocked(invoke);
  const cleanup: Array<() => void> = [];
  beforeEach(() => {
    vi.useFakeTimers();
    call.mockReset();
  });
  afterEach(() => {
    for (const stop of cleanup.splice(0)) stop();
    vi.useRealTimers();
  });

  it("sleeps with no active grants and wakes on opt-in without sending a filesystem path", async () => {
    call.mockResolvedValueOnce(null).mockResolvedValueOnce({ game: 42, state: "waiting" });
    cleanup.push(startSaveBackups("owner", true));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(call).toHaveBeenCalledExactlyOnceWith("save_vault", {
      account: "owner", game: 0, request: { action: "tick" }, session: null, it: true,
    });
    wakeSaveBackups();
    await vi.advanceTimersByTimeAsync(0);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("never overlaps calls, coalesces wakeups and reports just the affected game", async () => {
    let finish!: (value: unknown) => void;
    const update = vi.fn();
    call.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ game: 0, state: "idle" }).mockResolvedValueOnce(null);
    cleanup.push(watchSaveBackups(update), startSaveBackups("owner", false));
    await vi.advanceTimersByTimeAsync(1);
    wakeSaveBackups();
    wakeSaveBackups();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(call).toHaveBeenCalledOnce();
    finish({ game: 42, state: "saved" });
    await vi.advanceTimersByTimeAsync(1);
    expect(call).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledExactlyOnceWith("owner", { game: 42, state: "saved" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(call).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("backs off on a busy vault and ignores an old account's late reply", async () => {
    const update = vi.fn();
    let finish!: (value: unknown) => void;
    call.mockRejectedValueOnce("busy").mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const stop = startSaveBackups("old", false);
    cleanup.push(watchSaveBackups(update), stop);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(call).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(call).toHaveBeenCalledTimes(2);
    stop();
    finish({ game: 1, state: "saved" });
    wakeSaveBackups();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(update).not.toHaveBeenCalled();
    expect(call).toHaveBeenCalledTimes(2);
  });
});

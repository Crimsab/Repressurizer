import { expect, it, vi } from "vitest";
import { useProviderHealthStore } from "./providerHealthStore";
import { recordProviderObservation } from "../lib/providerHealth";
import { loadAppData } from "../lib/tauri";

vi.mock("../lib/tauri", () => ({ loadAppData: vi.fn(), saveAppData: vi.fn(async () => {}) }));

it("keeps live results if an older startup read finishes after the library refresh", async () => {
  let finish!: (value: string) => void;
  vi.mocked(loadAppData).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const store = useProviderHealthStore.getState();
  const first = store.hydrate();
  const second = store.hydrate();
  store.record("steam-achievements", "success", 42, 300);
  const failed = recordProviderObservation(undefined, "steam-achievements", "transient-error", 200);
  finish(
    JSON.stringify({
      version: 1,
      providers: { "steam-achievements": failed },
      games: { "steam-achievements": { 42: failed, 43: failed } },
    }),
  );
  await Promise.all([first, second]);
  const state = useProviderHealthStore.getState();
  expect(loadAppData).toHaveBeenCalledOnce();
  expect(state.providers["steam-achievements"]?.lastOutcome).toBe("success");
  expect(state.games["steam-achievements"]?.[42].lastOutcome).toBe("success");
  expect(state.games["steam-achievements"]?.[43].lastOutcome).toBe("transient-error");
});

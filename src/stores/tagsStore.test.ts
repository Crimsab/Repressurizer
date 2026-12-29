import { afterEach, beforeEach, expect, it, vi } from "vitest";

const saveAppData = vi.fn((_key: string, _data: string) => Promise.resolve());
vi.mock("../lib/tauri", () => ({ saveAppData, loadAppData: vi.fn(() => Promise.resolve(null)) }));

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
  vi.resetModules();
  saveAppData.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

it("adds tags to many games with one save and undoes only what it added", async () => {
  const { useTagsStore } = await import("./tagsStore");
  useTagsStore.setState({ tags: { 1: ["mine"] } });
  const additions = Object.fromEntries(Array.from({ length: 5000 }, (_, index) => [index + 1, ["rpg", "co-op"]]));

  useTagsStore.getState().addTagsToGames(additions);
  expect(saveAppData).toHaveBeenCalledTimes(1);
  expect(useTagsStore.getState().tags[1]).toEqual(["mine", "rpg", "co-op"]);
  expect(useTagsStore.getState().tags[5000]).toEqual(["rpg", "co-op"]);

  useTagsStore.getState().addTag(2, "later");
  useTagsStore.getState().removeTagsFromGames(additions);
  expect(useTagsStore.getState().tags).toEqual({ 1: ["mine"], 2: ["later"] });
});

import { describe, expect, it } from "vitest";
import { hasLabelPrefix, planCollectionTags, taggableCollections, tagFromCollectionName } from "./collectionTags";
import type { OwnedGame, SteamCollection } from "./types";

const collection = (name: string, added: number[], patch: Partial<SteamCollection> = {}): SteamCollection => ({
  id: name, key: `user-collections.${name}`, name, added, removed: [], timestamp: 0, is_deleted: false, is_dynamic: false, ...patch,
});
const games = Object.fromEntries([1, 2, 3].map((appid) => [appid, { appid, name: `Game ${appid}` } as OwnedGame]));

describe("tagFromCollectionName", () => {
  it("matches the format of typed tags and removes a label prefix on request", () => {
    expect(tagFromCollectionName(" (Tag) Souls-like ", true)).toBe("souls-like");
    expect(tagFromCollectionName(" (Tag) Souls-like ", false)).toBe("(tag) souls-like");
    expect(tagFromCollectionName("Co-op (local)", true)).toBe("co-op (local)");
    expect(tagFromCollectionName("(Favorites)", true)).toBe("(favorites)");
  });

  it("detects removable prefixes only", () => {
    expect(["(Tag) RPG", "RPG", "(Favorites)"].map(hasLabelPrefix)).toEqual([true, false, false]);
  });
});

describe("planCollectionTags", () => {
  it("adds each missing tag once and ignores games outside the library", () => {
    const plan = planCollectionTags(
      [collection("(Tag) RPG", [1, 2, 99]), collection("rpg", [2, 3]), collection("Co-op", [1])],
      games,
      { 1: ["RPG", "mine"] },
      true,
    );
    expect(plan).toEqual({ 1: ["co-op"], 2: ["rpg"], 3: ["rpg"] });
  });

  it("returns nothing when every tag already exists", () => {
    expect(planCollectionTags([collection("RPG", [1])], games, { 1: ["rpg"] }, true)).toEqual({});
  });
});

it("offers only collections with a fixed list of games", () => {
  const offered = taggableCollections([
    collection("RPG", [1]), collection("Dynamic", [], { is_dynamic: true }),
    collection("Hidden", [2], { id: "hidden" }), collection("Gone", [3], { is_deleted: true }),
  ]);
  expect(offered.map((item) => item.name)).toEqual(["RPG"]);
});

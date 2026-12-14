import { describe, expect, it, vi } from "vitest";
import type { GameDetails, OwnedGame, SteamCollection } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { breakdown, confidence, defaults, filterSuggestions, inspectCollections, inspectTitles, noFeedback, suggest } from "./arrange";
import { assignments, cleanFeedback, correct, defaultRule, readRule, simulate } from "./arrangeRules";
import { preview, stage, undoStage } from "./arrangeChanges";

vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: { getState: () => ({ steamPath: "test", steamId3: "1", steamId64: "2" }) },
}));

function collection(key: string, ...added: number[]): SteamCollection {
  return { key, id: key, name: key, added, removed: [], timestamp: 0, is_deleted: false, is_dynamic: false };
}

function game(appid: number, name = "Title " + appid): OwnedGame {
  return { appid, name, playtime_forever: 0, img_icon_url: null, rtime_last_played: 0 };
}

const games = Object.fromEntries([1, 2, 3, 4, 5, 6].map(id => [id, game(id)]));
const tags = {
  1: ["rhythm"], 2: ["punk"], 3: ["Rhythm", "PUNK"], 4: ["rhythm"], 5: ["punk"], 6: ["folk"],
};
const rhythm = collection("Rhythm", 1);
const punk = collection("Punk", 2);

describe("AutoCat corrections", () => {
  it("uses explicit positive examples once and never learns from staging a preview", () => {
    const feedback = correct(noFeedback, 3, "positive");
    const result = suggest(games, {}, tags, rhythm, defaults, feedback);
    expect(result.examples).toBe(2);
    expect(result.suggestions.find(s => s.id === 5)).toMatchObject({ score: 50 });
    expect(result.suggestions.find(s => s.id === 3)?.confirmed).toBe(true);
    expect(suggest(games, {}, tags, collection("Rhythm", 1, 3), defaults, feedback).examples).toBe(2);
    expect(rhythm.added).toEqual([1]);
    expect(correct(feedback, 3)).toEqual(noFeedback);
    expect(feedback.positive).toEqual([3]);
  });

  it("blocks exclusions, penalizes shared evidence only and selects the strongest adjusted term", () => {
    const source = collection("Music", 1, 2);
    const feedback = correct(correct(noFeedback, 4, "positive"), 4, "excluded");
    expect(feedback).toEqual({ positive: [], excluded: [4] });
    const { suggestions } = suggest(games, {}, { ...tags, 6: ["rhythm"] }, source, defaults, feedback);
    expect(suggestions.map(s => [s.id, s.score])).toEqual([[3, 50], [5, 50], [6, 33]]);
    expect(suggestions[0].matches[0].label).toBe("PUNK");
    expect(suggestions[2].matches[0]).toMatchObject({ hits: 1, rejected: 1 });
    expect(filterSuggestions(suggestions, 40, []).map(s => s.id)).toEqual([3, 5]);
  });

  it("keeps local corrections scoped, reads legacy exclusions, and respects reset and undo snapshots", () => {
    const bytes = new Map([["arrange-exclude-Rhythm", '{"value":[3,3,0]}']]);
    const read = (key: string) => bytes.get(key) ?? null;
    const previous = readRule(rhythm, read).feedback;
    expect(previous.excluded).toEqual([3]);
    expect(readRule(punk, read).feedback).toEqual(noFeedback);
    bytes.set("arrange-feedback-Rhythm", JSON.stringify({ value: noFeedback, previous }));
    expect(readRule(rhythm, read).feedback).toEqual(noFeedback);
    bytes.set("arrange-feedback-Rhythm", JSON.stringify({ value: previous }));
    expect(readRule(rhythm, read).feedback).toEqual(previous);
    expect(cleanFeedback({ positive: [1, 1, 3, -1], excluded: [3] })).toEqual({ positive: [1], excluded: [3] });
  });

  it("explains the rounded score and filters before sorting without changing the displayed order", () => {
    const data = Object.fromEntries([1, 2, 3, 5].map(id => [id, { genres: ["Action"] } as GameDetails]));
    const feedback = correct(noFeedback, 4, "excluded");
    const source = collection("Both", 1, 2);
    const all = suggest(games, data, tags, source, defaults, feedback);
    const filtered = suggest(games, data, tags, source, defaults, feedback, 50);
    expect(filtered.suggestions).toEqual(filterSuggestions(all.suggestions, 50, []));
    expect(filtered.suggestions).toHaveLength(2);
    for (const s of filtered.suggestions) {
      expect(breakdown(s, filtered.examples, defaults).reduce((sum, m) => sum + m.points, 0)).toBe(s.score);
    }
  });

  it("limits confidence when there is a single example", () => {
    expect([confidence(39, 3), confidence(40, 3), confidence(69, 3), confidence(70, 2), confidence(100, 1)])
      .toEqual(["low", "medium", "medium", "high", "medium"]);
  });
});

describe("multi-rule simulation", () => {
  it("simulates without writes and keeps conflicts out of the unambiguous selection", () => {
    const rules = [rhythm, punk].map(target => ({ target, feedback: noFeedback, rule: defaultRule }));
    const result = simulate(games, {}, tags, rules);
    expect(result.conflicts.map(row => row.map(p => p.suggestion.id))).toEqual([[3, 3]]);
    expect(assignments(result.singles.flat())).toEqual([{ target: rhythm, ids: [4] }, { target: punk, ids: [5] }]);
    expect(assignments([result.conflicts[0][1]])).toEqual([{ target: punk, ids: [3] }]);
    expect(rhythm.added).toEqual([1]);
    expect(punk.added).toEqual([2]);
  });

  it("honors per-collection thresholds, excluded titles, removed titles and inactive collections", () => {
    const rule = { rule: defaultRule, feedback: noFeedback };
    const result = simulate(games, {}, tags, [
      { ...rule, target: { ...rhythm, removed: [4] } },
      { ...rule, target: punk, feedback: correct(noFeedback, 3, "excluded"), rule: { ...defaultRule, minimum: 60 } },
      { ...rule, target: { ...punk, key: "automatic", is_dynamic: true } },
    ]);
    expect(result.conflicts).toEqual([]);
    expect(result.singles.flat().map(p => p.suggestion.id)).toEqual([3]);
  });

  it("stages only the reviewed assignments and undoes them as one edit preserving the previous draft", () => {
    const store = useCategoryStore.getState;
    store().setCollections([rhythm, punk, collection("Other", 6)]);
    store().renameCategory("Other", "Earlier draft");
    store().setActiveCategory("Punk");
    store().setSelectedCategoryKeys(["Punk", "Rhythm"]);
    const before = store();
    const [a, b] = before.collections;
    const review = preview({ kind: "rules", additions: [{ target: a, ids: [3, 4] }, { target: b, ids: [3] }] })!;
    expect(review.ids).toEqual([3, 4]);
    expect(store()).toBe(before);
    const after = stage(review)!;
    expect(store().collections.map(c => c.added)).toEqual([[1, 3, 4], [2, 3], [6]]);
    expect(store().activeCategory).toBe("Punk");
    expect(store().selectedCategoryKeys).toEqual(["Punk", "Rhythm"]);
    expect(store()._lastChangeOrigin).toBe("autocat");
    expect(store()._saved).toBe(before._saved);
    expect(stage(review)).toBeNull();
    undoStage(after);
    expect(store().collections).toBe(before.collections);
    expect(store().dirty).toBe(true);
  });

  it("rejects a whole batch containing an invalid, ambiguous, removed or stale assignment", () => {
    const store = useCategoryStore.getState;
    store().setCollections([rhythm, { ...punk, removed: [6] }, collection("X"), collection("X")]);
    const [a, b, x] = store().collections;
    const first = { target: a, ids: [4] };
    for (const bad of [first, { target: b, ids: [2] }, { target: b, ids: [6] }, { target: b, ids: [-5] }, { target: x, ids: [3] }]) {
      expect(preview({ kind: "rules", additions: [first, bad] })).toBeNull();
    }
    const reviewed = preview({ kind: "rules", additions: [first] })!;
    store().renameCategory("Punk", "Changed");
    expect(stage(reviewed)).toBeNull();
    expect(store().collections[0].added).toEqual([1]);
  });
});

describe("Doctor groups and cleanup", () => {
  it("keeps editions together, separates sequels and preserves non-Latin identities", () => {
    const titles = ["Luna™ Deluxe Edition", "Luna", "Luna 2", "Luna 2 HD Remaster", "遊戲 2", "別 2", "遊戲 2 Remastered"];
    const { editions } = inspectTitles(titles.map((name, i) => game(i + 1, name)));
    expect(editions).toEqual([[1, 2], [3, 4], [5, 7]]);
  });

  it("combines Steam type, genre and title without treating missing library records as unused", () => {
    const items = [game(1), game(2), game(3, "Map Editor"), game(4), { ...game(5), rtime_last_played: 10 },
      { ...game(6), playtime_forever: 1 }, { ...game(7), is_collection_only: true }, game(8, "App 8")];
    const result = inspectTitles(items, { 4: { genres: ["Utilities"] } as GameDetails }, { 1: { app_type: 2 }, 2: { app_type: 4 } });
    expect(result.software).toEqual([1, 4]);
    expect(result.tools).toEqual([2, 3]);
    expect(result.unused).toEqual([1, 2, 3, 4]);
    const { categorized } = inspectCollections([collection("favorite", 1), collection("hidden", 2), collection("Work", 4, 6)]);
    expect(result.available.filter(id => !categorized.has(id))).toEqual([1, 2, 3, 5]);
  });
});

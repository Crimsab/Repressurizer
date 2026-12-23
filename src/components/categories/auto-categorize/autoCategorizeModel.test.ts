import { describe, expect, it } from "vitest";
import { BUILTIN_CATEGORIZER_TYPES, type AutoCategorizePreset, type BuiltInCategorizerType, type AutoCategorizePresetConfig } from "../../../stores/autoCategorizeStore";
import type { GameDetails, OwnedGame } from "../../../lib/types";
import {
  buildAutoCatMetadata,
  buildBatchPresets,
  categorizerRequirement,
  categorizerNeedsDetails,
  categorizerNeedsRatings,
  currentGameDetails,
  detailHasDataForType,
  isBuiltInBatchPreset,
  isPresetEnabled,
  movePresetWithinTarget,
  presetsForTarget,
  withProcessedAppIds,
} from "./autoCategorizeModel";

function detail(appId: number, patch: Partial<GameDetails> = {}): GameDetails {
  return {
    app_id: appId,
    name: `Game ${appId}`,
    cache_schema: 2,
    fetched_at: Date.now(),
    genres: [],
    tags: [],
    categories: [],
    release_date: null,
    metacritic_score: null,
    developers: [],
    publishers: [],
    supported_languages: [],
    platforms: { windows: true, mac: false, linux: false },
    header_image: null,
    capsule_image: null,
    price_initial: null,
    price_final: null,
    price_currency: null,
    is_free: false,
    ...patch,
  };
}

function game(appId: number): OwnedGame {
  return {
    appid: appId,
    name: `Game ${appId}`,
    playtime_forever: 0,
    img_icon_url: null,
    rtime_last_played: 0,
  };
}

describe("autoCategorizeModel", () => {
  it("keeps categorizer requirements in one domain mapping", () => {
    expect(categorizerNeedsDetails("genre")).toBe(true);
    expect(categorizerNeedsDetails("platform")).toBe(true);
    expect(categorizerNeedsDetails("hours")).toBe(false);
    expect(categorizerNeedsRatings("rating")).toBe(true);
    expect(categorizerNeedsRatings("score")).toBe(false);
    expect(categorizerRequirement("genre")).toBe("details");
    expect(categorizerRequirement("year")).toBe("releaseDates");
    expect(categorizerRequirement("rating")).toBe("ratings");
    expect(categorizerRequirement("hltb")).toBe("hltb");
    expect(categorizerRequirement("hours")).toBeNull();
  });

  it("keeps Store flags out of community-tag metadata", () => {
    const metadata = buildAutoCatMetadata([
      detail(1, {
        categories: ["Steam Cloud", "Single-player"],
        genres: ["RPG"],
        supported_languages: ["Italian"],
        developers: ["Studio 10"],
      }),
      detail(2, {
        categories: ["Co-op"],
        genres: ["Action"],
        publishers: ["Studio 2"],
      }),
    ]);

    expect(metadata.flagValues).toEqual(["Co-op", "Single-player", "Steam Cloud"]);
    expect(metadata.tagValues).toEqual([]);
    expect(metadata.genreValues).toEqual(["Action", "RPG"]);
    expect(metadata.studioValues).toEqual(["Studio 2", "Studio 10"]);
    expect(metadata.gamesWithFlags).toBe(2);
    expect(metadata.gamesWithTags).toBe(0);
  });

  it("does not treat Store flags as usable community-tag data", () => {
    const categoriesOnly = detail(1, { categories: ["Family Sharing"] });

    expect(detailHasDataForType("flags", categoriesOnly)).toBe(true);
    expect(detailHasDataForType("tags", categoriesOnly)).toBe(false);
  });

  it("normalizes processed app ids without mutating the categorizer result", () => {
    const result = {
      assignments: { RPG: [1] },
      games_processed: 1,
      games_categorized: 1,
    };
    const withIds = withProcessedAppIds(result, [2.9, 2, Number.NaN, 4]);

    expect(withIds).not.toBe(result);
    expect(withIds.processed_app_ids).toEqual([2, 4]);
    expect(result).not.toHaveProperty("processed_app_ids");
  });

  it("excludes orphaned detail-cache entries from AutoCat runs", () => {
    const games = { 1: game(1), 2: game(2) };
    const details = {
      1: detail(1),
      2: detail(2),
      288220: detail(288220, { name: "Backstage Pass", categories: ["Captions available"] }),
    };

    expect(currentGameDetails(games, details).map((item) => item.app_id)).toEqual([1, 2]);
  });

  it("preserves games whose details are still stale after a Run All refresh", () => {
    const now = Date.now();
    const games = { 1: game(1), 2: game(2) };
    const details = {
      1: detail(1, { fetched_at: now }),
      2: detail(2, { fetched_at: now - 31 * 24 * 60 * 60 * 1000 }),
    };

    expect(currentGameDetails(games, details, 30).map((item) => item.app_id)).toEqual([1]);
  });

  it("filters and reorders presets within the active destination", () => {
    const presets: AutoCategorizePreset[] = [
      { id: "c1", name: "Col 1", type: "name", config: {}, createdAt: 1, updatedAt: 1 },
      { id: "d1", name: "Diary 1", type: "custom", target: "diary", config: {}, createdAt: 2, updatedAt: 2 },
      { id: "c2", name: "Col 2", type: "hours", target: "collections", config: {}, createdAt: 3, updatedAt: 3 },
      { id: "d2", name: "Diary 2", type: "custom", target: "diary", config: {}, createdAt: 4, updatedAt: 4 },
    ];

    expect(presetsForTarget(presets, "collections").map((item) => item.id)).toEqual(["c1", "c2"]);
    expect(presetsForTarget(presets, "diary").map((item) => item.id)).toEqual(["d1", "d2"]);

    const movedCollections = movePresetWithinTarget(presets, "c1", 1, "collections");
    expect(movedCollections.map((item) => item.id)).toEqual(["c2", "d1", "c1", "d2"]);

    const unchanged = movePresetWithinTarget(presets, "c1", -1, "collections");
    expect(unchanged).toBe(presets);
  });

  it("builds destination-scoped batches with enabled presets and ordered built-ins", () => {
    const builtinConfigs = Object.fromEntries(
      BUILTIN_CATEGORIZER_TYPES.map((item) => [item, {}]),
    ) as Record<BuiltInCategorizerType, AutoCategorizePresetConfig>;
    const presets: AutoCategorizePreset[] = [
      { id: "c-on", name: "Enabled col", type: "custom", config: {}, createdAt: 1, updatedAt: 1 },
      { id: "c-off", name: "Disabled col", type: "custom", config: {}, createdAt: 2, updatedAt: 2, enabled: false },
      { id: "d-on", name: "Enabled diary", type: "custom", target: "diary", config: {}, createdAt: 3, updatedAt: 3 },
    ];

    expect(isPresetEnabled(presets[0])).toBe(true);
    expect(isPresetEnabled(presets[1])).toBe(false);

    const collectionQueue = buildBatchPresets({
      target: "collections",
      presets,
      selectedBuiltIns: ["platform", "name"],
      builtinConfigs,
      builtinLabel: (item) => `Built-in ${item}`,
    });
    expect(collectionQueue.map((item) => item.id)).toEqual(["c-on", "builtin:name", "builtin:platform"]);
    expect(isBuiltInBatchPreset(collectionQueue[0])).toBe(false);
    expect(isBuiltInBatchPreset(collectionQueue[1])).toBe(true);

    const diaryQueue = buildBatchPresets({
      target: "diary",
      presets,
      selectedBuiltIns: ["platform", "name"],
      builtinConfigs,
      builtinLabel: (item) => `Built-in ${item}`,
    });
    expect(diaryQueue.map((item) => item.id)).toEqual(["d-on"]);
  });
});

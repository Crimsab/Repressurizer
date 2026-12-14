import { describe, expect, it, vi } from "vitest";
import { EMPTY_PLAY_HISTORY, recordPlaytimeObservation } from "../../lib/playHistory";
import type { OwnedGame } from "../../lib/types";
import {
  activityTrend, periodGenres, appointmentMinutes, calendarMonth, challengeProgress, dayKey, formatTime,
  gameDNA, localDate, observedActivity, recommendForMe, replaceItem, wrapped,
  type Appointment, type Challenge,
} from "./progressModel";
import { drawPoster, exportPoster } from "./progressPoster";

const native = vi.hoisted(() => ({ isTauri: vi.fn(), save: vi.fn(), writeTextFile: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => native);
vi.mock("@tauri-apps/plugin-dialog", () => native);
vi.mock("@tauri-apps/plugin-fs", () => native);

function game(appid: number, minutes = 0): OwnedGame {
  return { appid, name: "Game " + appid, playtime_forever: minutes, img_icon_url: null, rtime_last_played: 0 };
}

describe("Game DNA", () => {
  const games = { 1: game(1, 200), 2: game(2, 200), 3: game(3), 4: game(4) };
  const details = {
    1: { genres: ["Action"], tags: ["Open world", "Open world"] },
    2: { genres: ["Strategy"], tags: ["Tactics", "Historical"] },
    3: { genres: ["Action"], tags: ["Open world"] },
    4: { genres: ["Strategy"], tags: ["Tactics"] },
  };
  const reviews = { 1: { rating: 2 }, 2: { rating: 10 } };

  it("uses personal ratings to separate equal playtimes and ignores unplayed games", () => {
    const dna = gameDNA(games, details, reviews);
    expect(dna.genres.map(row => row.name)).toEqual(["Strategy", "Action"]);
    expect(dna.minutes).toBe(400);
    expect(dna.rating).toBe(6);
    expect(dna.tags.find(row => row.name === "Open world")).toMatchObject({ games: 1, minutes: 200 });
    expect(dna.tagged).toBe(2);
  });

  it("does not mistake missing metadata for preferences", () => {
    expect(gameDNA(games, {}, {})).toMatchObject({ minutes: 400, rating: null, genres: [], tags: [] });
    expect(recommendForMe(games, {}, reviews)).toEqual([]);
  });

  it("ranks matching unplayed titles and honors Diary exclusions", () => {
    expect(recommendForMe(games, details, reviews).map(item => item.game.appid)).toEqual([4]);
    expect(recommendForMe(games, details, reviews)[0]).toMatchObject({ game: games[4], reasons: ["Strategy", "Tactics"] });
    expect(recommendForMe(games, details, reviews, { 3: "completed" }, {}, [4])).toEqual([]);
    expect(recommendForMe(games, details, reviews, { 4: "playing" }, {
      3: { decision: "deferred", priority: "low", updatedAt: 123 },
    })).toEqual([]);
  });
});

const at = (day: string) => localDate(day).getTime() / 1000;
const games = { 1: game(1, 1420), 2: game(2, 20) };
const initial = recordPlaytimeObservation(EMPTY_PLAY_HISTORY, [game(1, 1300), game(2)], at("2024-01-01"));
const jan = recordPlaytimeObservation(initial, [game(1, 1390)], at("2024-01-31"));
const feb = recordPlaytimeObservation(jan, Object.values(games), at("2024-02-29"));
const finished = { id: "a", status: "finished", appId: 1, at: at("2024-02-29") * 1000 };
const activity = observedActivity(games, feb.sessions, [finished, { ...finished, id: "b" }]);

describe("Wrapped and progress", () => {
  it("excludes first snapshots, unowned titles, invalid deltas, future dates and duplicate sessions", () => {
    expect(observedActivity(games, initial.sessions, [])).toEqual([]);
    const [session] = jan.sessions;
    expect(observedActivity(games, [
      session, session, { ...session, id: "missing", appid: 44 }, { ...session, id: "bad", minutes: -1 },
      { ...session, id: "future", playedAt: at("2024-03-01") },
    ], [finished], at("2024-02-01") * 1000)).toEqual([{ id: 1, day: "2024-01-31", kind: "play", minutes: 90 }]);
  });

  it("uses local days, unique finishes, first plays and correct monthly bins", () => {
    const month = wrapped(activity, "2024-02");
    expect(month).toMatchObject({ minutes: 50, top: [[1, 30], [2, 20]], days: 1, finished: [1], started: 1 });
    expect(month.bins).toHaveLength(29);
    expect(month.bins[28]).toBe(50);
    expect(wrapped(activity, "2024")).toMatchObject({
      days: 2, minutes: 140, top: [[1, 120], [2, 20]], bins: [90, 50, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    });
    expect(wrapped(activity, "2025").minutes).toBe(0);
  });

  it("tracks observed minutes, starts and distinct completions in inclusive goal windows", () => {
    const goal: Challenge = { id: "a", name: "Play", target: 3, from: "2024-02-29", to: "2024-02-29", metric: "play" };
    expect(challengeProgress(goal, activity)).toBe(2);
    expect(challengeProgress({ ...goal, metric: "finish" }, activity)).toBe(1);
    expect(challengeProgress({ ...goal, metric: "start" }, activity)).toBe(1);
    expect(challengeProgress({ ...goal, metric: "minutes", gameId: 1 }, activity)).toBe(30);
    expect(challengeProgress({ ...goal, from: "2024-01-01" }, activity)).toBe(2);
    expect(challengeProgress({ ...goal, gameId: 2, metric: "finish" }, activity)).toBe(0);
  });

  it("edits and removes only the chosen plan without mutating the undo snapshot", () => {
    const plan = { id: "", note: "First" };
    const initialPlans = replaceItem([], plan);
    const pair = replaceItem(initialPlans, { ...plan, note: "Second" });
    const updated = replaceItem(pair, { ...pair[0], note: "Moved" });
    expect(updated.map(p => p.note)).toEqual(["Moved", "Second"]);
    expect(pair[0].note).toBe("First");
    expect(replaceItem(updated, updated[0], true)).toEqual([pair[1]]);
    expect(updated).toHaveLength(2);
  });

  it("keeps appointment tracking local to a game and date, independent of checkmarks", () => {
    const plan: Appointment = { id: "a", gameId: 1, minutes: 20, day: "2024-02-29", time: "15:00", note: "", done: false };
    expect(appointmentMinutes(plan, activity)).toBe(30);
    expect(appointmentMinutes({ ...plan, done: true, day: "2024-02-28" }, activity)).toBe(0);
    expect(dayKey(localDate("2024-03-31"))).toBe("2024-03-31");
    expect(calendarMonth("2024-01-31", 1).days.at(-1)).toBe("2024-02-29");
    expect(calendarMonth("2024-01-01", -1).days[0]).toBe("2023-12-01");
    expect(calendarMonth("2024-01-01").leading).toBe(0);
    expect(formatTime(1, true)).toBe("1 min");
    expect(formatTime(60, false)).toBe("1 h");
  });
});

describe("Wrapped image", () => {
  const data = "data:image/png;base64,ZW1lcmFsZA==";
  const canvas = { toDataURL: () => data } as HTMLCanvasElement;
  it("draws recorded figures and marks demo art", () => {
    const labels: string[] = [];
    const context = {
      fillRect: vi.fn(), fillText: (text: string) => labels.push(text),
      measureText: (text: string) => ({ width: text.length * 20 }),
    };
    const source = { getContext: () => context } as unknown as HTMLCanvasElement;
    expect(drawPoster(source, wrapped(activity, "2024"), games, "2024", true, true)).toBe(true);
    expect(labels).toEqual(expect.arrayContaining(["Game 1", "Game 2", "2 h 20 min", "Demo"]));
  });

  it("uses a PNG download without calling desktop APIs", async () => {
    const link = { href: "", download: "", click: vi.fn() };
    vi.stubGlobal("document", { createElement: () => link });
    try {
      native.isTauri.mockReturnValue(false);
      await exportPoster(canvas, "2024-02");
      expect(link.click).toHaveBeenCalledOnce();
      expect(link).toMatchObject({ href: data, download: "repressurizer-wrapped-2024-02.png" });
      expect(native.writeTextFile).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("cancels desktop export and otherwise writes only a new SVG with the embedded PNG", async () => {
    native.isTauri.mockReturnValue(true);
    native.save.mockResolvedValueOnce(null).mockResolvedValueOnce("poster.svg");
    await exportPoster(canvas, "2024");
    expect(native.writeTextFile).not.toHaveBeenCalled();
    await exportPoster(canvas, "2024");
    expect(native.writeTextFile).toHaveBeenCalledWith("poster.svg", expect.stringContaining(data), { createNew: true });
  });
});

describe("Playtime trends and evidence", () => {
  it("preserves unknown calendar gaps and distinguishes years from months", () => {
    expect(activityTrend(activity, "2024-03", 4)).toEqual([
      { key: "2023-12", minutes: null }, { key: "2024-01", minutes: 90 },
      { key: "2024-02", minutes: 50 }, { key: "2024-03", minutes: null },
    ]);
    expect(activityTrend(activity, "2025", 2)).toEqual([{ key: "2024", minutes: 140 }, { key: "2025", minutes: null }]);
    expect(activityTrend([{ day: "2024-02-29", id: 1, minutes: 0, kind: "finish" }], "2024", 1)[0].minutes).toBeNull();
  });

  it("credits each genre once per game and reports playtime with missing data", () => {
    expect(periodGenres(wrapped(activity, "2024").top, { 1: { genres: [" Puzzle ", "puzzle", "RPG"] } })).toEqual({
      genres: [{ name: "Puzzle", minutes: 120, exampleId: 1 }, { name: "RPG", minutes: 120, exampleId: 1 }], missing: 20,
    });
  });

  it("uses a real reference game, matches within fields and avoids placeholders and invalid totals", () => {
    const library = { 1: game(1, 90), 2: game(2), 3: game(3), 4: { ...game(4), name: "App 4" },
      5: game(5, Infinity), 6: { ...game(6, 70), is_collection_only: true } };
    const meta = { 1: { genres: ["Action", "action"], tags: ["Tactics"] }, 2: { genres: ["ACTION"] },
      3: { genres: ["Tactics"] }, 4: { genres: ["Action"] } };
    expect(gameDNA(library, meta, {})).toMatchObject({ considered: 1, withGenre: 1, minutes: 90 });
    expect(recommendForMe(library, meta, {})).toMatchObject([{ game: library[2], example: library[1], reasons: ["Action"] }]);
  });

  it("rejects inconsistent session totals", () => {
    expect(observedActivity(games, [{ ...jan.sessions[0], currentPlaytime: 1 }], [])).toEqual([]);
  });
});

import type { PlaytimeSession } from "../../lib/playHistory";
import type { OwnedGame, GameDetails } from "../../lib/types";
import type { DiaryEntry, DiaryStatusEvent } from "../../stores/diaryStore";
import type { GameReview } from "../../stores/reviewStore";
import type { GameStatus } from "../../stores/statusStore";
import { getDiaryStatus } from "../diary/diaryShared";

type Games = Record<number, OwnedGame>;
type Details = Record<number, Pick<GameDetails, "genres" | "tags">>;
type Reviews = Record<number, Pick<GameReview, "rating">>;

export interface Affinity {
  name: string;
  weight: number;
  games: number;
  minutes: number;
  ratings: number;
  totalRating: number;
}

function distinct(labels?: string[]) {
  return new Set(labels?.map(label => label.trim()).filter(Boolean));
}

export function gameDNA(games: Games, details: Details, reviews: Reviews) {
  const genres = new Map<string, Affinity>();
  const tags = new Map<string, Affinity>();
  const played: OwnedGame[] = [];
  let minutes = 0, rated = 0, ratingTotal = 0, tagged = 0;

  for (const game of Object.values(games)) {
    const id = game.appid;
    const time = Math.max(0, game.playtime_forever || 0);
    const score = reviews[id]?.rating;
    const rating = score >= 1 && score <= 10 ? score : 0;
    if (!time && !rating) continue;
    if (time) {
      minutes += time;
      played.push(game);
    }
    if (rating) {
      rated++;
      ratingTotal += rating;
    }

    // Log hours limit the influence of a single long-running game.
    // Split each game's weight across its labels so extra tags don't win by volume.
    const weight = rating ? (1 + Math.log1p(time / 60)) * (rating / 5) ** 2 : Math.log1p(time / 60);
    const gameGenres = distinct(details[id]?.genres);
    const gameTags = distinct(details[id]?.tags);
    if (gameGenres.size || gameTags.size) tagged++;
    for (const [labels, table] of [[gameGenres, genres], [gameTags, tags]] as const) {
      for (const name of labels) {
        const item = table.get(name) ?? { name, weight: 0, games: 0, minutes: 0, ratings: 0, totalRating: 0 };
        item.weight += weight / labels.size;
        item.minutes += time;
        item.games++;
        if (rating) {
          item.ratings++;
          item.totalRating += rating;
        }
        table.set(name, item);
      }
    }
  }

  function ranked(table: Map<string, Affinity>) {
    return [...table.values()].sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  }
  return {
    genres: ranked(genres), tags: ranked(tags), minutes, rated, tagged,
    rating: rated ? ratingTotal / rated : null,
    played: played.sort((a, b) => b.playtime_forever - a.playtime_forever),
  };
}

export function recommendForMe(
  games: Games, details: Details, reviews: Reviews,
  statuses: Record<number, GameStatus> = {}, entries: Record<number, DiaryEntry> = {},
  removed: number[] = [], dna = gameDNA(games, details, reviews),
) {
  const excluded = new Set(removed);
  const weights = new Map<string, number>();
  for (const group of [dna.genres, dna.tags]) {
    for (const { name, weight, ratings, totalRating } of group) {
      if (ratings && totalRating / ratings < 5) continue;
      weights.set(name, Math.max(weights.get(name) ?? 0, weight / group[0].weight));
    }
  }
  if (!weights.size) return [];
  const matches = [];
  for (const game of Object.values(games)) {
    const id = game.appid;
    if (game.is_collection_only || game.playtime_forever || reviews[id]?.rating || excluded.has(id)
      || entries[id]?.decision === "deferred" || getDiaryStatus(game, statuses[id], entries[id]) !== "backlog") continue;
    const meta = details[id];
    if (!meta) continue;
    const reasons = [...distinct([...(meta.genres ?? []), ...(meta.tags ?? [])])]
      .filter(name => weights.has(name))
      .sort((a, b) => weights.get(b)! - weights.get(a)!).slice(0, 3);
    if (!reasons.length) continue;
    const score = reasons.reduce((total, label) => total + weights.get(label)!, 0);
    matches.push({ game, reasons, score });
  }
  return matches.sort((a, b) => b.score - a.score || a.game.name.localeCompare(b.game.name));
}

export function dayKey(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localDate(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date, 12);
}

export function calendarMonth(day: string, offset = 0) {
  const start = localDate(day.slice(0, 7) + "-01");
  start.setMonth(start.getMonth() + offset);
  const end = new Date(start);
  end.setMonth(start.getMonth() + 1, 0);
  const month = dayKey(start).slice(0, 7);
  const days = Array.from({ length: end.getDate() }, (_, i) => month + "-" + String(i + 1).padStart(2, "0"));
  return { start, days, leading: (start.getDay() + 6) % 7 };
}

export type Activity = {
  day: string;
  id: number;
  minutes: number;
  kind: "play" | "start" | "finish";
};

// Steam reports cumulative deltas, not individual launches. Mirror Diary's
// local day assignment and never infer historical minutes from a snapshot.
export function observedActivity(
  games: Games, sessions: PlaytimeSession[], events: DiaryStatusEvent[], now = Date.now(),
) {
  const activity: Activity[] = [];
  const seen = new Set<string>();
  for (const session of sessions) {
    if (!session || !games[session.appid] || !Number.isSafeInteger(session.minutes)
      || session.minutes <= 0 || !session.id || seen.has(session.id)) continue;
    const at = session.playedAt * 1000;
    if (!(at > 0 && at <= now)) continue;
    seen.add(session.id);
    activity.push({
      day: dayKey(new Date(at)), id: session.appid, minutes: session.minutes,
      kind: session.previousPlaytime === 0 ? "start" : "play",
    });
  }
  for (const event of events) {
    if (games[event.appId] && event.at > 0 && event.at <= now
      && ["finished", "beaten", "completed"].includes(event.status)) {
      activity.push({ day: dayKey(new Date(event.at)), id: event.appId, minutes: 0, kind: "finish" });
    }
  }
  return activity;
}

export function wrapped(activity: Activity[], period: string) {
  const totals = new Map<number, number>();
  const days = new Set<string>();
  const finished = new Set<number>();
  const started = new Set<number>();
  const bins: number[] = Array(period.length === 4 ? 12 : calendarMonth(period).days.length).fill(0);
  let minutes = 0;
  for (const entry of activity) {
    if (!entry.day.startsWith(period)) continue;
    if (entry.kind === "finish") {
      finished.add(entry.id);
      continue;
    }
    if (entry.kind === "start") started.add(entry.id);
    minutes += entry.minutes;
    totals.set(entry.id, (totals.get(entry.id) ?? 0) + entry.minutes);
    days.add(entry.day);
    bins[Number(entry.day.slice(period.length + 1, period.length + 3)) - 1] += entry.minutes;
  }
  return {
    minutes, days: days.size, started: started.size, finished: [...finished], bins,
    top: [...totals].sort((a, b) => b[1] - a[1]),
  };
}

export interface Challenge {
  id: string;
  name: string;
  from: string;
  to: string;
  metric: "minutes" | "start" | "finish" | "play";
  target: number;
  gameId?: number;
}

export interface Appointment {
  id: string;
  gameId: number;
  day: string;
  time: string;
  minutes: number;
  note: string;
  done: boolean;
}

export function challengeProgress(goal: Challenge, activity: Activity[]) {
  let minutes = 0;
  const games = new Set<number>();
  for (const item of activity) {
    if (item.day < goal.from || item.day > goal.to || (goal.gameId && goal.gameId !== item.id)) continue;
    minutes += item.minutes;
    if (goal.metric === item.kind || (goal.metric === "play" && item.kind === "start")) games.add(item.id);
  }
  return goal.metric === "minutes" ? minutes : games.size;
}

export function appointmentMinutes(plan: Appointment, activity: Activity[]) {
  return activity.reduce((sum, item) => item.day === plan.day && item.id === plan.gameId ? sum + item.minutes : sum, 0);
}

export function replaceItem<T extends { id: string }>(items: T[], item: T, remove = false) {
  if (remove) return items.filter(row => row.id !== item.id);
  if (item.id) return items.map(row => row.id === item.id ? item : row);
  return [...items, { ...item, id: crypto.randomUUID?.() ?? Date.now() + "-" + Math.random() }];
}

export function formatTime(minutes: number, it: boolean) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const locale = it ? "it-IT" : "en-US";
  return [
    hours && hours.toLocaleString(locale) + " h",
    (rest || !hours) && rest.toLocaleString(locale) + " min",
  ].filter(Boolean).join(" ");
}

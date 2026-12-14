import type { GameDetails, OwnedGame, SteamCollection } from "../../lib/types";
import { defaults, editable, fields, suggest, type Feedback, type Suggestion, type Weights } from "./arrange";

export const defaultRule = { ...defaults, minimum: 25 };
export type Rule = Weights & { minimum: number };

export function cleanRule(raw: Rule): Rule {
  const rule = { ...defaultRule };
  for (const field of [...fields, "minimum"] as const) {
    const value = raw[field];
    const valid = field === "minimum" ? value >= 1 && value <= 100 : value >= 0 && value <= 5;
    if (Number.isInteger(value) && valid) rule[field] = value;
  }
  return rule;
}

export function cleanFeedback(raw: Feedback): Feedback {
  const valid = (id: number) => Number.isSafeInteger(id) && id > 0;
  const excluded = new Set(raw.excluded.filter(valid));
  return {
    positive: [...new Set(raw.positive.filter(id => valid(id) && !excluded.has(id)))],
    excluded: [...excluded],
  };
}

export function correct(feedback: Feedback, id: number, kind?: keyof Feedback): Feedback {
  const next = {
    positive: feedback.positive.filter(value => value !== id),
    excluded: feedback.excluded.filter(value => value !== id),
  };
  if (kind) next[kind].push(id);
  return next;
}

export interface ExampleRule {
  target: SteamCollection;
  rule: Rule;
  feedback: Feedback;
}

export interface Proposal {
  target: SteamCollection;
  suggestion: Suggestion;
  rule: Rule;
  examples: number;
}

// Score every rule against the same library. Never feed an earlier rule's
// proposals into a later one, even when two collections overlap.
export function simulate(
  games: Record<number, OwnedGame>,
  details: Record<number, GameDetails>,
  tags: Record<number, string[]>,
  rules: ExampleRule[],
) {
  const byGame = new Map<number, Proposal[]>();
  const seen = new Set<string>();
  for (const { target, rule, feedback } of rules) {
    if (!editable(target) || seen.has(target.key)) continue;
    seen.add(target.key);
    const { suggestions, examples } = suggest(games, details, tags, target, rule, feedback, rule.minimum);
    for (const suggestion of suggestions) {
      const items = byGame.get(suggestion.id) ?? [];
      items.push({ target, suggestion, examples, rule });
      byGame.set(suggestion.id, items);
    }
  }
  const conflicts: Proposal[][] = [];
  const singles: Proposal[][] = [];
  for (const items of byGame.values()) {
    if (items.length > 1) conflicts.push(items);
    else singles.push(items);
  }
  return { conflicts, singles };
}

export function assignments(selected: Iterable<Proposal>) {
  const byTarget = new Map<SteamCollection, number[]>();
  for (const { target, suggestion } of selected) {
    const ids = byTarget.get(target) ?? [];
    ids.push(suggestion.id);
    byTarget.set(target, ids);
  }
  return Array.from(byTarget, ([target, ids]) => ({ target, ids }));
}

// Read only on explicit simulation. Existing single-rule preferences use
// useLocal's { value, previous } envelope. Older profiles only have exclusions.
export function readRule(target: SteamCollection, read: (key: string) => string | null): ExampleRule {
  function value(prefix: string) {
    const raw = read(prefix + target.key);
    if (!raw) return undefined;
    return JSON.parse(raw)?.value;
  }
  const rule = value("arrange-rule-") ?? defaultRule;
  const feedback = value("arrange-feedback-") ?? { positive: [], excluded: value("arrange-exclude-") ?? [] };
  if (!Array.isArray(feedback.positive) || !Array.isArray(feedback.excluded)) throw new Error("Invalid AutoCat feedback");
  return { target, rule: cleanRule(rule), feedback: cleanFeedback(feedback) };
}

import { captureCollectionOperation, isCurrentProfile } from "../../lib/collectionOperations";
import { diffCollectionSnapshots, type CollectionSnapshot, type CollectionTimelineEvent } from "../../lib/collectionTimeMachine";
import { canonicalJson } from "../../lib/entityJournal";
import type { SteamCollection } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { useDiaryStore, type DiaryRevision } from "../../stores/diaryStore";
import { useNotesStore } from "../../stores/notesStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { current } from "./arrangeChanges";
import { dayKey, localDate, type Appointment, type Challenge } from "./progressModel";
import type { ExternalGame } from "./transfersData";
import { swapLocal } from "./useLocal";

export type Undo = () => boolean;
export interface RestoreOption {
  label: string;
  from: string;
  to: string;
  apply: () => Undo | null;
}

type GameName = (id: number) => string;
const positive = (id: number) => Number.isSafeInteger(id) && id > 0;
const validDate = (day: string) => typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day) && dayKey(localDate(day)) === day;

function active(account: string) {
  const { steamId64, steamId3 } = useSettingsStore.getState();
  return account === (steamId64 || steamId3 || "local");
}

function validCollections(list: SteamCollection[]) {
  const keys = new Set<string>(), ids = new Set<string>();
  for (const c of list) {
    if (!c || typeof c.key !== "string" || !c.key || keys.has(c.key) ||
      typeof c.id !== "string" || !c.id || ids.has(c.id) || typeof c.name !== "string" ||
      !Array.isArray(c.added) || !Array.isArray(c.removed) || !c.added.every(positive) || !c.removed.every(positive) ||
      typeof c.is_deleted !== "boolean" || typeof c.is_dynamic !== "boolean" || !Number.isFinite(c.timestamp)) return false;
    ids.add(c.id);
    keys.add(c.key);
  }
  return true;
}

export function timelinePairs(account: string, path: string, events: CollectionTimelineEvent[], snapshots: CollectionSnapshot[]) {
  const byId = new Map(snapshots.filter(s => s.steamAccountId === account && s.steamLibraryPath === path)
    .map(s => [s.id, s]));
  return events.flatMap(event => {
    if (event.steamAccountId !== account || event.steamLibraryPath !== path) return [];
    const before = byId.get(event.beforeSnapshotId), after = byId.get(event.afterSnapshotId);
    return before && after ? [{ event, before, after }] : [];
  });
}

// Invert only the chosen event's delta, never replace later edits with an old full snapshot.
export function collectionOptions(pair: ReturnType<typeof timelinePairs>[number], name: GameName, it: boolean): RestoreOption[] {
  const { before, after, event } = pair;
  const operation = captureCollectionOperation();
  const live = operation.collections;
  if (!active(event.steamAccountId) || event.steamLibraryPath !== useSettingsStore.getState().steamPath ||
      before.id !== event.beforeSnapshotId || after.id !== event.afterSnapshotId ||
      [before, after].some(s => s.steamAccountId !== event.steamAccountId || s.steamLibraryPath !== event.steamLibraryPath) ||
      !validCollections(before.collections) || !validCollections(after.collections) || !validCollections(live)) return [];
  const choices: RestoreOption[] = [];
  function add(label: string, from: string, to: string, build: () => SteamCollection[]) {
    choices.push({ label, from, to, apply() {
      if (!current(operation)) return null;
      useCategoryStore.getState().applyImportedCollections(build(), "restore");
      const staged = captureCollectionOperation();
      return () => {
        if (!current(staged) || useCategoryStore.getState()._history.at(-1) !== live) return false;
        useCategoryStore.getState().undo();
        return true;
      };
    } });
  }
  const byKey = new Map(live.map(c => [c.key, c]));
  const taken = (value: string) => !value.trim() || live.some(c => c.name.trim().toLowerCase() === value.trim().toLowerCase());
  const members = (ids: number[]) => ids.map(id => name(id) + " (#" + id + ")").join("\n");
  const count = (n: number) => (it ? "Giochi nella raccolta " : "Games in collection ") + n.toLocaleString(it ? "it-IT" : "en-US");
  for (const change of diffCollectionSnapshots(before.collections, after.collections).changes) {
    const { before: old, after: next } = change;
    const c = byKey.get((old ?? next)!.key);
    if ([old, next, c].some(row => row?.is_deleted || row?.is_dynamic)) continue;
    if (old && !next && !c && !live.some(row => row.id === old.id) && !taken(old.name)) {
      add((it ? "Ricrea " : "Recreate ") + old.name, "", [old.name, members(old.added)].join("\n"),
        () => [...live, old]);
      continue;
    }
    if (!old && next && c && canonicalJson(c) === canonicalJson(next)) {
      add((it ? "Rimuovi raccolta " : "Remove collection ") + c.name, [c.name, members(c.added)].join("\n"),
        it ? "Raccolta rimossa" : "Collection removed", () => live.filter(row => row !== c));
      continue;
    }
    if (!old || !next || !c || c.id !== old.id || c.id !== next.id) continue;
    const patch = (fields: Partial<SteamCollection>) => live.map(row => row === c ? { ...row, ...fields } : row);
    if (change.renamed && c.name === next.name && !taken(old.name)) {
      add(c.name + (it ? " / Nome" : " / Name"), c.name, old.name, () => patch({ name: old.name }));
    }
    const existing = new Set(c.added), excluded = new Set(c.removed);
    const include = change.removedGameIds.filter(id => !existing.has(id) && !excluded.has(id));
    const remove = new Set(change.addedGameIds.filter(id => existing.has(id)));
    if (include.length) add(c.name + (it ? " / Riaggiungi " : " / Add back ") + include.length,
      count(existing.size), count(existing.size + include.length) + "\n+ " + members(include).replaceAll("\n", "\n+ "),
      () => patch({ added: [...c.added, ...include] }));
    if (remove.size) add(c.name + (it ? " / Rimuovi " : " / Remove ") + remove.size,
      count(existing.size), count(existing.size - remove.size) + "\n− " + members([...remove]).replaceAll("\n", "\n− "),
      () => patch({ added: c.added.filter(id => !remove.has(id)) }));
  }
  return choices;
}

export function diaryOptions(account: string, revision: DiaryRevision, it: boolean): RestoreOption[] {
  const operation = captureCollectionOperation();
  const diary = useDiaryStore.getState();
  const valid = () => active(account) && isCurrentProfile(operation);
  const label = it ? "Testo" : "Text";
  const { appId, targetId, markdown } = revision;
  if (!diary.revisions.includes(revision) || !diary.hydrated) return [];
  if (revision.target === "overview") {
    if (!appId || !positive(appId) || targetId !== "overview:" + appId) return [];
    const read = () => useNotesStore.getState().getNote(appId);
    const from = read();
    if (from === markdown || (!markdown.trim() && markdown.length)) return [];
    const write = (value: string) => {
      useDiaryStore.getState().recordRevision({ target: "overview", appId, targetId, markdown: read() });
      useNotesStore.getState().setNote(appId, value);
    };
    return [{ label, from, to: markdown, apply() {
      if (!valid() || read() !== from) return null;
      write(markdown);
      return () => {
        if (!valid() || read() !== markdown) return false;
        write(from);
        return true;
      };
    } }];
  }
  const read = () => useDiaryStore.getState().pages.find(page => page.id === targetId);
  const page = read();
  if (!page || diary.pages.filter(p => p.id === targetId).length !== 1) return [];
  const choices: RestoreOption[] = [];
  for (const field of ["title", "markdown"] as const) {
    const from = page[field], to = revision[field];
    if (to == null || to === from || (field === "title" && (!to.trim() || to.trim() !== to || to.length > 80))) continue;
    choices.push({ label: field === "title" ? (it ? "Titolo" : "Title") : label, from, to, apply() {
      if (!valid() || read() !== page) return null;
      useDiaryStore.getState().updatePage(targetId, { [field]: to });
      const updated = read();
      return () => {
        if (!valid() || read() !== updated || updated?.[field] !== to) return false;
        useDiaryStore.getState().updatePage(targetId, { [field]: from });
        return true;
      };
    } });
  }
  return choices;
}

export type LocalKey = "agenda" | "challenges" | "queue" | "external-library";
function describe(key: LocalKey, data: unknown, name: GameName, it: boolean): string | null {
  if (!Array.isArray(data)) return null;
  if (key === "queue") return data.every(positive) ? data.map(id => name(id) + " (#" + id + ")").join("\n") : null;
  if (!data.every(row => row && typeof row.id === "string" && row.id) ||
      new Set(data.map(row => row.id)).size !== data.length) return null;
  if (key === "external-library") {
    if (!data.every((g: ExternalGame) => typeof g.name === "string" && typeof g.platform === "string" &&
        typeof g.file === "string" && typeof g.source === "string" && (g.steamId == null || positive(g.steamId)))) return null;
    return data.map((g: ExternalGame) => g.name + " (" + g.platform + ")" + (g.steamId ? " / " + name(g.steamId) : "")).join("\n");
  }
  if (key === "agenda") {
    if (!data.every((p: Appointment) => positive(p.gameId) && validDate(p.day) && typeof p.time === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) && positive(p.minutes) && p.minutes <= 1440 &&
        typeof p.note === "string" && typeof p.done === "boolean")) return null;
    return data.map((p: Appointment) => [name(p.gameId), p.day, p.time, p.minutes + " min", p.note,
      p.done && (it ? "Completato" : "Done")].filter(Boolean).join(" ")).join("\n");
  }
  const metrics = { play: it ? "Giochi" : "Games", minutes: "min", start: it ? "Iniziati" : "Started", finish: it ? "Finiti" : "Finished" };
  if (!data.every((g: Challenge) => typeof g.name === "string" && Object.hasOwn(metrics, g.metric) &&
      positive(g.target) && validDate(g.from) && validDate(g.to) && g.to >= g.from && (g.gameId == null || positive(g.gameId)))) return null;
  return data.map((g: Challenge) => [g.name, g.gameId && name(g.gameId), metrics[g.metric], g.target, g.from, "–", g.to]
    .filter(Boolean).join(" ")).join("\n");
}

export function localChange(account: string, key: LocalKey, raw: string | null, label: string, name: GameName, it: boolean) {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    const from = describe(key, data.value, name, it), to = describe(key, data.previous, name, it);
    if (from == null || to == null || from === to) return null;
    const at = positive(data.changedAt) ? data.changedAt : 0;
    const operation = captureCollectionOperation();
    const valid = () => active(account) && isCurrentProfile(operation);
    const option: RestoreOption = { label, from, to, apply() {
      const next = JSON.stringify({ ...data, value: data.previous, previous: data.value, changedAt: Date.now() });
      if (!valid() || !swapLocal(account, key, raw, next)) return null;
      return () => valid() && swapLocal(account, key, next, raw);
    } };
    return { at, option };
  } catch {
    return null;
  }
}

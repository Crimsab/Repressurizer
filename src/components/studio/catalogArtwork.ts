import { flushPersistence } from "../../lib/persistenceQueue";
import {
  useCustomArtworkStore, validateCustomArtworkUrl, type CustomArtworkOverride,
} from "../../stores/customArtworkStore";
import { nameKey, type Library } from "./catalogModel";

type Art = Pick<CustomArtworkOverride, "headerUrl" | "capsuleUrl">;
type Overrides = Record<number, Art>;
export type ArtChange = { id: number; before: Art; after: Art };
type Issue = "format" | "missing" | "ambiguous" | "url" | "duplicate" | "empty";
type Row = { target: string; header?: unknown; capsule?: unknown; restore?: boolean };
const equal = (a: Art, b: Art) => (a.headerUrl || "") === (b.headerUrl || "") &&
  (a.capsuleUrl || "") === (b.capsuleUrl || "");

export function exportArt(overrides: Overrides) {
  return JSON.stringify({ format: "repressurizer-artwork-1", images: Object.entries(overrides)
    .map(([id, art]) => ({ id: Number(id), header: art.headerUrl || "", capsule: art.capsuleUrl || "" })) }, null, 2);
}

function parseRows(text: string): Row[] {
  if (text.startsWith("{")) {
    const doc = JSON.parse(text);
    if (doc.format !== "repressurizer-artwork-1" || !Array.isArray(doc.images)) throw new Error();
    return doc.images.map((item: { id: number; header: string; capsule: string }) => {
      if (!Number.isSafeInteger(item.id) || item.id < 1 ||
          typeof item.header !== "string" || typeof item.capsule !== "string" ||
          !(item.header || item.capsule)) throw new Error();
      return { target: String(item.id), header: item.header, capsule: item.capsule, restore: true };
    });
  }
  return text.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const columns = line.split(line.includes("\t") ? "\t" : line.includes("|") ? "|" : ",").map(s => s.trim());
    if (columns.length < 2 || columns.length > 3 || (!columns[1] && !columns[2])) return { target: "" };
    return { target: columns[0], header: columns[1] || undefined, capsule: columns[2] || undefined };
  });
}

function validate(value: unknown, fallback?: string) {
  if (value === undefined) return fallback || "";
  if (typeof value !== "string" || /\s/.test(value)) return null;
  const url = validateCustomArtworkUrl(value);
  if (!url) return url;
  const parsed = new URL(url);
  return parsed.username || parsed.password || url.length > 2048 ? null : url;
}

export function previewArt(input: string, library: Library, overrides: Overrides) {
  const issues: { row: number; issue: Issue }[] = [];
  const changes: ArtChange[] = [];
  let rows: Row[];
  try { rows = parseRows(input.trim()); }
  catch { return { changes, issues: [{ row: 1, issue: "format" as const }] }; }
  if (!rows.length) issues.push({ row: 1, issue: "empty" });
  const names = new Map<string, number>();
  for (const game of Object.values(library)) {
    const name = nameKey(game.name);
    names.set(name, names.has(name) ? 0 : game.appid);
  }
  const seen = new Set<number>();
  rows.forEach(({ target, header, capsule, restore }, index) => {
    const report = (issue: Issue) => issues.push({ row: index + 1, issue });
    if (!target) return report("format");
    const id = /^\d+$/.test(target) ? Number(target) : names.get(nameKey(target));
    if (id === 0) return report("ambiguous");
    if (!id || !Number.isSafeInteger(id) || id < 1 || (!restore && !library[id])) return report("missing");
    if (seen.has(id)) return report("duplicate");
    seen.add(id);
    const before = overrides[id] ?? {};
    const headerUrl = validate(header, before.headerUrl);
    const capsuleUrl = validate(capsule, before.capsuleUrl);
    if (headerUrl === null || capsuleUrl === null) return report("url");
    const after = { headerUrl, capsuleUrl };
    if (!equal(before, after)) changes.push({ id, before, after });
  });
  return { changes, issues };
}

export const reverseArt = (changes: ArtChange[]) =>
  changes.map(({ id, before, after }) => ({ id, before: after, after: before }));

export function artCurrent(changes: ArtChange[], overrides: Overrides) {
  return changes.every(({ id, before }) => equal(overrides[id] ?? {}, before));
}

// The standalone browser preview has no Tauri persistence bridge. Share the
// in-memory overrides with Cover, without attempting a native write.
export function previewSessionArt(changes: ArtChange[]) {
  const store = useCustomArtworkStore;
  const overrides = { ...store.getState().overrides };
  if (!artCurrent(changes, overrides)) return "stale";
  for (const { id, after } of changes) {
    if (after.headerUrl || after.capsuleUrl) overrides[id] = { ...after, updatedAt: Date.now() };
    else delete overrides[id];
  }
  store.setState({ overrides });
  return "saved";
}

function writeArt(changes: ArtChange[]) {
  const store = useCustomArtworkStore.getState();
  for (const { id, after } of changes) {
    if (!after.headerUrl && !after.capsuleUrl) store.clearArtwork(id);
    else store.setArtwork(id, { headerUrl: after.headerUrl || "", capsuleUrl: after.capsuleUrl || "" });
  }
  return flushPersistence("custom_artwork.json");
}

export async function applyArt(changes: ArtChange[]) {
  const state = useCustomArtworkStore.getState();
  if (!state.hydrated || !artCurrent(changes, state.overrides)) return "stale";
  try {
    await writeArt(changes);
    return "saved";
  } catch {
    // Preserve edits from a different view that arrived during the failed write.
    const current = useCustomArtworkStore.getState().overrides;
    const rollback = reverseArt(changes).filter(change => artCurrent([change], current));
    try { await writeArt(rollback); return "reverted"; }
    catch { return "failed"; }
  }
}

import { normalizeGameTitleForIdentity } from "../../lib/gameIdentity";
import { isPlaceholderGameName } from "../../lib/libraryMerge";
import type { OwnedGame } from "../../lib/types";

export const externalKey = "external-library";
export const maxFiles = 250;
export const maxBytes = 4 * 1024 * 1024;
export const maxRows = 5000;

export type ImportSource = "Auto" | "Epic" | "GOG" | "Playnite";
export interface ExternalGame {
  id: string;
  name: string;
  platform: string;
  source: Exclude<ImportSource, "Auto"> | "CSV" | "JSON" | "TXT";
  file: string;
  externalId?: string;
  steamId?: number;
}

type SteamGame = Pick<OwnedGame, "appid" | "name" | "is_collection_only">;
type RecordData = Record<string, unknown>;
export type ImportBatch = { games: ExternalGame[]; invalid: number };
export class ImportError extends Error {
  constructor(public reason: "limit" | "format" | "empty" | "read", public file = "") {
    super(reason);
  }
}

// Keep non-Latin titles intact. The library's looser edition matcher is only
// suitable for Latin titles and only when it points to one Steam game.
export function titleKey(name: string) {
  return name.replace(/[®™©]/gu, "").normalize("NFKD").toLowerCase()
    .replace(/[\u0300-\u036f]/gu, "").replace(/&/gu, " and ")
    .replace(/['’]/gu, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

function editionKey(key: string) {
  // Avoid running the full suffix matcher for ordinary names. Pass the
  // canonical title so bracketed qualifiers like "(Demo)" aren't discarded.
  return / (?:edition|remaster|remastered)$/.test(key) && /^[a-z0-9 ]+$/.test(key)
    ? normalizeGameTitleForIdentity(key) : key;
}

export function steamIndex(games: SteamGame[]) {
  const owned = new Set<number>();
  const exact = new Map<string, number>();
  const loose = new Map<string, number>();
  function add(map: Map<string, number>, key: string, id: number) {
    if (key) map.set(key, map.has(key) && map.get(key) !== id ? 0 : id);
  }
  for (const game of games) {
    if (game.is_collection_only || game.appid <= 0) continue;
    owned.add(game.appid);
    if (isPlaceholderGameName(game.appid, game.name)) continue;
    const key = titleKey(game.name);
    add(exact, key, game.appid);
    add(loose, editionKey(key), game.appid);
  }
  return (name: string, explicit?: string) => {
    if (explicit) return /^\d+$/.test(explicit) && owned.has(Number(explicit)) ? Number(explicit) : undefined;
    const key = titleKey(name);
    return (exact.get(key) ?? loose.get(editionKey(key))) || undefined;
  };
}

function text(value: unknown): string {
  if (typeof value !== "string" && !Number.isSafeInteger(value)) return "";
  return String(value).replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
}
function field(key: string) {
  return key.toLowerCase().replace(/[\s_-]/g, "");
}
function fields(row: unknown): RecordData {
  if (!row || typeof row !== "object" || Array.isArray(row)) return {};
  const keys = Object.keys(row);
  if (keys.length > 256) throw new ImportError("limit");
  return Object.fromEntries(keys.map(k => [field(k), (row as RecordData)[k]]));
}
function label(value: unknown): string {
  if (Array.isArray(value)) value = value[0];
  return text(value) || text(fields(value).name);
}
const titleFields = ["displayname", "name", "title", "gamename", "gametitle", "game", "titolo", "nome"];

function platformName(value: string) {
  switch (field(value)) {
    case "epic": case "epicgames": case "epicgamesstore": case "egs": return "Epic Games";
    case "gog": case "gog.com": case "goggalaxy": return "GOG";
    case "steam": return "Steam";
    default: return value;
  }
}

function toGame(raw: unknown, file: string, format: "CSV" | "JSON" | "TXT", hint: ImportSource,
  match: ReturnType<typeof steamIndex>): ExternalGame | null {
  const row: RecordData = typeof raw === "string" ? { name: raw } : fields(raw);
  const name = titleFields.map(key => text(row[key])).find(Boolean);
  if (!name || name.length > 256 || !titleKey(name)) return null;
  let source: ExternalGame["source"] = format;
  if (hint !== "Auto") source = hint;
  else if (/\.item$/i.test(file) || row.catalogitemid || (row.displayname && row.appname)) source = "Epic";
  else if (/playnite/i.test(file) || row.pluginid || row.sourceid || (row.gameid && row.source)) source = "Playnite";
  else if (/^gog|\.info$/i.test(file) || row.gogid || row.rootgameid) source = "GOG";

  const store = label(row.source) || label(row.sourcename) || label(row.store) || label(row.launcher)
    || label(row.library) || label(row.platform) || label(row.platforms) || label(row.piattaforma);
  const platform = platformName(source === "Epic" || source === "GOG" ? source
    : store || (source === "Playnite" ? "Playnite" : "Other"));
  const externalId = text(row.catalogitemid) || text(row.gogid) || text(row.gameid)
    || text(row.productid) || text(row.appname) || text(row.appid) || text(row.id);
  if (externalId.length > 128 || platform.length > 64) return null;
  const steamId = match(name, text(row.steamappid) || text(row.steamid)
    || (platform === "Steam" ? text(row.gameid) || text(row.appid) : ""));
  const id = JSON.stringify([platform.toLowerCase(), externalId ? "id" : "title", externalId || titleKey(name)]);
  return { id, name, platform, source, file, externalId: externalId || undefined, steamId };
}

function jsonRows(data: string, file: string, hint: ImportSource): { rows: unknown[]; source: ImportSource } {
  let parsed: unknown;
  try { parsed = JSON.parse(data); } catch { throw new ImportError("format", file); }
  if (Array.isArray(parsed)) return { rows: parsed, source: hint };
  const obj = fields(parsed);
  for (const key of ["games", "products", "items", "library", "data", "results", "installationlist"]) {
    if (Array.isArray(obj[key])) {
      const source = hint === "Auto" && key === "products" ? "GOG" : hint;
      return { rows: obj[key], source };
    }
  }
  return { rows: [parsed], source: hint };
}

// CSV exports can contain quoted delimiters, doubled quotes and multiline fields.
function csvRows(data: string, file: string): RecordData[] {
  const directive = /^sep=([,;\t])\n/i.exec(data);
  if (directive) data = data.slice(directive[0].length);
  const header = data.trimStart().slice(0, 4096).split("\n", 1)[0];
  const delimiter = directive?.[1] ?? header.match(/[,;\t]/)?.[0] ?? ",";
  const rows: RecordData[] = [];
  let keys: string[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  for (let i = 0; i <= data.length; i++) {
    if (cell.length > 65536) throw new ImportError("limit", file);
    const ch = data[i] ?? "\n";
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (data[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === delimiter || ch === "\n") {
      row.push(cell.trim());
      if (row.length > 256) throw new ImportError("limit", file);
      cell = "";
      closed = false;
      if (ch !== "\n") continue;
      if (row.some(Boolean)) {
        if (!keys.length) {
          keys = row.map(field);
          if (!keys.some(k => titleFields.includes(k))) throw new ImportError("format", file);
        } else {
          rows.push(row.length === keys.length ? Object.fromEntries(keys.map((k, j) => [k, row[j]])) : {});
          if (rows.length > maxRows) throw new ImportError("limit", file);
        }
      }
      row = [];
    } else if (closed) {
      if (!/\s/.test(ch)) throw new ImportError("format", file);
    } else if (ch === '"' && !cell) quoted = true;
    else if (cell || !/\s/.test(ch)) cell += ch;
  }
  if (quoted) throw new ImportError("format", file);
  return rows;
}

export async function readImport(files: readonly Pick<File, "name" | "size" | "arrayBuffer">[],
  hint: ImportSource, match: ReturnType<typeof steamIndex>): Promise<ImportBatch> {
  if (files.length > maxFiles || files.reduce((total, file) => total + file.size, 0) > maxBytes)
    throw new ImportError("limit");
  const games: ExternalGame[] = [];
  let invalid = 0;
  for (const input of files) {
    const file = text(input.name.split(/[\\/]/).pop()).slice(-160);
    let data: string;
    try {
      const bytes = await input.arrayBuffer();
      data = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n");
    } catch { throw new ImportError("read", file); }
    if (!data.trim() || data.includes("\0")) throw new ImportError("format", file);
    const format = /\.(json|item|info)$/i.test(file) ? "JSON"
      : /\.(csv|tsv)$/i.test(file) ? "CSV" : /\.txt$/i.test(file) ? "TXT" : null;
    if (!format) throw new ImportError("format", file);
    const { rows, source } = format === "JSON" ? jsonRows(data, file, hint)
      : { rows: format === "CSV" ? csvRows(data, file) : data.trim().split(/\n+/g, maxRows + 1), source: hint };
    if (rows.length + games.length + invalid > maxRows) throw new ImportError("limit", file);
    for (const row of rows) {
      const game = toGame(row, file, format, source, match);
      if (game) games.push(game);
      else invalid++;
    }
  }
  if (!games.length) throw new ImportError("empty");
  return { games, invalid };
}

// A second store is another copy. Separate IDs on the same store may be
// different editions, so fall back to title only when at least one ID is absent.
export function planImport(current: ExternalGame[], incoming: ExternalGame[]) {
  const ids = new Set<string>();
  const titles = new Set<string>();
  const withoutId = new Set<string>();
  const additions: ExternalGame[] = [];
  const duplicates: ExternalGame[] = [];
  function remember(game: ExternalGame) {
    const key = JSON.stringify([game.platform.toLowerCase(), titleKey(game.name)]);
    if (ids.has(game.id) || (game.externalId ? withoutId : titles).has(key)) return false;
    ids.add(game.id);
    titles.add(key);
    if (!game.externalId) withoutId.add(key);
    return true;
  }
  current.forEach(remember);
  for (const game of incoming) (remember(game) ? additions : duplicates).push(game);
  return { additions, duplicates };
}

export interface LibraryEntry {
  name: string;
  steamId?: number;
  copies: ExternalGame[];
  platforms: string[];
  search: string;
}
export type LibraryScope = "all" | "imported" | "linked";

export function filterEntries(entries: LibraryEntry[], scope: LibraryScope, platform: string, search: string) {
  const query = titleKey(search);
  return entries.filter(game => {
    if (scope !== "all" && !game.copies.length) return false;
    if (scope === "linked" && !game.steamId) return false;
    if (platform && !game.platforms.includes(platform)) return false;
    return !query || game.search.includes(query);
  });
}

// Link copies only in this view. The Steam store and the original imported
// records stay separate, including when a previously linked game disappears.
export function libraryEntries(steam: SteamGame[], external: ExternalGame[]): LibraryEntry[] {
  const games = new Map<number | string, LibraryEntry>();
  for (const game of steam) {
    if (game.is_collection_only) continue;
    games.set(game.appid, {
      name: game.name, steamId: game.appid, copies: [], platforms: ["Steam"], search: titleKey(game.name),
    });
  }
  for (const game of external) {
    const linked = game.steamId && games.get(game.steamId);
    if (linked) {
      linked.copies.push(game);
      if (!linked.platforms.includes(game.platform)) linked.platforms.push(game.platform);
      if (game.name !== linked.name) linked.search += " " + titleKey(game.name);
    } else {
      games.set(game.id, { name: game.name, copies: [game], platforms: [game.platform], search: titleKey(game.name) });
    }
  }
  return Array.from(games.values());
}

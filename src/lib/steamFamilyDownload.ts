import type { FamilyLibraryApp, FamilyLibraryResult } from "./tauri";

// CFamilyGroups_GetSharedLibraryApps_Request: family_groupid=0 (current family),
// include_own, include_excluded and include_non_games. Steam returns protobuf.
// https://github.com/SteamDatabase/Protobufs/blob/master/webui/service_familygroups.proto
export const STEAM_FAMILY_DOWNLOAD_URL =
  "https://store.steampowered.com/um/FamilyGroups/GetSharedLibraryApps/?input_protobuf_encoded=CQAAAAAAAAAAEAEYATgB";

const MAX_FILE_BYTES = 16 * 1024 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });

function invalid(): never {
  throw new Error("Invalid Steam Family download");
}

// Only the integer, fixed-width and length-delimited fields used by this message.
class Reader {
  private cursor = 0;
  private view: DataView;

  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get done() {
    return this.cursor === this.view.byteLength;
  }

  uint32(): number {
    let n = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = this.view.getUint8(this.cursor++);
      if (shift === 28 && byte > 15) invalid();
      n += (byte & 127) * 2 ** shift;
      if (byte < 128) return n;
    }
    return invalid();
  }

  steamId() {
    const id = this.view.getBigUint64(this.cursor, true);
    this.cursor += 8;
    return id.toString();
  }

  bytes(length = this.uint32()) {
    if (length > this.view.byteLength - this.cursor) invalid();
    const data = new Uint8Array(this.view.buffer, this.view.byteOffset + this.cursor, length);
    this.cursor += length;
    return data;
  }

  skip(tag: number) {
    if (tag < 8) invalid();
    switch (tag & 7) {
      case 0: this.uint32(); break;
      case 1: this.bytes(8); break;
      case 2: this.bytes(); break;
      case 5: this.bytes(4); break;
      default: invalid();
    }
  }
}

function readApp(row: Reader, account: string): FamilyLibraryApp {
  const owners: string[] = [];
  let id = 0, type = 1, excluded = 0, lastPlayed = 0, playtime = 0;
  let name: string | null = null, icon: string | null = null;
  while (!row.done) {
    const tag = row.uint32();
    switch (tag) {
      case 8: id = row.uint32(); break;
      case 17: owners.push(row.steamId()); break;
      case 18: {
        const packed = new Reader(row.bytes());
        while (!packed.done && owners.length < 64) owners.push(packed.steamId());
        if (!packed.done) invalid();
        break;
      }
      case 50: name = decoder.decode(row.bytes()); break;
      case 74: icon = decoder.decode(row.bytes()); break;
      case 80: excluded = row.uint32(); break;
      case 96: lastPlayed = row.uint32(); break;
      case 104: playtime = row.uint32(); break;
      case 112: type = row.uint32(); break;
      default: row.skip(tag);
    }
    if (owners.length > 64) invalid();
  }
  if (!id || (name?.length ?? 0) > 4096) invalid();
  if (icon && !/^[a-f0-9]{40}$/i.test(icon)) icon = null;
  const owned = owners.includes(account);
  return {
    appid: id, name, owner_steamids: owners, exclude_reason: excluded,
    playtime_forever: playtime, rtime_last_played: lastPlayed, img_icon_hash: icon,
    app_type: type, is_non_game: type !== 0 && type !== 1,
    is_owned_by_current_user: owned,
    is_family_shared: !owned && !excluded && owners.length > 0,
  };
}

export async function readSteamFamilyDownload(
  file: Blob, account: string, includeNonGames: boolean,
): Promise<FamilyLibraryResult> {
  if (!file.size || file.size > MAX_FILE_BYTES || !account) invalid();
  const reader = new Reader(new Uint8Array(await file.arrayBuffer()));
  const apps: FamilyLibraryApp[] = [];
  const ids = new Set<number>();
  let owner = "";
  let nonGames = 0;
  while (!reader.done) {
    const tag = reader.uint32();
    if (tag === 10) {
      const app = readApp(new Reader(reader.bytes()), account);
      if (ids.has(app.appid) || ids.size >= 100_000) invalid();
      ids.add(app.appid);
      if (app.is_non_game) nonGames++;
      if (includeNonGames || !app.is_non_game) apps.push(app);
    } else if (tag === 17) {
      if (owner) invalid();
      owner = reader.steamId();
    } else {
      reader.skip(tag);
    }
  }
  if (owner !== account || !ids.size) invalid();
  return {
    auth_used: "file", family_groupid: null, owner_steamid: owner,
    total_apps: apps.length, non_game_apps: nonGames,
    owned_apps: apps.filter((app) => app.is_owned_by_current_user).length,
    shared_apps: apps.filter((app) => app.is_family_shared).length,
    excluded_apps: apps.filter((app) => app.exclude_reason !== 0).length,
    playtime_entries: 0, playtime_unavailable_reason: "file", apps,
  };
}

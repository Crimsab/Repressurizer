// Browser-only portable bundles. Files are downloaded one at a time and are
// never extracted to a directory. The checksum covers names, game and bytes.
const magic = new TextEncoder().encode("RPSAVE1\n");
const maxBytes = 16 * 1024 * 1024;
const maxHeader = 64 * 1024;
const maxFiles = 128;
const prefixSize = magic.length + 32;
const octetStream = { type: "application/octet-stream" };

export type ManualSave = { name: string; data: Blob };
type Entry = { name: string; size: number };

function check(entries: Entry[]) {
  if (!Array.isArray(entries) || !entries.length || entries.length > maxFiles) throw Error("manualLimit");
  let total = 0;
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry.name !== "string" || !Number.isSafeInteger(entry.size) || entry.size < 0) throw Error("corrupt");
    const { name, size } = entry;
    const key = name.normalize().toLocaleLowerCase("en-US");
    if (!name || name.length > 255 || /[\\/:*?"<>|. ]$/u.test(name) || /[\\/:*?"<>|\p{Cc}\p{Cf}]/u.test(name)
      || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/iu.test(name) || seen.has(key)) throw Error("unsafe");
    seen.add(key);
    total += size;
    if (total > maxBytes) throw Error("manualLimit");
  }
}

async function hash(blob: Blob) {
  if (!globalThis.crypto?.subtle) throw Error("crypto");
  return new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
}

export async function packSaves(game: number, files: File[]) {
  check(files);
  const entries = files.map(({ name, size }) => ({ name, size }));
  const header = new TextEncoder().encode(JSON.stringify({ game, entries }));
  if (header.length > maxHeader) throw Error("manualLimit");
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0, header.length);
  const body = new Blob([size, header, ...files]);
  return new Blob([magic, await hash(body), body], octetStream);
}

export async function unpackSaves(game: number, archive: Blob): Promise<ManualSave[]> {
  if (archive.size > maxBytes + maxHeader + prefixSize + 4) throw Error("manualLimit");
  if (archive.size < prefixSize + 4) throw Error("corrupt");
  const prefix = new Uint8Array(await archive.slice(0, prefixSize).arrayBuffer());
  if (!magic.every((byte, i) => prefix[i] === byte)) throw Error("corrupt");
  const body = archive.slice(prefixSize);
  if (!(await hash(body)).every((byte, i) => prefix[magic.length + i] === byte)) throw Error("corrupt");
  const length = new DataView(await body.slice(0, 4).arrayBuffer()).getUint32(0);
  if (length > maxHeader || length + 4 > body.size) throw Error("corrupt");
  let header: { game: number; entries: Entry[] };
  try { header = JSON.parse(await body.slice(4, length + 4).text()); }
  catch { throw Error("corrupt"); }
  if (!header || !Number.isSafeInteger(header.game)) throw Error("corrupt");
  if (header.game !== game) throw Error("wrongGame");
  check(header.entries);
  let offset = 4 + length;
  const result = header.entries.map(({ name, size }) => {
    const data = body.slice(offset, offset + size, octetStream.type);
    offset += size;
    return { name, data };
  });
  if (offset !== body.size) throw Error("corrupt");
  return result;
}

export function downloadSave(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

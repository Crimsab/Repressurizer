import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readReleaseAsset, viewRelease } from "./github-release";
import { option } from "./release-channel";
import { parseChecksums } from "./verify-published-release";

export const CHECKSUMS_FILE = "SHA256SUMS.txt";

/** Lists the new files and keeps the entries of the ones another job already published in the same release. */
export function mergeChecksums(options: { artifactsDirectory: string; published: { assets: string[]; checksums: string } | null }): string {
  const sums = new Map<string, string>();
  for (const [name, digest] of parseChecksums(options.published?.checksums ?? "")) {
    if (options.published?.assets.includes(name)) sums.set(name, digest);
  }
  for (const name of readdirSync(options.artifactsDirectory)) {
    if (name === CHECKSUMS_FILE) continue;
    sums.set(name, createHash("sha256").update(readFileSync(join(options.artifactsDirectory, name))).digest("hex"));
  }
  return [...sums].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, digest]) => `${digest}  ${name}\n`).join("");
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const repository = option(argv, "repo");
  const tag = option(argv, "tag");
  const artifactsDirectory = option(argv, "artifacts");
  const release = viewRelease(repository, tag);
  const published = release && {
    assets: release.assets,
    checksums: release.assets.includes(CHECKSUMS_FILE) ? readReleaseAsset(repository, tag, CHECKSUMS_FILE) : "",
  };
  const checksums = mergeChecksums({ artifactsDirectory, published });
  writeFileSync(join(artifactsDirectory, CHECKSUMS_FILE), checksums, "utf8");
  process.stdout.write(checksums);
}

import { spawnSync } from "node:child_process";

const run = (args: string[]) => {
  const result = spawnSync("gh", args, { encoding: "utf8", timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  return result;
};

export function gh(args: string[]): string {
  const result = run(args);
  if (result.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

/** Reads a release, or the latest one without a tag. Only a confirmed absence returns null; other errors throw. */
export function viewRelease(repository: string, tag?: string): { tagName: string; assets: string[] } | null {
  const result = run(["release", "view", ...(tag ? [tag] : []), "--repo", repository, "--json", "tagName,assets"]);
  if (result.status === 0) {
    const release = JSON.parse(result.stdout) as { tagName: string; assets: { name: string }[] };
    return { tagName: release.tagName, assets: release.assets.map((asset) => asset.name) };
  }
  if (/release not found/i.test(result.stderr)) return null;
  throw new Error(`gh release view failed: ${result.stderr.trim()}`);
}

export const readReleaseAsset = (repository: string, tag: string, name: string) =>
  gh(["release", "download", tag, "--repo", repository, "--pattern", name, "--output", "-"]);

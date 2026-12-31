import { existsSync } from "node:fs";
import { join } from "node:path";
import { gh, readReleaseAsset, viewRelease } from "./github-release";
import { compareReleaseVersions, option, optionValues, releasePlatforms } from "./release-channel";

export interface ManifestRegistry {
  /** Names of the manifests already in the registry, or null when it does not exist yet. */
  assets(): string[] | null;
  create(): void;
  read(name: string): string;
  upload(path: string): void;
}

/**
 * Tells installed apps about a release. Platforms are published at different times, so a slow build can finish
 * after a newer release: that manifest stays as it is, otherwise the app would be offered an older version.
 */
export function publishChannelManifests(options: {
  registry: ManifestRegistry;
  directory: string;
  version: string;
  channel: string;
  platforms: string[];
}): { published: string[]; skipped: string[] } {
  const names = options.platforms.map((platform) => `${platform}-${options.channel}.json`);
  const missing = names.find((name) => !existsSync(join(options.directory, name)));
  if (missing) throw new Error(`Channel manifest ${missing} was not built`);

  const existing = options.registry.assets();
  if (existing === null) options.registry.create();
  const published: string[] = [];
  const skipped: string[] = [];
  for (const name of names) {
    if (existing?.includes(name)) {
      const current = JSON.parse(options.registry.read(name)) as { version?: unknown };
      if (typeof current.version === "string" && compareReleaseVersions(current.version, options.version) > 0) {
        skipped.push(name);
        continue;
      }
    }
    options.registry.upload(join(options.directory, name));
    published.push(name);
  }
  return { published, skipped };
}

function githubRegistry(repository: string, tag: string): ManifestRegistry {
  return {
    assets: () => viewRelease(repository, tag)?.assets ?? null,
    create: () => void gh([
      "release", "create", tag, "--repo", repository, "--prerelease", "--latest=false",
      "--title", "Repressurizer updater channel manifests",
      "--notes", "Machine-readable signed updater manifests. Use the normal versioned releases for downloads and release notes.",
    ]),
    read: (name) => readReleaseAsset(repository, tag, name),
    upload: (path) => void gh(["release", "upload", tag, path, "--repo", repository, "--clobber"]),
  };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const { published, skipped } = publishChannelManifests({
    registry: githubRegistry(option(argv, "repo"), optionValues(argv, "registry")[0] ?? "updater-manifests"),
    directory: option(argv, "dir"),
    version: option(argv, "version"),
    channel: option(argv, "channel"),
    platforms: releasePlatforms(optionValues(argv, "platform")),
  });
  for (const name of published) console.log(`Published ${name}`);
  for (const name of skipped) console.log(`::warning::${name} already announces a newer version and was not changed`);
}

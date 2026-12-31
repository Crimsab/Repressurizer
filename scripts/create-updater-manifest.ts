import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { option, optionValues, releasePlatforms } from "./release-channel";

/** One universal archive serves both Mac architectures. */
const UPDATER_ASSETS: Record<string, RegExp> = {
  "windows-x86_64": /^Repressurizer_.*\.msi$/,
  "linux-x86_64": /\.AppImage$/,
  "darwin-aarch64": /\.app\.tar\.gz$/,
  "darwin-x86_64": /\.app\.tar\.gz$/,
};

export function createUpdaterManifest(options: {
  artifactsDirectory: string;
  repository: string;
  tag: string;
  version: string;
  platforms: string[];
  now?: Date;
}) {
  const files = readdirSync(options.artifactsDirectory);
  const platforms = Object.fromEntries(options.platforms.map((platform) => {
    const assets = files.filter((name) => UPDATER_ASSETS[platform].test(name));
    if (assets.length !== 1) throw new Error(`Expected one updater file for ${platform}, found ${assets.length}`);
    const signaturePath = join(options.artifactsDirectory, `${assets[0]}.sig`);
    if (!existsSync(signaturePath)) throw new Error(`Missing updater signature for ${assets[0]}`);
    return [platform, {
      signature: readFileSync(signaturePath, "utf8").trim(),
      url: `https://github.com/${options.repository}/releases/download/${options.tag}/${encodeURIComponent(assets[0])}`,
    }];
  }));
  return {
    version: options.version,
    notes: "Modern Steam library management, inspired by Depressurizer.",
    pub_date: (options.now ?? new Date()).toISOString(),
    platforms,
  };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const manifest = createUpdaterManifest({
    artifactsDirectory: option(argv, "artifacts"),
    repository: option(argv, "repo"),
    tag: option(argv, "tag"),
    version: option(argv, "version"),
    platforms: releasePlatforms(optionValues(argv, "platform")),
  });
  writeFileSync(option(argv, "out"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`Wrote the updater manifest for ${Object.keys(manifest.platforms).join(", ")}`);
}

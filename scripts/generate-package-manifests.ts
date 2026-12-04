#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface PackageManifestInput {
  version: string;
  repository?: string;
  windowsMsiSha256: string;
  macosDmgSha256: string;
  releaseDate?: string;
}

export interface GeneratedPackageManifests {
  winget: {
    versionYaml: string;
    installerYaml: string;
    localeYaml: string;
  };
  homebrewCask: string;
}

const DEFAULT_REPOSITORY = "Crimsab/Repressurizer";
const SHA256_RE = /^[a-f0-9]{64}$/i;

export function parseSha256Sums(contents: string): Map<string, string> {
  const checksums = new Map<string, string>();
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const filename = match[2].trim().replace(/^\.\//, "");
    checksums.set(filename, hash);
  }
  return checksums;
}

export function normalizeVersion(rawVersion: string): string {
  const version = rawVersion.trim().replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Invalid semantic version: ${rawVersion}`);
  }
  return version;
}

export function extractReleaseChecksums(
  rawVersion: string,
  sha256SumsContent: string,
): { windowsMsiSha256: string; macosDmgSha256: string } {
  const version = normalizeVersion(rawVersion);
  const sums = parseSha256Sums(sha256SumsContent);
  const msiName = `Repressurizer_${version}_x64_en-US.msi`;
  const dmgName = `Repressurizer_${version}_universal.dmg`;
  const windowsMsiSha256 = sums.get(msiName);
  const macosDmgSha256 = sums.get(dmgName);
  if (!windowsMsiSha256) {
    throw new Error(`Missing SHA-256 entry for ${msiName}`);
  }
  if (!macosDmgSha256) {
    throw new Error(`Missing SHA-256 entry for ${dmgName}`);
  }
  return { windowsMsiSha256, macosDmgSha256 };
}

function assertSha256(label: string, value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!SHA256_RE.test(normalized)) {
    throw new Error(`Invalid SHA-256 checksum for ${label}: ${value}`);
  }
  return normalized;
}

export function generatePackageManifests(input: PackageManifestInput): GeneratedPackageManifests {
  const version = normalizeVersion(input.version);
  const repository = (input.repository ?? DEFAULT_REPOSITORY).trim();
  const msiSha = assertSha256("Windows MSI", input.windowsMsiSha256);
  const dmgSha = assertSha256("macOS DMG", input.macosDmgSha256);
  const releaseTag = `v${version}`;
  const msiUrl = `https://github.com/${repository}/releases/download/${releaseTag}/Repressurizer_${version}_x64_en-US.msi`;
  const releaseNotesUrl = `https://github.com/${repository}/releases/tag/${releaseTag}`;
  const releaseDateLine = input.releaseDate ? `ReleaseDate: ${input.releaseDate}\n` : "";

  const versionYaml = [
    "# yaml-language-server: $schema=https://aka.ms/winget-manifest.version.1.10.0.schema.json",
    "PackageIdentifier: Crimsab.Repressurizer",
    `PackageVersion: ${version}`,
    "DefaultLocale: en-US",
    "ManifestType: version",
    "ManifestVersion: 1.10.0",
    "",
  ].join("\n");

  const installerYaml = [
    "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.10.0.schema.json",
    "PackageIdentifier: Crimsab.Repressurizer",
    `PackageVersion: ${version}`,
    "InstallerLocale: en-US",
    "InstallerType: wix",
    "Scope: machine",
    "UpgradeBehavior: install",
    `${releaseDateLine.trimEnd()}`.trim(),
    "Installers:",
    "- Architecture: x64",
    `  InstallerUrl: ${msiUrl}`,
    `  InstallerSha256: ${msiSha.toUpperCase()}`,
    "ManifestType: installer",
    "ManifestVersion: 1.10.0",
    "",
  ]
    .filter((line, idx, arr) => line !== "" || idx === arr.length - 1)
    .join("\n");

  const localeYaml = [
    "# yaml-language-server: $schema=https://aka.ms/winget-manifest.defaultLocale.1.10.0.schema.json",
    "PackageIdentifier: Crimsab.Repressurizer",
    `PackageVersion: ${version}`,
    "PackageLocale: en-US",
    "Publisher: Crimsab",
    `PublisherUrl: https://github.com/${repository.split("/")[0]}`,
    `PublisherSupportUrl: https://github.com/${repository}/issues`,
    "PackageName: Repressurizer",
    `PackageUrl: https://github.com/${repository}`,
    "License: GPL-3.0-only",
    `LicenseUrl: https://github.com/${repository}/blob/main/LICENSE`,
    "ShortDescription: Modern Steam library organizer, collection manager, and backlog companion.",
    "Tags:",
    "- steam",
    "- games",
    "- library",
    "- collections",
    "- backlog",
    `ReleaseNotesUrl: ${releaseNotesUrl}`,
    "ManifestType: defaultLocale",
    "ManifestVersion: 1.10.0",
    "",
  ].join("\n");

  const homebrewCask = [
    'cask "repressurizer" do',
    `  version "${version}"`,
    `  sha256 "${dmgSha}"`,
    "",
    `  url "https://github.com/${repository}/releases/download/v#{version}/Repressurizer_#{version}_universal.dmg"`,
    '  name "Repressurizer"',
    '  desc "Modern Steam library organizer, collection manager, and backlog companion"',
    `  homepage "https://github.com/${repository}"`,
    "",
    "  livecheck do",
    "    url :url",
    "    strategy :github_latest",
    "  end",
    "",
    '  app "Repressurizer.app"',
    "",
    "  zap trash: [",
    '    "~/Library/Application Support/com.repressurizer.app",',
    '    "~/Library/Caches/com.repressurizer.app",',
    '    "~/Library/Preferences/com.repressurizer.app.plist",',
    "  ]",
    "end",
    "",
  ].join("\n");

  return {
    winget: {
      versionYaml,
      installerYaml,
      localeYaml,
    },
    homebrewCask,
  };
}

export function writePackageManifests(outDir: string, version: string, manifests: GeneratedPackageManifests) {
  const wingetDir = join(outDir, "winget", "c", "Crimsab", "Repressurizer", version);
  const caskDir = join(outDir, "homebrew", "Casks");
  mkdirSync(wingetDir, { recursive: true });
  mkdirSync(caskDir, { recursive: true });

  writeFileSync(join(wingetDir, "Crimsab.Repressurizer.yaml"), manifests.winget.versionYaml, "utf8");
  writeFileSync(join(wingetDir, "Crimsab.Repressurizer.installer.yaml"), manifests.winget.installerYaml, "utf8");
  writeFileSync(join(wingetDir, "Crimsab.Repressurizer.locale.en-US.yaml"), manifests.winget.localeYaml, "utf8");
  writeFileSync(join(caskDir, "repressurizer.rb"), manifests.homebrewCask, "utf8");
}

function parseCliArgs(argv: string[]) {
  let version = "";
  let checksumsPath = "";
  let outDir = "dist/package-manifests";
  let repository = DEFAULT_REPOSITORY;
  let releaseDate: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--version" && next) {
      version = next;
      i += 1;
    } else if (arg === "--checksums" && next) {
      checksumsPath = next;
      i += 1;
    } else if (arg === "--out" && next) {
      outDir = next;
      i += 1;
    } else if (arg === "--repo" && next) {
      repository = next;
      i += 1;
    } else if (arg === "--release-date" && next) {
      releaseDate = next;
      i += 1;
    }
  }
  return { version, checksumsPath, outDir, repository, releaseDate };
}

if (import.meta.main) {
  const args = parseCliArgs(process.argv.slice(2));
  if (!args.version || !args.checksumsPath) {
    console.error(
      "Usage: bun scripts/generate-package-manifests.ts --version <semver> --checksums <SHA256SUMS.txt> [--out <dir>] [--repo <owner/name>] [--release-date <YYYY-MM-DD>]",
    );
    process.exit(1);
  }
  const version = normalizeVersion(args.version);
  const shaContents = readFileSync(resolve(args.checksumsPath), "utf8");
  const { windowsMsiSha256, macosDmgSha256 } = extractReleaseChecksums(version, shaContents);
  const manifests = generatePackageManifests({
    version,
    repository: args.repository,
    windowsMsiSha256,
    macosDmgSha256,
    releaseDate: args.releaseDate,
  });
  const targetDir = resolve(args.outDir);
  writePackageManifests(targetDir, version, manifests);
  console.log(`Generated WinGet and Homebrew Cask manifests for v${version} in ${targetDir}`);
}

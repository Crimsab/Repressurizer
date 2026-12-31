import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createUpdaterManifest } from "./create-updater-manifest";
import { publishChannelManifests, type ManifestRegistry } from "./publish-channel-manifests";

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function directoryWith(files: string[]) {
  const directory = mkdtempSync(join(tmpdir(), "repressurizer-publish-"));
  temporaryDirectories.push(directory);
  for (const file of files) writeFileSync(join(directory, file), `content of ${file}\n`, "utf8");
  return directory;
}

function registry(versions: Record<string, string> | null) {
  const calls: string[] = [];
  const fake: ManifestRegistry = {
    assets: () => versions && Object.keys(versions),
    create: () => void calls.push("create"),
    read: (name) => JSON.stringify({ version: versions?.[name] }),
    upload: (path) => void calls.push(basename(path)),
  };
  return { calls, fake };
}

const macs = ["darwin-aarch64", "darwin-x86_64"];
const macManifests = macs.map((platform) => `${platform}-stable.json`);
const publish = (fake: ManifestRegistry, files = macManifests) =>
  publishChannelManifests({ registry: fake, directory: directoryWith(files), version: "1.5.1", channel: "stable", platforms: macs });

describe("publishing one platform at a time", () => {
  it("announces macOS later without touching Windows and Linux", () => {
    const { calls, fake } = registry({ "windows-x86_64-stable.json": "1.5.1", "darwin-aarch64-stable.json": "1.5.0", "darwin-x86_64-stable.json": "1.5.0" });
    expect(publish(fake)).toEqual({ published: macManifests, skipped: [] });
    expect(calls).toEqual(macManifests);
  });

  it("never replaces a newer announcement when an older build finishes last", () => {
    const { calls, fake } = registry({ "darwin-aarch64-stable.json": "1.5.2", "darwin-x86_64-stable.json": "1.5.0" });
    expect(publish(fake)).toEqual({ published: ["darwin-x86_64-stable.json"], skipped: ["darwin-aarch64-stable.json"] });
    expect(calls).toEqual(["darwin-x86_64-stable.json"]);
  });

  it("publishes nothing when a manifest is missing", () => {
    const { calls, fake } = registry(null);
    expect(() => publish(fake, [macManifests[0]])).toThrow(/darwin-x86_64-stable\.json was not built/);
    expect(calls).toEqual([]);
  });

  it("creates the registry the first time", () => {
    const { calls, fake } = registry(null);
    publish(fake);
    expect(calls).toEqual(["create", ...macManifests]);
  });
});

describe("updater manifest creation", () => {
  const base = { repository: "Crimsab/Repressurizer", tag: "v1.5.1", version: "1.5.1" };

  it("lists only the requested platforms and shares the universal Mac archive", () => {
    const artifactsDirectory = directoryWith(["Repressurizer.app.tar.gz", "Repressurizer.app.tar.gz.sig", "Repressurizer_1.5.1_universal.dmg"]);
    const manifest = createUpdaterManifest({ ...base, artifactsDirectory, platforms: macs });
    expect(Object.keys(manifest.platforms)).toEqual(macs);
    expect(manifest.platforms["darwin-x86_64"]).toEqual({
      signature: "content of Repressurizer.app.tar.gz.sig",
      url: "https://github.com/Crimsab/Repressurizer/releases/download/v1.5.1/Repressurizer.app.tar.gz",
    });
    expect(() => createUpdaterManifest({ ...base, artifactsDirectory, platforms: ["windows-x86_64"] })).toThrow(/found 0/);
  });

  it("refuses an unsigned update", () => {
    const artifactsDirectory = directoryWith(["Repressurizer_1.5.1_amd64.AppImage"]);
    expect(() => createUpdaterManifest({ ...base, artifactsDirectory, platforms: ["linux-x86_64"] })).toThrow(/Missing updater signature/);
  });
});

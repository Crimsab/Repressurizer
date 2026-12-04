import { describe, expect, it } from "vitest";
import {
  extractReleaseChecksums,
  generatePackageManifests,
  parseSha256Sums,
} from "./generate-package-manifests";

const MSI_SHA = "a".repeat(64);
const DMG_SHA = "b".repeat(64);

describe("generate-package-manifests", () => {
  it("parses SHA256SUMS.txt entries and extracts Windows MSI and macOS DMG hashes", () => {
    const raw = [
      `${MSI_SHA}  Repressurizer_0.8.10_x64_en-US.msi`,
      `${DMG_SHA} *./Repressurizer_0.8.10_universal.dmg`,
    ].join("\n");

    const map = parseSha256Sums(raw);
    expect(map.size).toBe(2);
    expect(extractReleaseChecksums("0.8.10", raw)).toEqual({
      windowsMsiSha256: MSI_SHA,
      macosDmgSha256: DMG_SHA,
    });
    expect(extractReleaseChecksums("v0.8.10", raw)).toEqual({
      windowsMsiSha256: MSI_SHA,
      macosDmgSha256: DMG_SHA,
    });
  });

  it("generates valid WinGet YAML manifests and Homebrew Cask definition", () => {
    const manifests = generatePackageManifests({
      version: "0.8.10",
      windowsMsiSha256: MSI_SHA,
      macosDmgSha256: DMG_SHA,
      releaseDate: "2026-12-04",
    });

    expect(manifests.winget.versionYaml).toContain("PackageIdentifier: Crimsab.Repressurizer");
    expect(manifests.winget.versionYaml).toContain("PackageVersion: 0.8.10");
    expect(manifests.winget.installerYaml).toContain("InstallerType: wix");
    expect(manifests.winget.installerYaml).toContain("ReleaseDate: 2026-12-04");
    expect(manifests.winget.installerYaml).toContain(
      "InstallerUrl: https://github.com/Crimsab/Repressurizer/releases/download/v0.8.10/Repressurizer_0.8.10_x64_en-US.msi",
    );
    expect(manifests.winget.installerYaml).toContain(`InstallerSha256: ${MSI_SHA.toUpperCase()}`);
    expect(manifests.winget.localeYaml).toContain("License: GPL-3.0-only");

    expect(manifests.homebrewCask).toContain('cask "repressurizer" do');
    expect(manifests.homebrewCask).toContain('version "0.8.10"');
    expect(manifests.homebrewCask).toContain(`sha256 "${DMG_SHA}"`);
    expect(manifests.homebrewCask).toContain('app "Repressurizer.app"');
  });

  it("rejects invalid semver or checksums", () => {
    expect(() =>
      generatePackageManifests({
        version: "not-a-version",
        windowsMsiSha256: MSI_SHA,
        macosDmgSha256: DMG_SHA,
      }),
    ).toThrow(/Invalid semantic version/);

    expect(() =>
      generatePackageManifests({
        version: "0.8.10",
        windowsMsiSha256: "short",
        macosDmgSha256: DMG_SHA,
      }),
    ).toThrow(/Invalid SHA-256/);
  });
});

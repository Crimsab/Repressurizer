import { describe, expect, it } from "vitest";
import { readSteamFamilyDownload } from "./steamFamilyDownload";

// Synthetic CFamilyGroups_GetSharedLibraryApps_Response serialized by protoc
// using SteamDatabase/Protobufs webui/service_familygroups.proto.
const response = Uint8Array.from(atob(
  "Ch8I7AQRAExeAgEAEAERAUxeAgEAEAEyCFBvcnRhbCAyChoIKhEBTF4CAQAQATIFQ2Fmw6lggMO7wgZoWgoXCGQRAUxeAgEAEAEyCEV4Y2x1ZGVkUAMKFAjIAREBTF4CAQAQATIEVG9vbHACEQBMXgIBABAB"
), (char) => char.charCodeAt(0));

// The final fixed64 in the fixture identifies the signed-in account.
const account = new DataView(response.buffer).getBigUint64(response.length - 8, true).toString();

describe("Steam Family library download", () => {
  it("preserves Steam IDs and distinguishes owners, exclusions and tools", async () => {
    const file = new Blob([response]);
    const result = await readSteamFamilyDownload(file, account, false);
    expect(result).toMatchObject({
      owner_steamid: account, total_apps: 3, shared_apps: 1, owned_apps: 1,
      excluded_apps: 1, non_game_apps: 1,
      apps: [
        { appid: 620, is_owned_by_current_user: true, is_family_shared: false },
        { appid: 42, is_family_shared: true, name: "Café", playtime_forever: 90, rtime_last_played: 1750000000 },
        { appid: 100, is_family_shared: false, exclude_reason: 3 },
      ],
    });
    const withTools = await readSteamFamilyDownload(file, account, true);
    expect(withTools.apps[3]).toMatchObject({ appid: 200, is_non_game: true });
    expect(withTools.shared_apps).toBe(2);
  });

  it("rejects another account even if its Steam ID differs by just one", async () => {
    await expect(readSteamFamilyDownload(new Blob([response]), (BigInt(account) + 1n).toString(), true)).rejects.toThrow();
  });

  it.each([
    new Blob(),
    new Blob(["<html>Steam sign-in</html>"]),
    new Blob([response.slice(0, -1)]),
    new Blob([response.slice(0, -9)]),
    new Blob([response, response]),
    new Blob([new Uint8Array([10, 255, 255, 255, 255, 255, 255])]),
  ])("rejects empty or malformed downloads", async (file) => {
    await expect(readSteamFamilyDownload(file, account, false)).rejects.toThrow();
  });
});

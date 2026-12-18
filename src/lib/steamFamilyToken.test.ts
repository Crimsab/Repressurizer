import { describe, expect, it } from "vitest";
import {
  extractStoreWebApiToken,
  familyAuthFailureStatus,
  isSteamFamilyTokenRefreshRecommended,
  STEAM_FAMILY_TOKEN_REFRESH_REMINDER_MS,
} from "./steamFamilyToken";

describe("Steam Family token helpers", () => {
  it("accepts a raw Store webapi_token", () => {
    expect(extractStoreWebApiToken("  abc123  ")).toBe("abc123");
  });

  it("extracts token from the Steam Store async config JSON", () => {
    expect(
      extractStoreWebApiToken(
        JSON.stringify({
          success: 1,
          data: { webapi_token: "store-token" },
        })
      )
    ).toBe("store-token");
  });

  it("extracts token from pasted JSON fragments", () => {
    expect(extractStoreWebApiToken('{ "webapi_token": "fragment-token" }')).toBe(
      "fragment-token"
    );
  });

  it("keeps the raw-token manual fallback", () => {
    expect(extractStoreWebApiToken("manual-token")).toBe("manual-token");
  });

  it("accepts a bare Store JWT or an isolated legacy field", () => {
    expect(extractStoreWebApiToken("  mock.header_1.signature-2  ")).toBe("mock.header_1.signature-2");
    expect(extractStoreWebApiToken('"webapi_token": "legacy",')).toBe("legacy");
  });

  it.each([
    "https://store.steampowered.com/account/familymanagement",
    "<html>Steam Points</html>",
    '<script>{"webapi_token":"embedded"}</script>',
    "765000%7C%7Cmock.payload.signature",
    "765000||mock.payload.signature",
    "session=mock.payload.signature",
    '{"logged_in":false,"webapi_token":"invalid"}',
    '{"logged_in":true,"token":"chat-nonce","steamid":"765000"}',
    "765000",
    '{"success":1,"data":[]}',
    '{"webapi_token":42}',
    '{"webapi_token":"765000||mock.payload.signature"}',
    '{"webapi_token":"incomplete"',
  ])("rejects non-token input %s", (input) => {
    expect(extractStoreWebApiToken(input)).toBe("");
  });

  it("checks an explicit Store account before extracting a token", () => {
    const input = JSON.stringify({ data: { webapi_token: "mock", steamid: "765000" } });
    expect(extractStoreWebApiToken(input, "765001")).toBe("");
    expect(extractStoreWebApiToken(input, "765000")).toBe("mock");
  });

  it("only offers token recovery for Steam authorization failures", () => {
    expect(familyAuthFailureStatus("Steam Family group API returned status 401 Unauthorized.")).toBe("401");
    expect(familyAuthFailureStatus(new Error("Steam Family API returned status 403 Forbidden."))).toBe("403");
    expect(familyAuthFailureStatus("Steam Family API returned status 503.")).toBeUndefined();
    expect(familyAuthFailureStatus("request timed out after 401 ms")).toBeUndefined();
  });

  it("recommends refreshing an old or never-valid cache without claiming exact expiry", () => {
    const now = 1_800_000_000_000;
    expect(
      isSteamFamilyTokenRefreshRecommended(
        { savedAt: now - STEAM_FAMILY_TOKEN_REFRESH_REMINDER_MS, lastValidatedAt: null },
        now
      )
    ).toBe(true);
    expect(
      isSteamFamilyTokenRefreshRecommended(
        { savedAt: now - STEAM_FAMILY_TOKEN_REFRESH_REMINDER_MS, lastValidatedAt: now - 1 },
        now
      )
    ).toBe(false);
  });
});

# Steam Family Setup

Repressurizer can try to load Steam Family shared games from Valve's
`IFamilyGroupsService` endpoints.

## Import shared games without a token

Steam's points summary page no longer returns the old `webapi_token` JSON.
If **Probe** reports 401 or 403, or you do not have a token, use the library
download in **Settings > Steam > Steam Family** or during onboarding.

1. Select **Open Steam Families**. On the [Steam Store](https://store.steampowered.com/account/familymanagement),
   sign in with the account selected in Repressurizer and check your family membership.
2. Return to Repressurizer and select **Download library**. Your default browser
   opens Steam's [shared library download](https://store.steampowered.com/um/FamilyGroups/GetSharedLibraryApps/?input_protobuf_encoded=CQAAAAAAAAAAEAEYATgB).
   Save the file as downloaded. It may have no filename extension.
3. Select **Import file** and choose that download. Repressurizer checks the
   account ID before updating the local library. Repeat the download and import
   when your family library changes.

The download contains binary game and ownership data. Keep it private.
Repressurizer reads it locally and does not need your login details. The file
does not include the separate family playtime summary. Importing it does not
replace a saved token. You can remove a stale token with **Clear token**.

An empty file can mean your default browser is signed out. Sign in to the
Steam Store in that browser and download the file again. If Steam still
returns an empty file, a web page or a different account's library, the
import leaves your cached library untouched. This browser endpoint is
undocumented and Steam may change it.

## Probe with an API key or Store token

Leave the token field empty to try the Steam Web API key saved during setup.
Steam can reject this key for Family data. A token in the field takes precedence.

The masked field still accepts a raw Steam Store access token or older JSON
containing `data.webapi_token` or `webapi_token`. Paste directly into the field
and select **Probe**. Only the extracted token and timestamps are saved after
a successful token probe. **Save token** stores it without testing it.
A failed probe leaves the previously saved token and validation date intact.

Steam Chat's `clientjstoken` response supplies a chat logon nonce. It is not
a documented Family access token. Repressurizer rejects that JSON.

The token file is named `steam_family_token.json` under the operating system's
`Repressurizer` application-data folder (for example `%APPDATA%\Repressurizer`
on Windows, `~/.local/share/Repressurizer` on a typical Linux installation, and
`~/Library/Application Support/Repressurizer` on macOS).

Keep this token private. Never share it, paste it into chats, commit it,
or put it in screenshots.

## Why There Is No Steam Login Button

Steam OpenID identifies an account but does not grant access to private Steam
Family data. Steam's OAuth flow requires a Valve-issued Client ID and its
documented service scopes do not include Steam Family. Repressurizer therefore
does not ask for Steam credentials, embed a Steam login form, or copy browser
session databases.

The supported helper keeps authentication on the official Steam website and
makes the transfer explicit.

## What Repressurizer Does With It

When you select **Probe**, Repressurizer makes these requests.

1. Resolve your real `family_groupid` with
   `IFamilyGroupsService/GetFamilyGroupForUser`.
2. Load shared apps with
   `IFamilyGroupsService/GetSharedLibraryApps`.
3. Mark apps as owned, shared, or excluded based on the returned owners and
   exclusion flags.
4. Hide tools and non-game apps by default. You can enable them with the
   `Include tools and non-game apps` option.
5. Try to load Family playtime with
   `IFamilyGroupsService/GetPlaytimeSummary`. If Steam does not return playtime
   data, Repressurizer keeps the Family apps visible and reports that playtime
   was unavailable.

The app masks Steam IDs and family group IDs in console logs and never prints the
token. A reminder appears when a token has not been validated for a while.
Steam determines the actual expiry time.

## Sources

- [Steam Web API and OpenID documentation](https://steamcommunity.com/dev)
- [Steam OAuth documentation](https://partner.steamgames.com/doc/webapi_overview/OAuth)
- [Steam authentication documentation](https://partner.steamgames.com/doc/features/auth)
- [Steam Family message definitions](https://github.com/SteamDatabase/Protobufs/blob/master/webui/service_familygroups.proto)
- [SteamDB's browser implementation of the shared library request](https://github.com/SteamDatabase/BrowserExtension/blob/4e0e71a6318970108bd0a6260031cf3fad928290/scripts/store/family.js)
- [Steam web client handling of the chat logon nonce](https://github.com/SteamTracking/SteamTracking/blob/2c67e52d882b5795aa2bd54b05a9cd7a99a1680f/steamcommunity.com/public/javascript/webui/chunk~8ef2f32a67.js#L1498-L1503)
- [Steam Family endpoint reference](https://steamapi.xpaw.me/IFamilyGroupsService)

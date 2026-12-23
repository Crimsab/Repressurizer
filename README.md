<p align="center">
  <img src="src-tauri/icons/128x128.png" width="96" height="96" alt="Repressurizer app icon">
</p>

<h1 align="center">Repressurizer</h1>

<p align="center">
  A backup-first Windows, Linux, and macOS app for organizing large Steam libraries.
</p>

<p align="center">
  <a href="https://github.com/Crimsab/Repressurizer/actions/workflows/ci.yml"><img src="https://github.com/Crimsab/Repressurizer/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/Crimsab/Repressurizer/releases/latest"><img src="https://img.shields.io/github/v/release/Crimsab/Repressurizer?sort=semver" alt="Latest release"></a>
  <a href="https://github.com/Crimsab/Repressurizer/releases"><img src="https://img.shields.io/github/downloads/Crimsab/Repressurizer/total" alt="Total downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPLv3-blue.svg" alt="GPLv3 license"></a>
</p>

<p align="center">
  <a href="https://github.com/Crimsab/Repressurizer/releases/latest"><strong>Download Repressurizer</strong></a>
  &nbsp;·&nbsp;
  <a href="https://crimsab.github.io/Repressurizer/">Documentation</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/Crimsab/Repressurizer/issues/new/choose">Report a problem</a>
</p>

<p align="center">
  <img src=".github/assets/repressurizer-demo.gif" alt="Repressurizer library and collection workflow">
</p>

Repressurizer edits local Steam collections, enriches games with cached metadata,
builds AutoCat collections, exports clean library snapshots, and creates backups
before writing anything back to Steam.

It is inspired by Depressurizer, but rebuilt as a separate Tauri application
with a Rust backend and a React interface.

## Why Repressurizer

| Organize | Enrich | Protect |
| --- | --- | --- |
| Create, rename, merge, color, and bulk-edit collections. | Cache Steam details, tags, Deck compatibility, reviews, prices, achievements, HLTB times, and Steam Family entries. | Preview collection changes and create automatic backups before local writes. |
| Search with text, regex, and structured filters. | Build AutoCat rules from genres, tags, year, playtime, platforms, publishers, and more. | Restore backups and export redacted diagnostics when something goes wrong. |

Repressurizer does not edit your Steam account remotely. Collection saves are
local file writes. Metadata fetches and automation exports are separate network
operations.

## What's new in 1.0.0

The classic library stays in place. Open **More tools** on the toolbar to
search for a tool or pin it for quick access.

- **Save a search.** Try `Installed games I can finish in under 9 hours` in
  the library search box. This uses cached HowLongToBeat estimates. Choose
  **Save search**, name the smart collection, then select **Save smart collection**.
  Reopen it under **More tools → Folders and collections**.
- **Review collection changes.** Use **AutoCat from examples** to suggest
  games based on a static collection. Preview edits in **Library Doctor**
  or compare earlier versions in **Change history**. Restoring a collection
  updates the local draft until you save it to Steam.
- **Explore your library.** Browse **Shelves**, check series and DLC in
  **Catalog**, or open **Progress → Wrapped** for a recap. Use **Import games**
  to preview and import game lists from other platforms locally.

### Back up and restore game saves

In the desktop app, open **More tools** and select **Save files** under
**Manage**. Select a game, click **Choose folder**, and pick only that game's
save folder. Use **Create backup** for a one-time local copy. Each backup
can contain up to 1,024 files totaling at most 64 MiB.

**Automatic backups** are off by default. Select **Turn on** for each game
you want to back up (up to 32 per account). While Repressurizer is open, it
backs up changes once files are stable, at most once every five minutes per
game. It keeps up to 10 automatic copies per save folder (256 MiB total).

**Restores are manual.** Close the game and pause cloud sync. Choose
**Preview restore** and check the **Create**, **Replace**, and **Delete**
lists. Restoring removes files in the selected folder that are missing from
the backup. Select **Restore backup** and confirm. Repressurizer makes a
safety copy before changing any files. You can't restore into Steam folders.

## Download

Get the current stable build from the
[latest release](https://github.com/Crimsab/Repressurizer/releases/latest).

| Asset | Use |
| --- | --- |
| `Repressurizer_..._x64_en-US.msi` | Normal Windows installation with built-in updates. |
| `Repressurizer-portable-windows-x64.zip` | Portable app without installation; update it manually. |
| `Repressurizer-cli-windows-x64.zip` | Diagnostics, snapshots, cache checks, backups, guarded Steam tooling, and the MCP adapter. |
| `Repressurizer_..._amd64.AppImage` | Portable Linux desktop app for x86_64 systems. |
| `Repressurizer_..._amd64.deb` | Debian/Ubuntu package for x86_64 systems. |
| `Repressurizer-cli-linux-x86_64.tar.gz` | Linux CLI and MCP adapter for diagnostics, snapshots, cache checks, and backups. |
| `Repressurizer_..._universal.dmg` | Universal macOS desktop app for Intel and Apple Silicon. |

Windows artifacts are not Authenticode-signed, so SmartScreen may show an
unfamiliar publisher. Stable release notes include checksums and VirusTotal
links. Download only from this repository, do not disable Defender, and read the
[installation guide](https://crimsab.github.io/Repressurizer/getting-started/installation/).

Repressurizer publishes versioned releases. There is no rolling build for every
commit: use a stable release for normal library maintenance, or choose a
numbered beta when you have opted into prerelease testing. Do not treat an
unversioned development build as a recovery path for your Steam data.

## Quick start

1. Install Repressurizer or extract the portable ZIP.
2. Add a Steam Web API key from <https://steamcommunity.com/dev/apikey>.
3. Load your local Steam library.
4. Prepare the metadata cache needed by your filters and AutoCat rules.
5. Choose the Steam Store country used for regional prices; the returned
   currency is kept with each snapshot.
6. Close Steam before saving collection changes.
7. Review the save preview and keep backups enabled.

The full walkthrough covers [first-run setup](https://crimsab.github.io/Repressurizer/getting-started/first-run/)
and your [first safe save](https://crimsab.github.io/Repressurizer/getting-started/safe-first-save/).

## Search a large library

Plain text search ignores common punctuation differences, so `stalker` matches
titles such as `S.T.A.L.K.E.R.`. Regex and structured filters can narrow the
library further:

```
/final.*vii/i
playtime:2..40
hltb:<20
year:2013..2020
genre:rpg
tag:backlog
dev:"Square Enix"
platform:windows
status:playing
metacritic:>85
achievements:50..100
family:true
duplicate:true
missing:true
```

See the [search and filters reference](https://crimsab.github.io/Repressurizer/user-guide/search-and-filters/)
for operators and metadata requirements.

## Track your library in the Diary

The Diary is a local workspace for game notes and progress: journal entries,
scoped or global Markdown pages, ratings, and a status per game with priorities
and decisions. Browse the library as a grid, list, **Kanban** board, or
**Timeline**, and keep everything in one place without touching Steam.

See the [Diary guide](https://crimsab.github.io/Repressurizer/user-guide/diary/).

## Build useful AutoCat collections

Use **Size on disk** to see how much space each game uses in MB, filter by
Steam library and create collections for a size range.

AutoCat can also create or update collections from local playtime, cached Steam
metadata, HLTB data, reviews, languages, platforms, developers, publishers,
Diary fields, custom rules, and imported Depressurizer presets. Achievement
progress remains available to search, the Diary, and the Session Planner; it is
not an AutoCat source.

It prefers cached data, can fetch missing data in the background, and supports
cached-only runs when you want no additional network requests. From the
chooser, check any mix of built-in and saved rules (or click **Select all**)
and click **Run all** to preview them together in sequence.

![AutoCat preview](docs/assets/autocat.png)

[Read the AutoCat guide](https://crimsab.github.io/Repressurizer/user-guide/autocat/)

## Use the correct Steam Store market

Steam Store prices are regional. In **Settings → Currency and region**, choose
the country whose storefront you want to inspect; Repressurizer requests that
country and stores the response with its country code and currency. Prices from
different countries are kept as separate snapshots, so changing region does
not silently relabel an old price. A country may return a currency that is not
the one you expected, and some apps have no price in that storefront. See the
[cache and network guide](https://crimsab.github.io/Repressurizer/cache-and-network/)
for refresh and rate-limit behavior.

This is the Steam **Store** market. Repressurizer does not access Steam
Community Market listings, inventory items, or resale prices.

![Steam Store region settings](docs/assets/screenshots/store-region.png)

## Export and automate

Interactive exports support TXT, Markdown, JSON, and CSV with selectable fields
and filters. Automation export publishes a stable
`repressurizer.library-snapshot.v1` payload to an HTTP receiver.

Consumers can validate snapshots with:

- TypeScript: [`@crimsab/repressurizer-integration`](https://www.npmjs.com/package/@crimsab/repressurizer-integration)
- Rust: [`repressurizer-integration`](https://crates.io/crates/repressurizer-integration)

Start with the [integration overview](https://crimsab.github.io/Repressurizer/integrations/)
or [CLI reference](https://crimsab.github.io/Repressurizer/cli/).

## Safety model

Before saving collection changes:

- Close Steam completely, including its system tray process.
- Keep automatic backups enabled.
- Read the save preview, especially removed memberships.
- Keep a manual backup when testing large AutoCat batches or imports.
- Reopen Steam and verify a small sample before deleting older backups.

Repressurizer stores settings and caches in the operating system app data
directory. Steam collection backups are stored next to the collection file they
protect. Read [Backups and restore](https://crimsab.github.io/Repressurizer/user-guide/backups/)
and [Privacy](https://crimsab.github.io/Repressurizer/privacy/) for details.

The **Integrations** settings group keeps optional services separate from the
normal Steam configuration. SAM provides guarded local achievement changes on
Windows; GG.deals can show current offers and historical lows in game details.
GG.deals is disabled by default, uses the user's official API key, caches
responses for 24 hours, and never scrapes the website. See the [Integrations
guide](https://crimsab.github.io/Repressurizer/user-guide/steam-tools/) and
[GG.deals setup](https://crimsab.github.io/Repressurizer/integrations/gg-deals/).

The optional local MCP integration gives compatible agents access to the
normalized library snapshot, collections, observed play history, and—only when
the user selects it—guarded Repressurizer-domain actions. It is disabled by
default and uses a bundled `repressurizer-mcp` stdio adapter that talks to the
running app's private loopback endpoint. The same profile is available through
the authenticated loopback HTTP API. See the [MCP integration
guide](https://crimsab.github.io/Repressurizer/integrations/mcp/) and [local API
guide](https://crimsab.github.io/Repressurizer/integrations/local-api/).

## Keep maintenance work explainable

The current app also includes a Session Planner and temporary Tonight Queue,
Library Changes Inbox, Collection Time Machine with three-way conflict
resolution, portable profiles with folder sync, Storage Planner, Pack My Deck,
Community Rule Packs, and Metadata Health. These tools work from local state and
cached providers, show unknown values explicitly, and keep a preview, backup,
history, or undo step near each mutating action.

The screenshots below use an example library.

![Library dashboard](docs/assets/screenshots/library.png)
![Metadata Health Center](docs/assets/screenshots/metadata-health.png)
![Pack My Deck](docs/assets/screenshots/pack-my-deck.png)

The [planning and maintenance guide](https://crimsab.github.io/Repressurizer/user-guide/planning-and-maintenance/)
explains the workflows and their limits.

## Repressurizer and Depressurizer

Repressurizer is a spiritual successor, not an in-place upgrade or an official
continuation. It can import useful Depressurizer data and presets, but it has its
own storage, interface, release process, and safety model.

Keep your original database and Steam files backed up while migrating. Follow
the [migration recipe](https://crimsab.github.io/Repressurizer/recipes/migrate-from-depressurizer/)
before applying imported rules to a library you care about.

## Requirements

- Windows 10/11, a current x86_64 Linux distribution with WebKitGTK 4.1, or macOS 11 and newer.
- Steam installed locally.
- WebView2 Runtime on Windows, already present on most current systems.
- A Steam Web API key for owned games, achievements, wishlist data, and related metadata.

| Platform | Desktop package | Built-in updates | Platform notes |
| --- | --- | --- | --- |
| Windows 10/11 x86_64 | MSI or portable ZIP | MSI: yes; portable: manual | Steam Achievement Manager writes are Windows-only. |
| Linux x86_64 | AppImage or Debian package | AppImage: yes; Debian package: manual | Native, Flatpak, and Snap Steam paths are detected. |
| macOS 11+ | Universal DMG for Intel and Apple Silicon | Yes | Ad-hoc signed and not Apple-notarized; first launch needs Gatekeeper approval. |

Linux supports native, Flatpak, and Snap Steam paths. Library loading, collection
editing, backups, shortcuts, metadata, and exports use the same safety model as
Windows. Steam Achievement Manager write actions remain Windows-only because
their local Steamworks bridge is platform-specific.

macOS uses a universal Intel/Apple Silicon app and detects Steam under
`~/Library/Application Support/Steam`. The DMG is ad-hoc signed rather than
Apple-notarized; the updater archive has its own Tauri signature. Collection
writes keep the same close-Steam guard and backups.

Steam Deck is an experimental target through the x86_64 AppImage in Desktop
Mode. Its standard Steam path is detected, but Game Mode has not been validated.
Steam must be fully closed before Repressurizer writes collection changes, so a
Deck workflow should currently use Desktop Mode and exit Steam first. ARM64
Linux is not a release target.

## Development

```bash
bun install --frozen-lockfile
bun run check
bun run test:unit
bun run test:e2e
bun run build
```

Rust checks live under `src-tauri/`:

```bash
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

See the [development guide](https://crimsab.github.io/Repressurizer/development/)
and [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Project links

- [Documentation](https://crimsab.github.io/Repressurizer/)
- [Releases](https://github.com/Crimsab/Repressurizer/releases)
- [Changelog](CHANGELOG.md)
- [Security policy](SECURITY.md)
- [Issue templates](https://github.com/Crimsab/Repressurizer/issues/new/choose)

## Attribution and license

Repressurizer is inspired by Depressurizer, which is licensed under GPLv3. It
is a separate project and is not affiliated with Valve, Steam, or the
Depressurizer maintainers.

Repressurizer is licensed under the GNU General Public License v3.0. See
[LICENSE](LICENSE).

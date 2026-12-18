# Plan sessions and maintain your library

Repressurizer adds a set of local, explainable tools for deciding what to play,
reviewing changes, moving data between devices, and planning storage. They use
cached data where possible and keep missing or stale values visible. The tools
are independent: opening a planner or a preview does not write Steam files.

## Find a tool

Open **More tools** (the three dots on the toolbar) or press **Ctrl+K**.
Searching for `Playnite` opens **Import games**, and `Wrapped` opens the recap
inside **Progress**. Use the pin beside a tool to keep it on the toolbar.

![More tools with search, grouped actions and toolbar pins](../assets/screenshots/library-tools.png)

## Session Planner and Tonight Queue

Open **Session Planner** to combine time, device, input, game mode, session
intent, installation state, Family library entries, metadata, Diary status, and
achievement progress. Mark a condition as a requirement to exclude games that
do not satisfy it; preferences only affect the visible score.

An explicit requirement needs known matching data. For example, an unread
installation inventory cannot prove that a game is installed or not installed;
missing reviews or achievements cannot pass a configured threshold. Refresh the
relevant cache or relax that condition when no eligible games remain. Without a
requirement, missing optional metadata stays unknown rather than becoming zero.

The Deck requirement uses **Verified** or **Playable** Deck metadata, not the
native Linux platform flag. Controller and game-mode requirements need explicit
support metadata; generic co-op does not prove online co-op, and generic
multiplayer does not prove competitive play. Family entries come from the
loaded library snapshot and do not guarantee that a shared license is currently
free to launch.

The planner returns a best fit and, when possible, a genuinely shorter
alternative with a known remaining-time estimate. That alternative is omitted
when the best fit has no estimate or no eligible game is demonstrably shorter.
A different option favors less overlap in known genres and tags; missing
metadata is not evidence of a different genre. Each result lists satisfied
requirements, score inputs, and missing or stale data. Rerolls are seeded and
avoid immediately repeating the same games. You can suppress or tune individual
games, pin a primary choice, save presets, and launch through Steam. Pinning does
not override failed requirements.

The selected HLTB mode is used for remaining-time, finish, and short-game
preferences. A positive remaining-time estimate that fits the selected session
budget receives a preference bonus. This is a rough completion estimate, not a
measured session length or a guarantee that you can finish the game in that
time. Games classified as open-ended do not receive that estimate. Missing HLTB
does not earn a short-game bonus.

**Tonight Queue** is temporary and never edits Steam collections while you
reorder it. Add unique games manually or from the planner, drag them into order,
assign a duration, and use start, skip, complete, defer, or remove. Repressurizer
does not launch the next game automatically. Recent queues can be resumed or
converted into a local preset, saved list, or staged collection.

## Library Changes Inbox

The Inbox tracks library and installation changes, Family availability,
missing or stale metadata, provider errors, AutoCat proposals, Diary
inconsistencies, external collection edits, and HLTB drift. Review, ignore,
or snooze individual events. Preview bulk actions before applying them.
Changes to Diary data can be undone.

### Missing or outdated Steam details

Choose **Refresh Steam details** on a notification to update only the games
it covers. The card shows a sample of names and the total number of games.
You can close the Inbox while the update runs. Once it finishes or you stop
it, the card lists only games that still need details. It disappears when
none remain. See [Steam details and ignored games](../cache-and-network.md#which-steam-details-need-a-refresh)
for the age and retry settings.

![Refresh the two games with outdated Steam details](../assets/screenshots/metadata-refresh.png)

### Steam achievement updates

If **Steam achievements update failed** appears, your games and collections
are unchanged. Wait until the retry time shown on the card, then choose
**Retry achievements**. Repressurizer requests only the affected games.
The warning clears when Steam responds successfully.

![Steam achievement retry in the Library Changes Inbox](../assets/screenshots/achievement-retry.png)

A single timeout stays in **Metadata Health**. If an older warning has no
game details, open **Metadata Health** to check the affected source. If
Steam reports private data, check your Steam profile's game details privacy
setting. If Steam rejects the API key, check it in **Settings**.

## Time Machine and conflict resolution

Collection Time Machine records deduplicated before/after snapshots with the
Steam account, device, source, and membership totals. The timeline can compare
snapshots, export them, pin important recovery points, and prepare full or
selective restores. A verified backup and final preview are required before a
restore reaches Steam.

When current Steam data and a Repressurizer proposal both changed after their
shared base, the three-way resolver compares stable collection IDs. It detects
name, color, creation, deletion, membership, metadata, and order conflicts.
Choose Steam, Repressurizer, union, or a manual result per conflict, apply a
bulk policy where safe, and inspect the merged preview before writing. File
timestamps do not decide the result.

## Profiles and folder sync

A **Repressurizer Profile** can include Diary, Kanban, AutoCat, planner, queue,
preferences, settings, manual collections, and optional history. Export and
import are selective and show a section diff. Imports verify the schema and
checksum and create local and Steam backups before applying relevant sections.

Profiles intentionally omit credentials, API keys, heavy caches, and machine-
specific absolute paths. Saved profiles can be named, renamed, duplicated, and
associated with a Steam account.

Folder sync works with a local folder or one managed by a network share,
Syncthing, Dropbox, OneDrive, Google Drive, iCloud Drive, or similar software.
It exchanges versioned Repressurizer profiles and entity journals, never active
Steam files. Writes use a temporary file, read-back verification, and atomic
rename. Concurrent edits are merged against a shared base; unresolved fields
remain selectable as local, remote, or base. Automatic sync can be paused and a
working local copy remains available offline.

## Storage Planner

Storage Planner scans every detected Steam library and measures installed game
directories plus Workshop, shader cache, and Proton compatdata. It reports the
scan time, drive capacity, and free space. Set a fixed-space or percentage goal,
protect games permanently or for 30 days, then simulate an explainable reclaim
list based on completion, play history, and actual local size.

Repressurizer never deletes game folders or performs a batch uninstall. The
result can be exported and each item opens Steam's own game details screen.
Warnings call out shared files, launchers, pending updates, and unknown local-
save sync state where those facts cannot be verified safely.

## Pack My Deck

Pack My Deck builds a deterministic, diverse travel set within an available-
space budget and safety margin. Configure target count and categories, require
known controller/offline/launcher/Deck properties, lock mandatory games, and
exclude unwanted ones. Each result shows size, priority, reasons, limitations,
and the remaining capacity. Packs can be rerolled, saved, staged as collections,
or used as a prioritized Steam install plan.

Mandatory games remain visible even when they exceed the space budget, with
overflow reported separately. A lock can override compatibility filters, but a
warning identifies that mismatch; an explicit exclusion still wins. Games with
missing, nonpositive, fractional, or unsafe byte counts are not allowed to
create fictional free space. Required games that cannot be included, including
those beyond the 100-game pack limit, are listed as missing rather than silently
dropped.

Actual local sizes take precedence. An estimate is used only when explicitly
available. Steam StoreBrowse can provide a Deck compatibility category,
which Repressurizer maps to **Verified**, **Playable**, or **Unsupported**;
missing or failed enrichment remains **Unknown**. Popular Steam community tags are
also available after the bounded Store enrichment request.

Steam does not expose reliable authoritative values for external-launcher
behavior, offline support, first-launch requirements, or install size through
the endpoints Repressurizer uses. Those fields remain **Unknown** unless you
enter a local value in the Pack My Deck metadata editor. A manually entered
value is stored in local app data (`travel_metadata.json`) and never changes
Steam. Installed sizes discovered by the Storage Planner take precedence over
these estimates.

Travel notes are included in a portable profile's **Preferences** section, even
when optional history is excluded. Deselect Preferences to leave them out of an
export or keep them unchanged during import. Importing a profile with a travel
map replaces the local map; an explicitly empty map clears it. Older profiles
that omit travel notes leave existing local values untouched.

Folder sync includes the same per-game notes and merges independent field edits.
Conflicting edits, including deletion versus modification, use the existing
local/remote/base choices. An older snapshot that omits the travel field is not
a request to delete it. Clearing a field restores **Unknown**; it does not mean
that offline play or a launcher requirement has been verified false. Travel
notes are loaded before profile export/import/sync; a failed or corrupt read
stops that operation instead of exporting empty data. These notes are still
user observations, not verified claims about another device's installation.
Saved packs, generated results, and device storage scans are not included.

Screenshots show an example library and local travel notes, not verified
compatibility claims for the pictured games.

![Pack My Deck](../assets/screenshots/pack-my-deck.png)

## Community Rule Packs and metadata health

Community Rule Packs contain declarative Custom AutoCat rules only. Search the
built-in gallery or import a JSON file, review match counts and destination
collections, then install the rules as disabled or editable local presets.
Installing a pack never applies collection changes. Updates preserve detached
or locally modified rules and keep a previous version for rollback.

The Metadata Health Center summarizes every provider and game as complete,
partial, stale, missing, unavailable, private, rate-limited, or failed. It shows
dependent features and supports full, missing-only, stale-only, provider-only,
and game-only refreshes. Cache and exponential backoff prevent one unavailable
provider from blocking unrelated features.

![Metadata Health Center](../assets/screenshots/metadata-health.png)

## Store prices and planner limits

Store price snapshots and library value use the country selected in Settings;
changing the country must not relabel an existing price with another currency.
See the [cache and network guide](../cache-and-network.md) for regional snapshots
and unavailable prices.

Session Planner does not currently expose a price-budget filter or use a game's
Store price as a ranking signal. Its time budget and Pack My Deck's storage
budget are not spending limits.

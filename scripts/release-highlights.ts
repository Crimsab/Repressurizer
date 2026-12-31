const RELEASE_HIGHLIGHTS: Record<string, string> = {
  "1.5.0":
    "Choose the columns of the list view. Right-click any column heading, or use the columns button at the end of the row, and tick what you want to see: release date, last played, Metacritic, achievements, price, your rating, developer, genres and more. Your choice is remembered, and the list scrolls sideways when the columns need more room. On Linux, zbus and zvariant are updated to versions with security fixes.",
  "1.4.0":
    "Turn your categories into local tags in one step. Right-click a category, or several selected ones, and choose Add as tags. You can pick every category at once, check the resulting tags first and undo afterwards. Your categories stay as they are. This release also updates zbus, a library used on Linux, to a version with a security fix.",
  "1.3.0":
    "Add a prefix to Metacritic categories in Auto-Categorize, such as (Meta) Good, so they sort next to your other prefixed categories. The prefix is remembered and also used by Run all and saved rules.",
  "1.2.2":
    "Back, Run and Apply in Auto-Categorize, and the Export button, now stay visible at the bottom of the dialog in small windows. If a rule cannot run, the reason appears right above the buttons.",
  "1.2.1":
    "Auto-Categorize now opens on the Choose step, so Saved AutoCats and Run all are always the first thing you see. A computed preview you have not applied yet still reopens, and you can click Choose at the top to go back from a rule or a preview.",
  "1.2.0":
    "Always-visible Run all batch controls in the AutoCat chooser. Select any combination of built-in and saved rules (or click Select all), toggle saved rules on or off without deleting them, keep presets scoped to Steam collections or Diary, and return straight to the chooser from batch previews.",
  "1.1.0":
    "Group installed games by Steam library and size on disk. Check space used in MB, refresh missing or outdated details straight from the inbox, and import your shared Steam Family library without copying a token.",
  "1.0.1":
    "Retry Steam achievement updates for just the affected games. Alerts clear from your inbox automatically when updates succeed.",
  "1.0.0":
    "The classic library adds smart collections, shelves and change history. Under More tools → Save files, opt into automatic local backups per game while the app is open. Restores are manual and require a preview and confirmation. Repressurizer makes a safety copy first and blocks restores into Steam folders.",
  "0.8.10":
    "This maintenance update fixes startup recovery when a Steam Web API key is invalid or revoked: Repressurizer now reports clear HTTP errors instead of generic JSON decode failures, lets you open Settings (starting on the Steam Web API key) or reset setup directly from the load-error screen with automatic reload after saving, fixes the window close button on startup and error screens, and updates vulnerable Rust dependencies (cookie and url).",
  "0.8.9":
    "This update brings Steam reviews back: Valve retired the old reviews endpoint in October, so Repressurizer now uses Steam's new reviews API. The list view gains Steam review, review count and HLTB columns you can sort by, and game details show the Steam review label.",
  "0.8.8":
    "This update opens the app faster, keeps scrolling smooth in large libraries while the cache fills, fixes security issues in zip handling, installs updates only when their signature names the version the update server announces, and updates Tauri, its plugins, React, Vite and the Rust dependencies. It includes everything planned for 0.8.7, whose Windows build did not complete.",
  "0.8.7":
    "This maintenance update opens the app faster, keeps scrolling smooth in large libraries while the cache fills, fixes security issues in zip handling, and updates Tauri, its plugins, React, Vite and the Rust dependencies.",
  "0.8.6":
    "This update fixes library scrolling and concurrent edits, preserves profile history and recovers interrupted collection writes. Steam Store country selection now applies regional pricing and availability, with searchable countries and bundled flags. Steam tags, Deck metadata, travel notes, and documentation are also improved.",
  "0.8.5":
    "This update adds a Ctrl+K command palette with categorized views, tools and games, an Achievement Hunter tab inside the Achievements dialog, Kanban hover priority quick actions with per-column WIP limits, per-game wishlist sale alerts, a standalone HTML library export, a CLI local API client, portable self-update with staged replace, and unified resizable dialog chrome.",
  "0.8.4":
    "This update makes Kanban columns easier to reorder: column drag works again in the desktop app, the columns popover shows a live board order and always fits on screen, Ctrl+A toggles a column selection, and a new view option hides empty columns.",
  "0.8.3":
    "This patch adds scalable, reversible App ID list imports with lightweight linked references, improves Kanban controls and guidance, restores clean AutoCat rule creation, and checks for updates after tray resume.",
  "0.8.2":
    "This patch restores HowLongToBeat lookups, adds smarter cached storage planning with per-disk views, and improves Diary Kanban actions.",
  "0.8.1":
    "This maintenance update fixes Kanban library search, AutoCat Diary moves, progress-status synchronization, and responsive rule layouts.",
  "0.8.0":
    "This is a major planning and safety update with Session Planner, Tonight Queue, Library Changes Inbox, Rule Inspector, Collection Time Machine, conflict resolution, portable profiles and folder sync, storage planning, Deck packs, Community Rule Packs, and metadata health.",
  "0.7.0":
    "This is a big update with a complete Diary workspace, richer AutoCat rules, local API and MCP integrations, local installation detection, and more convenient settings and export tools.",
};

export function releaseHighlight(versionOrTag: string): string | null {
  const version = versionOrTag.replace(/^v/, "");
  return RELEASE_HIGHLIGHTS[version] ?? null;
}

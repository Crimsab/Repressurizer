# Cache And Network Behavior

Repressurizer keeps local cache data so library browsing and AutoCat rules do not need to hit Steam or HLTB every time. This page explains what can make network requests, what is cached, and which settings affect request volume.

## What Makes Requests

Repressurizer can contact these sources:

- Steam Web API for owned games, playtime, achievements, player summaries, wishlist, friends, Steam Family data, and Steam review summaries (`IUserReviewsService/GetAppReviews`, which needs no API key).
- Steam Store endpoints and bounded Store enrichment for game details, genres,
  categories, release dates, platforms, Metacritic, artwork,
  popular user-defined tags, Steam Deck compatibility, and regional prices.
- HowLongToBeat for story length matches.
- GG.deals for opt-in current deals and historical lows on an open game detail page.
- Automation export targets when background publishing is enabled.

Steam collection reads and writes are local file operations. Saving collections writes local Steam collection data and creates backups; it does not upload collection edits through a Steam web endpoint.

## Cache Preparation

The app footer can show a Prepare cache button when details, Steam reviews, or HLTB data are missing or stale. Running it fills background cache for the current library.

Use it when:

- Sort options such as Metacritic, Steam Reviews, Review Count, HLTB, price, or release date are incomplete.
- AutoCat rules need Steam details, Steam reviews, or HLTB data.
- You want later AutoCat runs to use cached data instead of fetching during the dialog.

The button is hidden when the app believes the cache is already prepared.

### Which Steam details need a refresh?

AutoCat and **Prepare cache** check the whole library. **Refresh cached metadata**
checks only the games in the selected categories, counting each game once.
Steam details exclude local shortcuts.
Clear **Refresh even when details are still current** to request only missing
or outdated details and missing regional prices. If both details and prices
need an update, one full Steam Store request covers both.

**Refresh details after** defaults to 30 days. Set it to **0** to disable age
checks. Missing details and incompatible cache records still need a download.
After three confirmed unavailable responses, Repressurizer skips that game
even during a forced refresh. These games appear in the ignored count. Choose
**Settings → Ignored → Retry** to include a game in the next refresh.

## AutoCat And Cached-Only Mode

AutoCat uses cached data whenever possible. Some AutoCat modes can fetch missing data before previewing categories.

For Steam review based AutoCats, cached-only mode skips network refreshes and only categorizes games with review data already present in cache. This is useful when Steam is rate-limiting requests or when you want a quick offline-ish preview.

Cached-only mode may leave some games uncategorized. That is expected when the required metadata has never been fetched.

## Regional Prices And Currency

Steam prices belong to a Store country, not only to a currency. In **Settings →
Currency and region**, choose the country whose storefront should be queried.
Repressurizer derives the display currency from that country and sends the
country code to the Steam Store request. This includes regions that share a
currency, such as different USD storefronts; selecting USD alone no longer
silently chooses the United States.

Each price snapshot is keyed by the selected country and the currency returned
by Steam. A cached price from Italy therefore cannot satisfy a request for the
United States, even when both responses use EUR or USD. Existing currency-only
cache entries are treated as legacy data and are refreshed once a country is
selected.

When you change the Store country:

- A matching country/currency snapshot is reused without a new request.
- Missing or stale snapshots are fetched for that country during detail refresh
  or cache preparation.
- Free games and games without regional pricing may cache an explicit empty
  snapshot for that country.
- Steam can return a currency different from the region's usual currency; the
  response is displayed and stored with the currency Steam returned.

The Steam Store does not expose one universal "all regional prices for every app"
response suitable for normal app use. Repressurizer fetches the selected
country and keeps snapshots as they are discovered. This feature covers the
Steam **Store** market only; it does not query Steam Community Market listings,
inventory items, or resale prices.

![Store country and currency settings](assets/screenshots/store-region.png)

## Optional GG.deals Prices

GG.deals pricing is separate from Steam Store pricing and is off by default. When enabled with the user's GG.deals API key, opening a game detail page matches its Steam App ID against the official GG.deals API.

Responses and explicit no-result matches are cached for 24 hours. Requests are serialized with at least two seconds between them, have a 12-second timeout, and do not run during library refresh or cache preparation. A GG.deals failure only affects its own panel. See [GG.deals pricing](integrations/gg-deals.md) for setup, attribution, and privacy details.

## Request Rate Settings

Settings include separate controls for:

- Steam details delay.
- Steam reviews delay and cooldown.
- HLTB concurrency and batch delay.
- Achievement request concurrency and batch delay.
- Automatic detail and HLTB refresh during library refresh.

Higher values can fill cache faster but increase the chance of rate limits. Lower values are slower but safer for large libraries.

## Proxy Routing

Proxy routing is available in Settings under Steam/network request controls. It can apply to:

- Steam Web API, including review summaries.
- Steam Store endpoints.
- HLTB.
- Automation export.

Supported rotation modes:

- Fixed profile: always use the selected proxy.
- Every request rotates: move through enabled proxies per request.
- Per-profile batches: keep a proxy for its configured batch size, then rotate.
- Random: choose an enabled proxy per request.

Each proxy profile can be added, edited, disabled, removed, and tested. Proxy support is intended for routing control and diagnostics. It is not a guarantee against Steam or HLTB rate limits.

## Ignored Entries

Some apps are delisted, region restricted, unavailable in the Store API, or not found on HLTB. After repeated confirmed failures, Repressurizer can mark them ignored so future cache runs skip them.

Ignored entries are visible in Settings under Ignored. You can retry them if a game becomes available again or if a previous failure was caused by temporary network problems.

## Local-Only Games

Local-only games are apps that exist in local Steam collection data but were not returned by the current Steam library sources. This can happen with old Family Sharing entries, removed licenses, shortcuts, or stale local Steam data.

You can:

- Show them with the Local collection only filter.
- Hide them globally with the Hide local-only games setting in Appearance visibility.
- Keep them visible when you need to clean old collections.

## Installed Status

The Installation filter and the optional Installed export field use a local-only scan of the configured Steam libraries. A game is considered installed when Steam has an `appmanifest_<appid>.acf` file in the main library or in a library listed by `libraryfolders.vdf`; no network request is made. The scan runs with the normal library refresh. If the Steam path cannot be read, the filter stays disabled and exports leave the value unknown instead of guessing.

## Troubleshooting

If details or prices look stale, run Prepare cache or use the relevant refresh button in the game details panel.

If a price appears to use the wrong country or currency, check the Store
country setting and the country code shown in the game details. Refresh that
game or prepare cache again. Existing snapshots are preserved, so switching
back to a previously fetched country should not require a full recache.

If AutoCat creates fewer categories than expected, check whether the selected rule needs metadata that is missing, ignored, or intentionally running cached-only.

If requests repeatedly fail, lower concurrency/delay settings, test without proxies, or check the Ignored tab before assuming the game data is missing from Repressurizer.

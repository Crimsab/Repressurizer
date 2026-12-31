# Search and filters

Plain text search ignores common punctuation differences, so `stalker` can match `S.T.A.L.K.E.R.` titles. Regex and structured filters are available when a title search is not enough.

The toolbar also includes an **Installation** filter with **All**, **Installed only**, and **Not installed**. It becomes available after Repressurizer scans the configured Steam libraries for local `appmanifest_<appid>.acf` files.

## List view columns

By default, the list view shows the Steam review label, the review count, the HLTB length, hours played, and collections and tags.

To choose the columns, right-click any column heading, or click the columns button at the right end of the headings. Tick the columns you want: you can add release date, last played, Metacritic, achievements, price, your rating, developer and genres. **Name** is always shown. Your choice is saved, and **Reset defaults** brings back the original columns.

The default columns hide one by one in a narrow window. Columns you chose yourself all stay, and the list scrolls sideways when they need more room.

Click a column heading to sort by it, and click it again to reverse the order. **Developer**, **Genres** and **Collections · Tags** can't be sorted. The review label also appears next to playtime on a game's detail page.

A dash means there is no value yet. How to fill it depends on the column:

- **Prepare cache** in the footer fetches Steam reviews, HLTB lengths and store details for the whole library. Store details include release date, Metacritic, price, developer and genres. A dash that stays after that means the source has no value for the game.
- Achievements are fetched from the **Achievements** page, or when you open a game's achievements.
- **My Rating** is the score you give on a game's detail page.

## Examples

```text
stalker
/final.*vii/i
hours:>10
playtime:2..40
hltb:<20
year:2013..2020
genre:rpg
category:achievement
tag:backlog
dev:"Square Enix"
platform:windows
status:playing
metacritic:>85
achievements:50..100
family:true
duplicate:true
missing:true
appid:39140
```

## Range operators

| Form | Meaning |
| --- | --- |
| `field:>10` | Greater than 10. |
| `field:<20` | Less than 20. |
| `field:10..30` | Between 10 and 30. |
| `field:true` | Boolean property is enabled. |

Filters that depend on prices, HLTB, reviews, achievements, genres, tags,
developers, or publishers require the relevant metadata to be cached first.
Steam tags are refreshed by the bounded Store enrichment step. A missing tag or
Deck rating remains unknown and does not match a positive condition.

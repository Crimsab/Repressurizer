# AutoCat

AutoCat creates or updates Steam collections, or assigns games to a Diary/Kanban
column, from rules rather than manual game selection. The destination is chosen
in the shared AutoCat dialog.

## Available sources

Rules can use every AutoCat source in both destinations: title/name, genres, tags,
store flags, release year, review rating, Metacritic, HLTB length, local playtime,
languages, platforms, developers, publishers, Diary fields, custom conditions, and
saved presets imported from Depressurizer profiles. Achievement summaries are
available in the Diary timeline, but are not currently an AutoCat filter source.

Steam tags come from the bounded Store enrichment request. Run **Prepare cache**
or refresh Steam details before a tag rule; cached-only mode uses only tags that
are already present. Missing tags are treated as missing metadata, not as an
empty tag set that proves a game has no tags.

## Category prefixes

Most rules have an optional **Category prefix**. Use it to keep generated
collections together in Steam's alphabetical list. For example, the prefix
`(Meta) ` turns the Metacritic category **Good** into **(Meta) Good**. End the
prefix with a space if you want one before the name.

Changing a prefix creates new collections. Collections made with the old prefix
stay as they are, so delete them once you no longer need them.

## Size on disk

Choose **Steam collections** and **Size on disk**. Select **All Steam libraries**
or a single library. AutoCat groups installed games into one collection per
library. You can add a prefix to the collection names.

To filter by size, set **Minimum MB** and **Under MB**. For example, enter
`5000` and `10000` to include games that use at least 5,000 MB and less than
10,000 MB. Set **Under MB** to `0` for no upper limit, or set both fields to
`0` to include all sizes.

The preview shows each matching game's size and the total in MB. AutoCat uses
[Storage Planner](planning-and-maintenance.md#storage-planner) measurements,
which include game files, Workshop content, shader cache, and Proton
compatibility data. A size marked **≥** is a lower bound. If AutoCat can't
tell whether a game matches the rule, it leaves that game's collections
unchanged.

![Size on disk with two Steam libraries and per-game totals](../assets/screenshots/size-on-disk.png)

Save the rule as a preset and rerun it after moving games between libraries
to update the collections.

## Safe workflow

1. Prepare the metadata sources used by the rule.
2. Select cached-only mode if you do not want background requests.
3. Generate a preview.
4. Inspect games with missing or uncertain metadata. For a large run, use
   **Export diff** to save a deterministic JSON review file before applying it.
5. Apply only the intended rule scope.
6. Review the normal collection save preview before writing to Steam.

When the destination is **Diary / Kanban**, AutoCat uses a filter-first rule
builder. Choose the data source, configure as many conditions as you need, and
choose how they connect. **All (AND)** and **Any (OR)** set every connector at
once; each connector can then be changed independently for mixed expressions.
AND binds before OR, so `A AND B OR C` is evaluated as `(A AND B) OR C`. The
preview then presents the rule as an explicit **IF / THEN** operation, for
example:

> IF title starts with `N` **and** HLTB main story is under `10h` **and** Steam
> playtime is at least `20h` THEN move the matches to a Diary column.

The **THEN** section is configured in the preview, after the matches are known:
you can move matches to an existing status/custom column, create one column and
optionally move the matches into it, or create one local column per result group
and optionally move each group. Creating a column without moving games is also
supported.

Rows can be duplicated, disabled, removed, or added indefinitely. An incomplete
enabled row (empty title/category/value or invalid regex) blocks the run and is
highlighted inline. If you need more than one independent **IF / THEN** rule,
save each rule as a preset and use **Run all**; the combined preview shows their
union before the shared Diary destination is applied.

After the preview, choose one Kanban action:

- **Move to existing column** changes the matched games to a built-in status or
  assigns them to a local custom column.
- **Create a new column** suggests a readable default name derived from your
  rule source and conditions, which you can rename freely before applying. It
  then creates one local custom column (with the chosen color) and assigns all
  matches to it. An existing column with the same name is reused instead of
  duplicated.
- **Split matches into columns** (opt-in; the default actions never create
  groups) uses any grouping source available in the
  chooser (name, playtime, genre, HLTB, custom rules, and so on). Each created
  or reused local custom column takes the exact meaningful group name — with an
  optional editable prefix — sanitized into a short, collision-safe label, so
  two groups never collapse into one ambiguous column. A maximum-column limit
  and a same-name reuse toggle bound the run. Groups beyond the limit are left
  untouched.

Applying this destination updates only local Diary statuses/assignments. It does
not create or modify Steam collections and does not require a Steam backup.
A Diary preview does not show Steam collection sorting, a filter-result banner,
or group rows by default. It shows the complete **IF / THEN** plan, the matched
count, and an expandable list of matched game titles. Group rows appear only
after you explicitly choose **Split matches into columns**; otherwise every
match goes to the explicit existing/new column selected in **THEN**.
The confirmation step offers **Undo Diary AutoCat**. Undo restores the previous
status, decision, queue order, custom assignment, Timeline event log, and any
columns created by that run. The same undo is also available from the toast.

The exported diff records the rule metadata, preview totals, and App IDs added
to or removed from each collection. It excludes application settings, API keys,
tokens, cookies, and local paths.

## Saved rules

Give a rule a name in the configuration step and press **Save**. Saved AutoCats
survive app restarts and remember whether they target Steam collections or the
Diary, including the selected Kanban action/column.

## Run all rules in sequence

The **Saved AutoCats** panel stays visible at the top of the AutoCat chooser
even before you save any rule. From there you can run multiple rules in one
combined preview:

- Check any combination of saved rules and built-in Steam collection rules, or
  click **Select all** to queue every built-in rule at once.
- Toggle a saved rule off to skip it temporarily without deleting it.
- Click **Run all** to fetch missing metadata if needed and evaluate the
  selected rules sequentially, **Run cached** to use only cached data, or
  **Smart Sync (Uncategorized)** to limit the run to games without a category.
- Click **Back** from the combined preview to return directly to the chooser.

Selections persist between runs. Saved rules are scoped to the active
destination, so switching to **Diary / Kanban** runs only enabled Diary presets
and ignores built-in Steam collection checkboxes. If **Size on disk** is part
of a multi-rule built-in batch and no Steam libraries are found, that step is
skipped with a notice in the preview.

![AutoCat chooser with built-in and saved rules selected for Run all](../assets/screenshots/autocat-run-all.png)

![AutoCat preview](../assets/autocat.png)

!!! tip "Prefer explicit rule names"
    Name the collection after the rule's meaning, such as `Backlog - Under 20 hours`, rather than the implementation detail that produced it.

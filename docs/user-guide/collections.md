# Collections

Repressurizer reads Steam's modern collection catalog and, when available, the matching Steam UI LevelDB value.

## Supported operations

- Create, rename, duplicate, merge, delete, and color collections.
- Drag individual games or move them in bulk.
- Sort and filter before selecting games.
- Hide local-only entries from collection workflows.
- Preview every collection that will change before saving.

## Turn categories into tags

Local tags are your own labels on games. You can add them on a game's page, or
create them from categories you already have:

1. Right-click a category in the sidebar and choose **Add as tags…**. To start
   with several, Ctrl-click or Shift-click them first.
2. Tick the categories to use, or choose **Select all**. Each row shows the tag
   it creates.
3. Clear **Leave out prefixes in parentheses** if you want **(Tag) RPG** to
   become `(tag) rpg` and not `rpg`.
4. Choose **Add tags**. The confirmation message has an **Undo** button.

Your categories don't change, and existing tags are kept. Tags are saved in
Repressurizer and are not written to Steam. Dynamic collections and **Hidden**
can't be used. Filter by tag from the tag button in the toolbar, or search with
`tag:rpg`.

## Recommended workflow

1. Load the current Steam library before making edits.
2. Narrow the game list with search or filters.
3. Apply collection changes.
4. Inspect the save preview, especially removed memberships.
5. Close Steam and save with backups enabled.
6. Reopen Steam and verify a small sample.

!!! danger "Do not save while Steam is running"
    Steam can rewrite the same local data. Concurrent writes can discard either Steam's changes or Repressurizer's changes.

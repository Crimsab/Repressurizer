import { useMemo, useState } from "react";
import { Tag, X } from "@phosphor-icons/react";
import { hasLabelPrefix, planCollectionTags, taggableCollections, tagFromCollectionName } from "../../lib/collectionTags";
import { sortCollectionsForDisplay } from "../../lib/collectionSort";
import { useT } from "../../lib/i18n";
import { useCategoryStore } from "../../stores/categoryStore";
import { useGameStore } from "../../stores/gameStore";
import { useTagsStore } from "../../stores/tagsStore";
import { useToastStore } from "../../stores/toastStore";
import { DialogOverlay } from "../ui/DialogOverlay";

interface CategoriesToTagsDialogProps {
  initialKeys: string[];
  onClose: () => void;
}

export function CategoriesToTagsDialog({ initialKeys, onClose }: CategoriesToTagsDialogProps) {
  const t = useT();
  const collections = useCategoryStore((s) => s.collections);
  const games = useGameStore((s) => s.games);
  const tags = useTagsStore((s) => s.tags);
  const [selected, setSelected] = useState(() => new Set(initialKeys));
  const [query, setQuery] = useState("");
  const [stripPrefix, setStripPrefix] = useState(true);

  const choices = useMemo(() => {
    const items = sortCollectionsForDisplay(taggableCollections(collections)).map((collection) => ({
      collection,
      gameCount: collection.added.filter((appId) => games[appId]).length,
    }));
    // Keep what the user picked in the sidebar at the top; the rest of a long list follows.
    const initial = new Set(initialKeys);
    return [...items.filter((item) => initial.has(item.collection.key)), ...items.filter((item) => !initial.has(item.collection.key))];
  }, [collections, games, initialKeys]);
  const chosen = useMemo(
    () => choices.map((item) => item.collection).filter((collection) => selected.has(collection.key)),
    [choices, selected],
  );
  const additions = useMemo(() => planCollectionTags(chosen, games, tags, stripPrefix), [chosen, games, tags, stripPrefix]);
  const gameCount = Object.keys(additions).length;
  const tagCount = useMemo(() => new Set(Object.values(additions).flat()).size, [additions]);
  const showPrefixOption = useMemo(() => choices.some((item) => hasLabelPrefix(item.collection.name)), [choices]);

  const needle = query.trim().toLowerCase();
  const visible = needle ? choices.filter((item) => item.collection.name.toLowerCase().includes(needle)) : choices;
  const allVisibleSelected = visible.length > 0 && visible.every((item) => selected.has(item.collection.key));

  const setMany = (keys: string[], checked: boolean) => setSelected((current) => {
    const next = new Set(current);
    for (const key of keys) {
      if (checked) next.add(key);
      else next.delete(key);
    }
    return next;
  });

  const handleAdd = () => {
    if (gameCount === 0) return;
    useTagsStore.getState().addTagsToGames(additions);
    useToastStore.getState().addAction(
      "success",
      t("categoryTags.done", { tags: tagCount, games: gameCount }),
      t("common.undo"),
      () => useTagsStore.getState().removeTagsFromGames(additions),
    );
    onClose();
  };

  return (
    <DialogOverlay
      label={t("categoryTags.title")}
      onClose={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex max-h-full w-full max-w-lg animate-fade-in flex-col overflow-hidden rounded-2xl border border-repressurizer-border bg-repressurizer-surface shadow-dialog">
        <header className="shrink-0 border-b border-repressurizer-border px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Tag size={18} weight="duotone" className="shrink-0 text-repressurizer-accent" />
              <h2 className="text-base font-semibold text-repressurizer-text">{t("categoryTags.title")}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="btn-press flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-repressurizer-text-muted hover:bg-repressurizer-surface-hover hover:text-repressurizer-text"
            >
              <X size={16} weight="bold" />
            </button>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-repressurizer-text-muted">{t("categoryTags.desc")}</p>
          <div className="mt-3 flex items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("categoryTags.filter")}
              aria-label={t("categoryTags.filter")}
              className="min-w-0 flex-1 rounded-lg border border-repressurizer-border bg-repressurizer-bg px-3 py-1.5 text-sm text-repressurizer-text placeholder:text-repressurizer-text-faint focus:border-repressurizer-accent focus:outline-none"
            />
            <button
              type="button"
              disabled={visible.length === 0}
              onClick={() => setMany(visible.map((item) => item.collection.key), !allVisibleSelected)}
              className="btn-press shrink-0 rounded-lg border border-repressurizer-border bg-repressurizer-bg px-2.5 py-1.5 text-xs font-medium text-repressurizer-text-muted transition-colors hover:border-repressurizer-accent hover:text-repressurizer-accent disabled:opacity-40"
            >
              {t(allVisibleSelected ? "auto.batch.clearSelection" : "auto.batch.selectAll")}
            </button>
          </div>
          {showPrefixOption && (
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-repressurizer-text">
              <input
                type="checkbox"
                checked={stripPrefix}
                onChange={(e) => setStripPrefix(e.target.checked)}
                className="focus-ring h-4 w-4 shrink-0 accent-repressurizer-accent"
              />
              {t("categoryTags.stripPrefix")}
            </label>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-2" data-testid="category-tags-list">
          {visible.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-repressurizer-text-muted">{t("categoryTags.empty")}</p>
          ) : visible.map(({ collection, gameCount: count }) => (
            <label
              key={collection.key}
              className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-repressurizer-surface-hover"
            >
              <input
                type="checkbox"
                checked={selected.has(collection.key)}
                onChange={(e) => setMany([collection.key], e.target.checked)}
                className="focus-ring h-4 w-4 shrink-0 accent-repressurizer-accent"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-repressurizer-text" title={collection.name}>{collection.name}</span>
                <span className="block truncate text-xs text-repressurizer-text-muted">#{tagFromCollectionName(collection.name, stripPrefix)}</span>
              </span>
              <span className="shrink-0 font-mono text-xs tabular-nums text-repressurizer-text-muted">
                {t("auto.gamesCount", { count })}
              </span>
            </label>
          ))}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-repressurizer-border px-5 py-3">
          <p role="status" className="min-w-0 text-xs tabular-nums text-repressurizer-text-muted">
            {chosen.length === 0
              ? ""
              : gameCount > 0
                ? t("categoryTags.summary", { tags: tagCount, games: gameCount })
                : t("categoryTags.nothingNew")}
          </p>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onClose} className="btn-press rounded-lg px-3 py-2 text-sm text-repressurizer-text-muted hover:bg-repressurizer-surface-hover hover:text-repressurizer-text">
              {t("common.cancel")}
            </button>
            <button
              type="button"
              onClick={handleAdd}
              disabled={gameCount === 0}
              className="btn-press rounded-lg bg-repressurizer-accent px-4 py-2 text-sm font-medium text-white hover:bg-repressurizer-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("categoryTags.confirm")}
            </button>
          </div>
        </footer>
      </div>
    </DialogOverlay>
  );
}

import { useRef, useState } from "react";
import { MagnifyingGlass, PushPin, GearSix, Robot, type Icon } from "@phosphor-icons/react";
import { useT } from "../../lib/i18n";
import { toolSections, type ToolbarToolId } from "../../lib/toolbarTools";
import { libraryTools, openLibraryTool, toolDestination } from "../studio/libraryTools";
import { normalizeSearchText } from "../../lib/search";
import "./toolMenu.css";

export interface Tool {
  key: string;
  label: string;
  Icon: Icon;
  open: () => void;
  loader: () => Promise<unknown>;
  badge: number;
}

export function ToolMenu({
  tools,
  pins,
  configure,
  settings,
  autoCat,
  close,
}: {
  tools: Tool[];
  pins: Set<string>;
  configure: (key: ToolbarToolId, action: "pin") => void;
  settings: () => void;
  autoCat: () => void;
  close: () => void;
}) {
  const t = useT();
  const [query, search] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const q = normalizeSearchText(query);
  const matches = tools.filter((tool) => {
    if (!q) return true;
    const source = libraryTools.find(([id]) => id === tool.key);
    const name = normalizeSearchText(
      [
        tool.label,
        tool.key,
        source?.[2],
        source?.[3],
        tool.key === "controller" ? "steam deck" : tool.key === "saves" ? "backup pcgamingwiki" : "",
      ].join(" "),
    );
    return q.split(" ").every((part) => name.includes(part));
  });
  const buttons = () =>
    Array.from(container.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []).filter(
      (el) => el.offsetWidth,
    );
  return (
    <div
      ref={container}
      data-tool-menu
      className="tool-menu"
      role="menu"
      aria-label={t("toolbar.more")}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          buttons()[0]?.click();
          return;
        }
        if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        const entries = buttons();
        const i = entries.indexOf(document.activeElement as HTMLButtonElement);
        entries[
          i < 0
            ? event.key === "ArrowDown"
              ? 0
              : entries.length - 1
            : (i + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length
        ]?.focus();
      }}
    >
      <label className="tm-find">
        <MagnifyingGlass size={16} />
        <input
          aria-label={t("library.findTool")}
          placeholder={t("library.findTool")}
          type="search"
          autoFocus={window.innerWidth > 720}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="tm-body">
        {!matches.length && <p role="status">{t("common.noResults")}</p>}
        {toolSections.map(([section, ids]) => {
          const items = matches.filter((item) => (ids as readonly string[]).includes(item.key));
          if (!items.length) return null;
          return (
            <section key={section}>
              <h3>{t(`library.${section}`)}</h3>
              {items.map(({ key, Icon, label, open, loader, badge }) => {
                const pinned = pins.has(key);
                const entry = libraryTools.find(([id]) => id === key);
                const target = toolDestination(key, q);
                const hint =
                  key === "progress"
                    ? "Game DNA · Wrapped"
                    : key === "catalog"
                      ? "DLC · Artwork"
                      : key === "controller"
                        ? "Steam Deck"
                        : key === "transfer"
                          ? "Epic · GOG · Playnite"
                          : "";
                const pinLabel =
                  (pinned ? t("settings.toolbar.inMore") : t("settings.toolbar.pinned")) + " · " + label;
                return (
                  <div className="tm-line" key={key}>
                    <button
                      type="button"
                      role="menuitem"
                      className="tm-item"
                      aria-label={label}
                      onClick={() => {
                        close();
                        if (target && entry) openLibraryTool(entry[0], target);
                        else open();
                      }}
                      onPointerEnter={() => void loader().catch(() => {})}
                      onFocus={() => void loader().catch(() => {})}
                    >
                      <Icon size={16} />
                      <span>
                        {label}
                        {hint && <small>{hint}</small>}
                      </span>
                      {badge > 0 && <b>{badge}</b>}
                    </button>
                    <button
                      className="tm-pin"
                      type="button"
                      aria-label={pinLabel}
                      title={pinLabel}
                      aria-pressed={pinned}
                      onClick={() => configure(key as ToolbarToolId, "pin")}
                    >
                      <PushPin size={14} weight={pinned ? "fill" : "regular"} />
                    </button>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      {!q && (
        <div className="tm-foot">
          <button
            className="tm-item"
            type="button"
            role="menuitem"
            onClick={() => {
              close();
              autoCat();
            }}
          >
            <Robot size={16} />
            {t("toolbar.autoCategorize")}
          </button>
          <button
            className="tm-item"
            type="button"
            role="menuitem"
            onClick={() => {
              close();
              settings();
            }}
          >
            <GearSix size={16} />
            {t("toolbar.settings")}
          </button>
        </div>
      )}
    </div>
  );
}

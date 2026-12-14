import { lazy, Suspense, useState } from "react";
import { ArrowCounterClockwise, ArrowLeft, GameController, X } from "@phosphor-icons/react";
import { useT } from "../../lib/i18n";
import { open } from "@tauri-apps/plugin-shell";
import { useGameStore } from "../../stores/gameStore";
import { useCategoryStore } from "../../stores/categoryStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useToastStore } from "../../stores/toastStore";
import { DialogOverlay } from "../ui/DialogOverlay";
import { ResizableDialogPanel } from "../ui/ResizableDialogPanel";
import { libraryTools, openLibraryTool, type LibraryToolId } from "./libraryTools";
import type { StudioProps } from "./types";
import "./studio.css";

const History = lazy(() => import("./History").then((m) => ({ default: m.History })));
const Organize = lazy(() => import("./Organize").then((m) => ({ default: m.Organize })));
const Catalog = lazy(() => import("./Catalog").then((m) => ({ default: m.Catalog })));
const Progress = lazy(() => import("./Progress").then((m) => ({ default: m.Progress })));
const Transfers = lazy(() => import("./Transfers").then((m) => ({ default: m.Transfers })));
const SaveVault = lazy(() => import("./SaveVault").then((m) => ({ default: m.SaveVault })));
const Collections = lazy(() => import("./Collections").then((m) => ({ default: m.Collections })));
const Shelves = lazy(() => import("./Shelves").then((m) => ({ default: m.Shelves })));
const Deck = lazy(() => import("./Deck").then((m) => ({ default: m.Deck })));
const Detail = lazy(() =>
  import("../games/game-detail/GameDetailPage").then((m) => ({ default: m.GameDetailPage })),
);

interface Props {
  id: LibraryToolId;
  seed?: string;
  onClose: () => void;
}

export default function LibraryTool({ id, seed, onClose }: Props) {
  const account = useSettingsStore((s) => s.steamId64 || s.steamId3 || "local");
  const it = useSettingsStore((s) => s.language === "it");
  const dirty = useCategoryStore((s) => s.dirty && s._history.length > 0);
  const [picked, onGame] = useState(0);
  const selected = useGameStore((s) => s.games[picked]);
  const [, Icon] = libraryTools.find(([key]) => key === id)!;
  const t = useT();
  const title = t(`library.${id}`);
  const props: StudioProps = {
    account,
    it,
    demo: false,
    onGame,
    onPlay: (appId) => {
      if (!Number.isSafeInteger(appId) || appId <= 0 || !useGameStore.getState().games[appId]) return;
      void open("steam://rungameid/" + appId).catch(() =>
        useToastStore.getState().error(it ? "Steam non disponibile" : "Steam unavailable"),
      );
    },
  };
  const loading = (
    <div role="status" className="p-4 text-xs text-repressurizer-text-muted">
      {it ? "Caricamento…" : "Loading…"}
    </div>
  );
  const detail = selected && (
    <Suspense fallback={null}>
      <Detail game={selected} onClose={() => onGame(0)} />
    </Suspense>
  );
  if (id === "controller")
    return (
      <div className="rp-studio rp-controller-host">
        <Suspense fallback={loading}>
          <Deck {...props} exit={onClose} />
        </Suspense>
      </div>
    );
  if (id === "shelves")
    return (
      <>
        <div className="rp-studio rp-integrated rp-main" data-library-shelves>
          <Suspense fallback={loading}>
            <Shelves
              {...props}
              imports={() => openLibraryTool("transfer")}
              edit={(query) => openLibraryTool("lists", query)}
              control={
                <>
                  <button type="button" className="rp-button" onClick={() => openLibraryTool("controller")}>
                    <GameController size={16} />
                    Steam Deck
                  </button>
                  <button type="button" className="rp-button" onClick={onClose}>
                    <ArrowLeft size={15} />
                    {it ? "Libreria" : "Library"}
                  </button>
                </>
              }
            />
          </Suspense>
        </div>
        {detail}
      </>
    );
  return (
    <>
      <DialogOverlay
        label={title}
        onClose={() => {
          if (!selected && !document.querySelector("dialog[open]")) onClose();
        }}
        data-library-tool={id}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      >
        <ResizableDialogPanel
          dialogId={"library-" + id}
          defaultSize={{ width: 940, height: 720 }}
          className="relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-repressurizer-border bg-repressurizer-surface animate-fade-in shadow-dialog"
        >
          {({ sizeControls }) => (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-repressurizer-border px-4 py-3 sm:px-6 sm:py-4">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon size={18} weight="duotone" className="shrink-0 text-repressurizer-accent" />
                  <h2 className="truncate text-base font-semibold tracking-tight text-white" title={title}>
                    {title}
                  </h2>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {dirty && ["doctor", "examples", "catalog", "lists"].includes(id) && (
                    <button
                      className="btn-press flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-repressurizer-text-muted hover:bg-repressurizer-surface-hover"
                      onClick={() => useCategoryStore.getState().undo()}
                    >
                      <ArrowCounterClockwise size={15} />
                      {it ? "Annulla modifica" : "Undo edit"}
                    </button>
                  )}
                  {sizeControls}
                  <button
                    onClick={onClose}
                    aria-label={it ? "Chiudi" : "Close"}
                    className="btn-press flex h-7 w-7 items-center justify-center rounded-lg text-repressurizer-text-muted hover:bg-repressurizer-surface-hover hover:text-white"
                  >
                    <X size={16} weight="bold" />
                  </button>
                </div>
              </div>
              <div className="rp-studio rp-integrated" key={account}>
                <Suspense fallback={loading}>
                  {id === "history" ? <History {...props} /> : id === "lists" ? (
                    <Collections {...props} seed={seed} />
                  ) : id === "examples" || id === "doctor" ? (
                    <Organize {...props} initialDoctor={id === "doctor"} />
                  ) : id === "catalog" ? (
                    <Catalog {...props} initialView={seed} />
                  ) : id === "progress" ? (
                    <Progress {...props} initialView={seed} />
                  ) : id === "transfer" ? (
                    <Transfers {...props} />
                  ) : (
                    <SaveVault {...props} initialGameId={seed ? Number(seed) : undefined} />
                  )}
                </Suspense>
              </div>
            </>
          )}
        </ResizableDialogPanel>
      </DialogOverlay>
      {detail}
    </>
  );
}

import { lazy, Suspense, useMemo, useState } from "react";
import { ArrowSquareOut } from "@phosphor-icons/react";
import { gameLinks } from "../../lib/libraryLinks";
import { open } from "@tauri-apps/plugin-shell";
import { useT } from "../../lib/i18n";
import { normalizeSearchText } from "../../lib/search";
import { protonDbTierLabel } from "../../lib/protondb";
import type { OwnedGame } from "../../lib/types";
import { steamGridDbSearchUrl } from "../../stores/customArtworkStore";
import { useGameStore } from "../../stores/gameStore";
import { useHltbStore } from "../../stores/hltbStore";
import { useProtonDbStore } from "../../stores/protonDbStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { openLibraryTool } from "../studio/libraryTools";

const GameDetail = lazy(() => import("../games/game-detail/GameDetailPage").then((m) => ({ default: m.GameDetailPage })));
const action = "btn-press focus-ring inline-flex items-center gap-1.5 rounded-lg border border-repressurizer-border bg-repressurizer-surface px-3 py-2 text-left text-xs text-repressurizer-text hover:border-repressurizer-accent";

export function LibraryLinks({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium text-repressurizer-text">{t("library.tools")}</h3>
      <div className="flex flex-wrap gap-2">
        {(["transfer", "catalog", "doctor", "saves", "history"] as const).map((id) => (
          <button key={id} type="button" className={action} onClick={() => {
            onClose();
            openLibraryTool(id);
          }}>
            {t(`library.${id}`)}
          </button>
        ))}
      </div>
    </section>
  );
}

// Keep the picker bounded even with tens of thousands of games.
export function findIntegrationGames(games: OwnedGame[], query: string) {
  const term = normalizeSearchText(query);
  if (!term) return [];
  const matches: OwnedGame[] = [];
  const exactId = /^\d+$/.test(term) && games.find((game) => String(game.appid) === term);
  if (exactId) return [exactId];
  for (const game of games) {
    const name = normalizeSearchText(game.name);
    if (name === term) matches.unshift(game);
    else if (matches.length < 6 && name.includes(term)) matches.push(game);
    if (matches.length > 6) matches.pop();
  }
  return matches.slice(0, 6);
}

export function GameSources({ onNavigate }: { onNavigate: (id: string) => void }) {
  const t = useT();
  const games = useGameStore((s) => s.games);
  const selected = useGameStore((s) => s.selectedGameIds);
  const locale = useSettingsStore((s) => s.language);
  const [picked, setPicked] = useState<number>();
  const [query, setQuery] = useState("");
  const [failed, setFailed] = useState(false);
  const [details, setDetails] = useState(false);
  const list = useMemo(() => Object.values(games), [games]);
  const initial = useMemo(() => list.find((g) => selected[g.appid]) ??
    list.reduce<OwnedGame | undefined>((best, g) =>
      !best || g.rtime_last_played > best.rtime_last_played ? g : best, undefined), [list, selected]);
  const matches = useMemo(() => findIntegrationGames(list, query), [list, query]);
  const game = (picked && games[picked]) || initial;
  const links = game && gameLinks(game.appid);
  const tier = useProtonDbStore((s) => game && s.summaries[game.appid]?.tier);
  const hours = useHltbStore((s) => game && s.data[game.appid]?.main_story);
  if (!game) return <p className="text-xs text-repressurizer-text-muted">{t("diary.pages.noGames")}</p>;

  function pick(id: number) {
    setPicked(id);
    setFailed(false);
    setQuery("");
  }
  async function visit(url: string) {
    setFailed(false);
    try {
      await open(url);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="space-y-3">
      <input
        type="search"
        className="focus-ring w-full rounded-lg border border-repressurizer-border bg-repressurizer-bg px-3 py-2 text-base sm:text-sm text-repressurizer-text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" && matches[0]) pick(matches[0].appid);
          if (event.key === "Escape" && query) {
            event.preventDefault();
            setQuery("");
          }
        }}
        aria-label={t("health.searchGames")}
        placeholder={`${t("health.searchGames")} / App ID`}
      />
      {query.trim() ? (
        <div className="space-y-1">
          {!matches.length && <p role="status" className="text-xs text-repressurizer-text-muted">{t("common.noResults")}</p>}
          {matches.map(({ appid, name }) => (
            <button type="button" key={appid} onClick={() => pick(appid)}
              className="focus-ring flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-repressurizer-text hover:bg-repressurizer-surface-hover">
              <span className="min-w-0 break-words">{name}</span>
              <span className="text-xs text-repressurizer-text-muted">{appid}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words text-sm font-medium text-repressurizer-text">{game.name}</span>
            <button type="button" className="focus-ring text-xs text-repressurizer-accent hover:underline"
              onClick={() => setDetails(true)}>{t("collectionCompare.openDetails")}</button>
          </div>
          <div className="flex flex-wrap gap-2">
            {Number.isSafeInteger(game.appid) && game.appid > 0 && game.appid < 0x80000000 && (
              <button type="button" className={action} onClick={() => void visit(`https://www.protondb.com/app/${game.appid}`)}>
                ProtonDB {tier && tier !== "pending" && protonDbTierLabel(tier)} <ArrowSquareOut size={14} />
              </button>
            )}
            {links && <>
              <button type="button" className={action} onClick={() => void visit(links.wiki)}>
                PCGamingWiki <ArrowSquareOut size={14} />
              </button>
              <button type="button" className={action} onClick={() => void visit(links.database)}>
                SteamDB <ArrowSquareOut size={14} />
              </button>
            </>}
            <button type="button" className={action} onClick={() => void visit(steamGridDbSearchUrl(game.name))}>
              {t("detail.artwork.browseSteamGridDb")} <ArrowSquareOut size={14} />
            </button>
          </div>
          {failed && <p role="alert" className="text-xs text-repressurizer-danger">{t("settings.integration.openFailed")}</p>}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-repressurizer-text-muted">
              {hours == null ? t("detail.hltbNotFound") :
                `HLTB · ${t("library.duration")} ${hours.toLocaleString(locale, { maximumFractionDigits: 1 })} h`}
            </span>
            <button type="button" className="focus-ring text-repressurizer-accent hover:underline"
              onClick={() => onNavigate("performance")}>{t("settings.hltbTimeMode")}</button>
            <button type="button" className="focus-ring text-repressurizer-accent hover:underline"
              onClick={() => onNavigate("ignored")}>{t("ignored.hltb")}</button>
          </div>
        </>
      )}
      {details && <Suspense fallback={<div className="skeleton h-10" />}>
        <GameDetail game={game} onClose={() => setDetails(false)} />
      </Suspense>}
    </div>
  );
}

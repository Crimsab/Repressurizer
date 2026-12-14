import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowCounterClockwise, CaretLeft, CaretRight, PencilSimple, Play, Trash } from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import type { OwnedGame } from "../../lib/types";
import { useGameStore } from "../../stores/gameStore";
import { useReviewStore } from "../../stores/reviewStore";
import { useStatusStore } from "../../stores/statusStore";
import { useDiaryStore } from "../../stores/diaryStore";
import { usePlayHistoryStore } from "../../stores/playHistoryStore";
import { useToastStore } from "../../stores/toastStore";
import { Cover } from "./Cover";
import type { StudioProps } from "./types";
import { useLocal } from "./useLocal";
import {
  activityTrend, periodGenres, appointmentMinutes, calendarMonth, challengeProgress, dayKey, formatTime,
  gameDNA, localDate, observedActivity, recommendForMe, replaceItem, wrapped,
  type Activity, type Affinity, type Appointment, type Challenge,
} from "./progressModel";
import { drawPoster, exportPoster } from "./progressPoster";
import "./progress.css";

type View = "dna" | "wrapped" | "challenges" | "calendar";
type HistoryProps = StudioProps & { games: Record<number, OwnedGame>; activity: Activity[] };
const language = (it: boolean) => it ? "it-IT" : "en-US";
const translate = (it: boolean) => (en: string, itText: string) => it ? itText : en;
const shortDate = (day: string, it: boolean) => localDate(day).toLocaleDateString(language(it), { dateStyle: "medium" });

type ProgressProps = StudioProps & {initialView?: string};
export function Progress(props: ProgressProps) {
  return <ProgressTabs key={props.account} {...props} />;
}

function ProgressTabs(props: ProgressProps) {
  const tr = translate(props.it);
  const [view, setView] = useState<View>(props.initialView==="wrapped"||props.initialView==="challenges"||props.initialView==="calendar"?props.initialView:"dna");
  const [selected, setSelected] = useState(() => dayKey(new Date()));
  const [recap, setRecap] = useState("");
  const games = useGameStore(s => s.games);
  const sessions = usePlayHistoryStore(s => s.data.sessions);
  const events = useDiaryStore(s => s.statusEvents);
  const activity = useMemo(() => observedActivity(games, sessions, events), [games, sessions, events]);
  const [goals, setGoals, undoGoal] = useLocal<Challenge[]>(props.account, "challenges", []);
  const [plans, setPlans, undoPlan] = useLocal<Appointment[]>(props.account, "agenda", []);
  const tabs: Record<View, string> = {
    dna: "Game DNA", wrapped: "Wrapped", challenges: tr("Backlog challenges", "Sfide backlog"), calendar: tr("Calendar", "Calendario"),
  };
  const shared = { ...props, games, activity };
  return <div className="rp-stack rp-progress">
    <div className="rp-tabs">
      {(Object.keys(tabs) as View[]).map(key =>
        <button key={key} aria-pressed={view === key} onClick={() => setView(key)}>{tabs[key]}</button>)}
    </div>
    {view === "dna" && <DNA {...shared} open={period => { setRecap(period); setView("wrapped"); }} />}
    {view === "wrapped" && <Wrapped {...shared} initial={recap} />}
    {view === "challenges" && <Challenges {...shared} goals={goals} undo={undoGoal}
      change={(goal, remove) => setGoals(prev => replaceItem(prev, goal, remove))}
      showDay={day => { setSelected(day); setView("calendar"); }} />}
    {view === "calendar" && <Calendar {...shared} selected={selected} select={setSelected} goals={goals} plans={plans}
      undo={undoPlan} change={(plan, remove) => setPlans(prev => replaceItem(prev, plan, remove))} />}
  </div>;
}

function GameRow({ game, onGame, children }: { game: OwnedGame; onGame: StudioProps["onGame"]; children: ReactNode }) {
  return <button className="rp-pg-game" onClick={() => onGame(game.appid)}>
    <span aria-hidden="true"><Cover id={game.appid} name={game.name} /></span>
    <strong>{game.name}</strong>
    <span className="rp-muted">{children}</span>
  </button>;
}

function Ranking({ labels, title, it }: { labels: Affinity[]; title: string; it: boolean }) {
  const format = new Intl.NumberFormat(language(it), { maximumFractionDigits: 1 });
  const tr = translate(it);
  if (!labels.length) return null;
  return <div className="rp-stack">
    <h3 className="rp-title">{title}</h3>
    {labels.slice(0, 5).map(label => <div key={label.name}>
      <div className="rp-row">
        <strong>{label.name}</strong>
        <span className="rp-muted rp-end">{tr("Games", "Giochi")} {format.format(label.games)}</span>
        {label.ratings > 0 && <span title={tr("Average rating", "Voto medio")}>{format.format(label.totalRating / label.ratings)}/10</span>}
        <span>{formatTime(label.minutes, it)}</span>
      </div>
      <span className="rp-muted">{label.example.name}</span>
      <div className="rp-pg-meter" aria-hidden="true"><div style={{ width: (100 * label.weight / labels[0].weight) + "%" }} /></div>
    </div>)}
  </div>;
}

function periodTitle(key: string, it: boolean) {
  return key.length === 4 ? key : localDate(key + "-01").toLocaleDateString(language(it), { month: "long", year: "numeric" });
}

function PeriodTabs({ yearly, change, it }: { yearly: boolean; change: (year: boolean) => void; it: boolean }) {
  const tr = translate(it);
  return <div className="rp-tabs">
    {[false, true].map(y => <button key={String(y)} aria-pressed={yearly === y} onClick={() => change(y)}>
      {y ? tr("Yearly", "Annuale") : tr("Monthly", "Mensile")}
    </button>)}
  </div>;
}

function Trend({ activity, it, open }: { activity: Activity[]; it: boolean; open: (key: string) => void }) {
  const tr = translate(it);
  const [yearly, setYearly] = useState(false);
  const last = activity.reduce((latest, a) => a.minutes && a.day > latest ? a.day : latest, "");
  const end = last.slice(0, yearly ? 4 : 7);
  const rows = useMemo(() => end ? activityTrend(activity, end) : [], [activity, end]);
  const peak = Math.max(1, ...rows.map(row => row.minutes ?? 0));
  if (!rows.length) return <p className="rp-muted">{tr(
    "Only lifetime totals are available. Refresh the library after playing to track changes.",
    "Sono disponibili solo i totali. Aggiorna la libreria dopo aver giocato per seguire l’andamento."
  )}</p>;
  return <section className="rp-panel rp-stack">
    <div className="rp-row">
      <h3 className="rp-title rp-grow">{tr("Recorded playtime", "Tempo registrato")}</h3>
      <PeriodTabs it={it} yearly={yearly} change={setYearly} />
    </div>
    <div className="rp-pg-trend">{rows.map(({ key, minutes }) =>
      <button key={key} disabled={!minutes} onClick={() => open(key)}>
        <span>{periodTitle(key, it)}</span>
        <span className="rp-pg-track" aria-hidden="true"><span style={{ width: (100 * (minutes ?? 0) / peak) + "%" }} /></span>
        <span>{minutes ? formatTime(minutes, it) : tr("No data", "Nessun dato")}</span>
      </button>)}</div>
  </section>;
}

function DNA({ it, onGame, games, activity, open }: HistoryProps & { open: (key: string) => void }) {
  const tr = translate(it);
  const details = useGameStore(s => s.details);
  const reviews = useReviewStore(s => s.reviews);
  const statuses = useStatusStore(s => s.statuses);
  const entries = useDiaryStore(s => s.entries);
  const removed = useDiaryStore(s => s.boardPrefs.removedAppIds);
  const dna = useMemo(() => gameDNA(games, details, reviews), [games, details, reviews]);
  const suggestions = useMemo(() => recommendForMe(games, details, reviews, statuses, entries, removed, dna).slice(0, 5),
    [games, details, reviews, statuses, entries, removed, dna]);
  const fmt = new Intl.NumberFormat(language(it), { maximumFractionDigits: 1 });
  if (!dna.played.length && !dna.rated) return <p className="rp-empty">
    {tr("Play a game or rate one in Diary to see your tastes.", "Gioca o dai un voto nel diario per scoprire i tuoi gusti.")}
  </p>;
  return <>
    <section className="rp-panel rp-stack">
      <div className="rp-row rp-pg-facts">
        <strong>{formatTime(dna.minutes, it)}</strong>
        <span>{tr("Lifetime playtime", "Tempo totale")}</span>
        <span>{tr("Games played", "Giochi avviati")} {fmt.format(dna.played.length)}</span>
        {dna.rating != null && <span>{tr("Average rating", "Voto medio")} {fmt.format(dna.rating)}/10</span>}
        <span className="rp-muted">{tr("Ratings", "Voti")} {fmt.format(dna.rated)}</span>
      </div>
      {dna.tagged ? <>
        <div className="rp-columns">
          <Ranking labels={dna.genres} title={tr("Favorite genres", "Generi preferiti")} it={it} />
          <Ranking labels={dna.tags} title={tr("Favorite tags", "Tag preferiti")} it={it} />
        </div>
        <p className="rp-muted">{tr(
          "High ratings boost affinity. Each extra hour counts a little less. Each row names the game that contributed most.",
          "I voti alti aumentano l’affinità. Ogni ora in più pesa un po’ meno. Per ogni voce vedi il gioco che ha inciso di più."
        )} {tr("Games with genre data", "Giochi con genere noto")} {fmt.format(dna.withGenre)} / {fmt.format(dna.considered)}.</p>
      </> : <p className="rp-muted">{tr("No genre or tag data for these games.", "Generi e tag non disponibili per questi giochi.")}</p>}
    </section>
    <Trend activity={activity} it={it} open={open} />
    <div className="rp-columns">
      {!!dna.played.length && <section className="rp-panel rp-stack">
        <h3 className="rp-title">{tr("Most played", "Più giocati")}</h3>
        <div className="rp-list">{dna.played.slice(0, 5).map(game =>
          <GameRow key={game.appid} game={game} onGame={onGame}>{formatTime(game.playtime_forever, it)}</GameRow>)}</div>
      </section>}
      {!!dna.tagged && <section className="rp-panel rp-stack">
        <h3 className="rp-title">{tr("Backlog matches", "Dal tuo backlog")}</h3>
        {suggestions.length ? <div className="rp-list">{suggestions.map(({ game, reasons, example }) =>
          <GameRow key={game.appid} game={game} onGame={onGame}>
            {reasons[0]} {tr("like", "come in")} {example.name}
            {reasons.length > 1 && <><br />{tr("Also", "Anche")} {reasons.slice(1).join(", ")}</>}
          </GameRow>)}</div> :
          <p className="rp-muted">{tr("No unplayed games match yet.", "Nessuna corrispondenza tra i giochi da iniziare.")}</p>}
      </section>}
    </div>
  </>;
}

function Wrapped({ activity, games, it, demo, onGame, initial }: HistoryProps & { initial: string }) {
  const tr = translate(it);
  const details = useGameStore(s => s.details);
  const [yearly, setYearly] = useState(initial.length === 4);
  const [selected, setSelected] = useState(initial);
  const [ready, setReady] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const periods = useMemo(() => [...new Set(activity.filter(a => a.minutes > 0)
    .map(a => a.day.slice(0, yearly ? 4 : 7)))].sort().reverse(), [activity, yearly]);
  const period = periods.find(key => key.startsWith(selected) || selected.startsWith(key)) ?? periods[0];
  const summary = useMemo(() => period ? wrapped(activity, period) : null, [activity, period]);
  const breakdown = useMemo(() => periodGenres(summary?.top ?? [], details), [summary, details]);
  const previous = useMemo(() => period ? activityTrend(activity, period, 2)[0] : null, [activity, period]);
  const title = period ? periodTitle(period, it) : "";
  useEffect(() => {
    setReady(Boolean(canvas.current && summary && drawPoster(canvas.current, summary, games, title, it, demo)));
  }, [summary, games, title, it, demo]);
  if (!summary) return <p className="rp-empty">{tr(
    "No recorded playtime changes yet. Refresh your library after playing to start your first recap.",
    "Nessuna variazione di tempo registrata. Aggiorna la libreria dopo aver giocato per il primo riepilogo."
  )}</p>;
  const delta = previous?.minutes ? summary.minutes - previous.minutes : null;
  const binLabel = (index: number) => yearly ? periodTitle(period + "-" + String(index + 1).padStart(2, "0"), it)
    : shortDate(period + "-" + String(index + 1).padStart(2, "0"), it);
  const peak = Math.max(...summary.bins);
  const download = async () => {
    if (!canvas.current) return;
    try {
      await exportPoster(canvas.current, period);
    } catch {
      useToastStore.getState().error(tr("Couldn’t export the image. Try a new filename.", "Esportazione non riuscita. Prova con un altro nome."));
    }
  };
  return <div className="rp-stack">
    <div className="rp-row">
      <PeriodTabs it={it} yearly={yearly} change={y => { setSelected(period); setYearly(y); }} />
      <label className="rp-row">{tr("Period", "Periodo")}
        <select className="rp-field" value={period} onChange={e => setSelected(e.target.value)}>
          {periods.map(key => <option value={key} key={key}>{periodTitle(key, it)}</option>)}
        </select>
      </label>
      <button className="rp-action rp-end" onClick={download} disabled={!ready}>
        {tr("Save image", "Salva immagine")} ({isTauri() ? "SVG" : "PNG"})
      </button>
    </div>
    <div className="rp-columns">
      <canvas className="rp-pg-poster" ref={canvas} width="1080" height="1080" role="img"
        aria-label={`Wrapped ${title}, ${formatTime(summary.minutes, it)}`} />
      <section className="rp-panel rp-stack">
        <h3 className="rp-title">{title}</h3>
        <div className="rp-row">
          <strong>{formatTime(summary.minutes, it)}</strong>
          <span>{tr("Days recorded", "Giorni registrati")} {summary.days}</span>
          <span>{tr("First plays", "Primi avvii")} {summary.started}</span>
        </div>
        {previous && <div className="rp-row">
          {delta == null ? <span className="rp-muted">{tr("No data for", "Nessun dato per")} {periodTitle(previous.key, it)}</span> :
            <span>{delta === 0 ? tr("Same time as", "Stesso tempo di") :
              (delta > 0 ? "+" : "−") + formatTime(Math.abs(delta), it) + tr(" compared with", " rispetto a")} {periodTitle(previous.key, it)}</span>}
          {dayKey(new Date()).startsWith(period) && <span className="rp-muted">{tr("Period in progress", "Periodo in corso")}</span>}
        </div>}
        <details>
          <summary>{tr("Peak", "Picco")} {binLabel(summary.bins.indexOf(peak))}, {formatTime(peak, it)}</summary>
          <div className="rp-pg-trend rp-pg-scroll">{summary.bins.map((minutes, index) =>
            <div key={index}><span>{binLabel(index)}</span>
              <span className="rp-pg-track" aria-hidden="true"><span style={{ width: (100 * minutes / peak) + "%" }} /></span>
              <span>{minutes ? formatTime(minutes, it) : tr("No data", "Nessun dato")}</span>
            </div>)}</div>
        </details>
        {breakdown.genres.length > 0 && <div>
          <h3 className="rp-title">{tr("Genres by playtime", "Generi per tempo di gioco")}</h3>
          {breakdown.genres.slice(0, 3).map(g => <div key={g.name} className="rp-row">
            <strong>{g.name}</strong><span className="rp-muted">{games[g.exampleId].name}</span>
            <span className="rp-end">{formatTime(g.minutes, it)}</span>
          </div>)}
          <p className="rp-muted">{tr("Each game counts toward all its genres.", "Ogni gioco conta per tutti i suoi generi.")}</p>
        </div>}
        {!!breakdown.missing && <span className="rp-muted">{tr("Unknown genre", "Genere sconosciuto")} {formatTime(breakdown.missing, it)}</span>}
        <div className="rp-list rp-pg-scroll">{summary.top.map(([id, minutes]) =>
          <GameRow key={id} game={games[id]} onGame={onGame}>{formatTime(minutes, it)}</GameRow>)}</div>
        {!!summary.finished.length && <div>
          <h3 className="rp-title">{tr("Finished in Diary", "Finiti nel diario")}</h3>
          {summary.finished.map(id => <button key={id} className="rp-button" onClick={() => onGame(id)}>{games[id].name}</button>)}
        </div>}
        <p className="rp-muted">{tr("Time between refreshes is grouped by last play date or refresh date.", "I minuti tra due aggiornamenti sono attribuiti alla data dell’ultima partita o dell’aggiornamento.")}</p>
      </section>
    </div>
  </div>;
}

type EditProps<T> = {
  change: (item: T, remove?: boolean) => void;
  undo: (() => void) | null;
};

function RowActions({ edit, remove, it, name }: { edit: () => void; remove: () => void; it: boolean; name: string }) {
  const tr = translate(it);
  return <>
    <button className="rp-button" aria-label={tr("Edit ", "Modifica ") + name} onClick={edit}><PencilSimple /></button>
    <button className="rp-button" aria-label={tr("Remove ", "Rimuovi ") + name} onClick={remove}><Trash /></button>
  </>;
}

function Undo({ it, undo }: { it: boolean; undo: (() => void) | null }) {
  return undo && <button className="rp-button" onClick={undo}><ArrowCounterClockwise />{it ? "Annulla modifica" : "Undo change"}</button>;
}

function GamePicker({ games, it, value, change, optional = false }: {
  games: HistoryProps["games"]; it: boolean; value?: number; change: (id: number) => void; optional?: boolean;
}) {
  const tr = translate(it);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(100);
  const choices = useMemo(() => {
    const locale = language(it);
    const collator = new Intl.Collator(locale);
    return Object.values(games).filter(game => !game.is_collection_only)
      .sort((a, b) => collator.compare(a.name, b.name))
      .map(game => ({ game, key: game.name.toLocaleLowerCase(locale) }));
  }, [games, it]);
  const filter = query.trim().toLocaleLowerCase(language(it));
  const matches = useMemo(() => filter ? choices.filter(row => row.key.includes(filter)) : choices, [choices, filter]);
  const options = matches.slice(0, limit).map(row => row.game);
  if (value && games[value] && !options.includes(games[value])) options.unshift(games[value]);
  return <>
    {choices.length > 100 && <label>{tr("Find game", "Cerca gioco")}
      <input className="rp-field" type="search" value={query} onChange={e => { setQuery(e.target.value); setLimit(100); }} />
    </label>}
    <label>{tr("Game", "Gioco")}
      <select className="rp-field" required={!optional} value={value || ""} onChange={e => change(Number(e.target.value))}>
        <option value="">{optional ? tr("All games", "Tutti i giochi") : tr("Choose a game", "Scegli un gioco")}</option>
        {!!value && !games[value] && <option value={value}>{tr("Game unavailable", "Gioco non disponibile")}</option>}
        {options.map(game => <option key={game.appid} value={game.appid}>{game.name}</option>)}
      </select>
    </label>
    {matches.length > limit && <button className="rp-button" type="button" onClick={() => setLimit(limit + 100)}>
      {tr("Show more games", "Mostra altri giochi")}
    </button>}
    {filter && !matches.length && <span className="rp-muted">{tr("No games found.", "Nessun gioco trovato.")}</span>}
  </>;
}

function metricLabels(it: boolean) {
  const tr = translate(it);
  return {
    start: tr("First plays", "Primi avvii"),
    finish: tr("Games finished in Diary", "Giochi finiti nel diario"),
    play: tr("Different games played", "Giochi diversi avviati"),
    minutes: tr("Minutes played", "Minuti di gioco"),
  };
}

function Challenges({ games, activity, it, goals, change, undo, showDay, onGame }: HistoryProps & EditProps<Challenge> & {
  goals: Challenge[]; showDay: (day: string) => void;
}) {
  const tr = translate(it);
  const [edit, setEdit] = useState<Challenge | null>(null);
  const today = dayKey(new Date());
  const metrics = metricLabels(it);
  const hints = {
    start: tr("Counts games with a recorded increase from zero minutes.", "Conta i giochi passati da zero minuti al primo avvio registrato."),
    finish: tr("Counts games marked as finished in Diary during the challenge.", "Conta i giochi segnati come finiti nel diario durante la sfida."),
    play: tr("Each game with recorded playtime counts once.", "Ogni gioco con tempo registrato conta una volta."),
    minutes: tr("Counts playtime recorded between library refreshes.", "Conta i minuti registrati tra gli aggiornamenti della libreria."),
  };
  const add = () => setEdit({
    id: "", name: "", target: 3, metric: "start", from: today, to: calendarMonth(today).days.at(-1)!,
  });
  const ordered = [...goals].sort((a, b) => Number(a.to < today) - Number(b.to < today) || a.to.localeCompare(b.to));
  return <>
    <div className="rp-row">
      <h3 className="rp-title">{tr("Your goals", "I tuoi obiettivi")}</h3>
      <div className="rp-end rp-row">
        {!edit && <><Undo undo={undo} it={it} /><button className="rp-action" onClick={add}>{tr("New challenge", "Nuova sfida")}</button></>}
      </div>
    </div>
    {edit && <form className="rp-panel rp-stack rp-pg-form" onSubmit={event => {
      event.preventDefault();
      change({ ...edit, name: edit.name.trim() });
      setEdit(null);
    }}>
      <label>{tr("Challenge name (optional)", "Nome della sfida (facoltativo)")}
        <input className="rp-field" maxLength={80} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} />
      </label>
      <div className="rp-pg-pair">
        <label>{tr("Goal", "Obiettivo")}
          <select className="rp-field" value={edit.metric} onChange={e => {
            const metric = e.target.value as Challenge["metric"];
            setEdit({ ...edit, metric, target: metric === "minutes" ? 120 : edit.gameId ? 1 : 3 });
          }}>
            {(Object.keys(metrics) as Challenge["metric"][]).map(key => <option key={key} value={key}>{metrics[key]}</option>)}
          </select>
        </label>
        <label>{edit.metric === "minutes" ? tr("Minutes", "Minuti") : tr("Number of games", "Numero di giochi")}
          <input className="rp-field" required type="number" min={1} max={edit.gameId && edit.metric !== "minutes" ? 1 : 1000000}
            value={edit.target || ""} onChange={e => setEdit({ ...edit, target: Number(e.target.value) })} />
        </label>
      </div>
      <p className="rp-muted">{hints[edit.metric]}</p>
      <GamePicker games={games} it={it} value={edit.gameId} optional change={id =>
        setEdit({ ...edit, gameId: id || undefined, target: id && edit.metric !== "minutes" ? 1 : edit.target })} />
      <div className="rp-pg-pair">
        <label>{tr("Start", "Inizio")}<input className="rp-field" required type="date" min="1000-01-01" value={edit.from} max="9999-12-31"
          onChange={e => setEdit({ ...edit, from: e.target.value })} /></label>
        <label>{tr("Deadline", "Scadenza")}<input className="rp-field" required type="date" min={edit.from} max="9999-12-31"
          value={edit.to} onChange={e => setEdit({ ...edit, to: e.target.value })} /></label>
      </div>
      <div className="rp-row">
        <button type="submit" className="rp-action">{tr("Save challenge", "Salva sfida")}</button>
        <button type="button" className="rp-button" onClick={() => setEdit(null)}>{tr("Cancel", "Annulla")}</button>
      </div>
    </form>}
    {!goals.length && !edit && <p className="rp-empty">{tr(
      "Set a deadline to start or finish games, or reach a playtime goal.",
      "Scegli entro quando iniziare o finire dei giochi, oppure fissa un obiettivo di tempo."
    )}</p>}
    {!!goals.length && <section className="rp-panel rp-list">
      {ordered.map(goal => {
        const name = goal.name || metrics[goal.metric];
        const amount = challengeProgress(goal, activity);
        const state = amount >= goal.target ? tr("Reached", "Raggiunto") : goal.to < today
          ? tr("Ended", "Scaduta") : goal.from > today ? tr("Upcoming", "In programma") : tr("Active", "In corso");
        return <div key={goal.id} className="rp-pg-goal">
          <div className="rp-row">
            <strong>{name}</strong>
            <span className="rp-end">{state}</span>
            {!edit && <RowActions it={it} name={name} edit={() => setEdit(goal)} remove={() => change(goal, true)} />}
          </div>
          <div className="rp-row">
            {goal.gameId && (games[goal.gameId] ?
              <button className="rp-button" onClick={() => onGame(goal.gameId!)}>{games[goal.gameId].name}</button> :
              <span className="rp-muted">{tr("Game unavailable", "Gioco non disponibile")}</span>)}
            {name !== metrics[goal.metric] && <span className="rp-muted">{metrics[goal.metric]}</span>}
            <button className="rp-button" onClick={() => showDay(goal.to)}>{shortDate(goal.from, it)} – {shortDate(goal.to, it)}</button>
            <strong className="rp-end">{amount.toLocaleString(language(it))} / {goal.target.toLocaleString(language(it))}</strong>
          </div>
          <progress aria-label={name} max={goal.target} value={Math.min(amount, goal.target)} />
        </div>;
      })}
    </section>}
  </>;
}

function Calendar({ selected, select, it, goals, plans, activity, games, change, undo, onGame, onPlay }:
  HistoryProps & EditProps<Appointment> & { selected: string; select: (day: string) => void; goals: Challenge[]; plans: Appointment[] }) {
  const tr = translate(it);
  const [edit, setEdit] = useState<Appointment | null>(null);
  const today = dayKey(new Date());
  const month = calendarMonth(selected);
  const days = new Set([...plans.map(plan => plan.day), ...goals.map(goal => goal.to)]);
  const playedDays = useMemo(() => new Set(activity.map(item => item.day)), [activity]);
  const dayActivity = useMemo(() => activity.filter(item => item.day === selected), [activity, selected]);
  const dayGames = useMemo(() => {
    const rows = new Map<number, { minutes: number; finished: boolean }>();
    for (const item of dayActivity) {
      const row = rows.get(item.id) ?? { minutes: 0, finished: false };
      row.minutes += item.minutes;
      row.finished ||= item.kind === "finish";
      rows.set(item.id, row);
    }
    return [...rows];
  }, [dayActivity]);
  const ordered = [...plans].sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
  const selectedPlans = ordered.filter(p => p.day === selected);
  const next = ordered.filter(p => p.day > selected).slice(0, 5);
  const deadlines = goals.filter(g => g.to === selected);
  const duplicate = edit && plans.some(plan => plan.id !== edit.id && plan.day === edit.day && plan.gameId === edit.gameId);
  const add = () => setEdit({ id: "", day: selected, gameId: 0, minutes: 60, time: "20:00", note: "", done: false });
  const chooseDay = (day: string) => {
    select(day);
    if (edit) setEdit({ ...edit, day });
  };
  const dayFormat = useMemo(() => new Intl.DateTimeFormat(language(it), { dateStyle: "medium" }), [it]);
  const weekdays = useMemo(() => {
    const format = new Intl.DateTimeFormat(language(it), { weekday: "short" });
    return Array.from({ length: 7 }, (_, i) => format.format(new Date(2024, 0, i + 1)));
  }, [it]);
  return <>
    <div className="rp-columns">
      <section className="rp-panel rp-stack">
        <div className="rp-row">
          <h3 className="rp-title">{month.start.toLocaleDateString(language(it), { month: "long", year: "numeric" })}</h3>
          <button className="rp-button rp-end" onClick={() => chooseDay(today)}>{tr("Today", "Oggi")}</button>
          <button className="rp-button" aria-label={tr("Previous month", "Mese precedente")}
            disabled={selected.startsWith("1000-01")} onClick={() => chooseDay(calendarMonth(selected, -1).days[0])}><CaretLeft /></button>
          <button className="rp-button" aria-label={tr("Next month", "Mese successivo")}
            disabled={selected.startsWith("9999-12")} onClick={() => chooseDay(calendarMonth(selected, 1).days[0])}><CaretRight /></button>
        </div>
        <div className="rp-pg-days">
          {weekdays.map(name => <span className="rp-muted" key={name}>{name}</span>)}
          {month.days.map((day, i) => <button key={day} aria-pressed={day === selected} aria-current={day === today ? "date" : undefined}
            style={i === 0 ? { gridColumnStart: month.leading + 1 } : undefined}
            aria-label={[dayFormat.format(localDate(day)), days.has(day) && tr("Planned", "In agenda"), playedDays.has(day) && tr("Activity", "Attività")].filter(Boolean).join(", ")}
            onClick={() => chooseDay(day)}>
            {i + 1}
            <span aria-hidden="true">{days.has(day) && <i />}{playedDays.has(day) && <i className="rp-pg-observed" />}</span>
          </button>)}
        </div>
        <div className="rp-row rp-muted"><i />{tr("Planned", "In agenda")}<i className="rp-pg-observed" />{tr("Activity", "Attività")}</div>
      </section>
      <section className="rp-panel rp-stack">
        {edit ? <form className="rp-stack rp-pg-form" onSubmit={event => {
          event.preventDefault();
          if (!duplicate && games[edit.gameId]) {
            change(edit);
            select(edit.day);
            setEdit(null);
          }
        }}>
          <GamePicker games={games} it={it} value={edit.gameId} change={gameId => setEdit({ ...edit, gameId })} />
          <label>{tr("Date", "Data")}<input className="rp-field" required type="date" min="1000-01-01" max="9999-12-31" value={edit.day}
            onChange={e => setEdit({ ...edit, day: e.target.value })} /></label>
          <div className="rp-pg-pair">
            <label>{tr("Time", "Ora")}<input className="rp-field" required type="time" value={edit.time}
              onChange={e => setEdit({ ...edit, time: e.target.value })} /></label>
            <label>{tr("Minutes", "Minuti")}<input className="rp-field" type="number" min={1} max={1440} required
              value={edit.minutes || ""} onChange={e => setEdit({ ...edit, minutes: Number(e.target.value) })} /></label>
          </div>
          <label>{tr("Note (optional)", "Nota (facoltativa)")}<input className="rp-field" maxLength={160} value={edit.note}
            onChange={e => setEdit({ ...edit, note: e.target.value })} /></label>
          {duplicate && <p role="alert">{tr("Already planned for this day. Edit that session to change its duration.", "Gioco già in agenda per questa data. Modifica la sessione per cambiare la durata.")}</p>}
          <div className="rp-row">
            <button type="submit" className="rp-action" disabled={!!duplicate || (!!edit.gameId && !games[edit.gameId])}>{tr("Save session", "Salva sessione")}</button>
            <button className="rp-button" type="button" onClick={() => setEdit(null)}>{tr("Cancel", "Annulla")}</button>
          </div>
        </form> : <>
          <div className="rp-row">
            <h3 className="rp-title">{shortDate(selected, it)}</h3>
            <button className="rp-action rp-end" onClick={add}>{tr("Plan session", "Pianifica sessione")}</button>
          </div>
          <Undo undo={undo} it={it} />
          {!selectedPlans.length && !deadlines.length && !dayGames.length &&
            <p className="rp-muted">{tr("Nothing scheduled for this day.", "Nessun impegno per questa data.")}</p>}
          {selectedPlans.map(plan => {
            const game = games[plan.gameId];
            const name = game?.name ?? tr("Game unavailable", "Gioco non disponibile");
            const minutes = appointmentMinutes(plan, dayActivity);
            const reached = minutes >= plan.minutes;
            return <div key={plan.id} className="rp-pg-goal">
              <div className="rp-row">
                <strong>{plan.time}</strong>
                {game ? <button className="rp-button" onClick={() => onGame(game.appid)}>{name}</button> : name}
                <span className="rp-end">{formatTime(plan.minutes, it)}</span>
              </div>
              {plan.note && <p>{plan.note}</p>}
              <div className="rp-row">
                <label className="rp-row">
                  <input type="checkbox" checked={plan.done || reached} disabled={reached}
                    onChange={() => change({ ...plan, done: !plan.done })} />
                  {reached ? tr("Goal reached", "Obiettivo raggiunto") : tr("Done", "Fatto")}
                </label>
                <span className="rp-end" />
                {game && <button className="rp-button" aria-label={tr("Play ", "Gioca a ") + name} onClick={() => onPlay(game.appid)}><Play /></button>}
                <RowActions name={name} it={it} edit={() => setEdit(plan)} remove={() => change(plan, true)} />
              </div>
            </div>;
          })}
          {deadlines.map(goal => <div key={goal.id} className="rp-row">
            <span className="rp-muted">{tr("Due", "Scadenza")}</span><strong>{goal.name || metricLabels(it)[goal.metric]}</strong>
            <span className="rp-end">{challengeProgress(goal, activity)} / {goal.target}</span>
          </div>)}
          {!!dayGames.length && <>
            <h3 className="rp-title">{tr("Recorded activity", "Attività registrata")}</h3>
            <div className="rp-list">{dayGames.map(([id, row]) =>
              <GameRow key={id} game={games[id]} onGame={onGame}>
                {[row.minutes > 0 && formatTime(row.minutes, it), row.finished && tr("Finished", "Finito")].filter(Boolean).join(", ")}
              </GameRow>)}</div>
          </>}
        </>}
      </section>
    </div>
    {!edit && !!next.length && <section className="rp-panel rp-stack">
      <h3 className="rp-title">{tr("Next sessions", "Prossime sessioni")}</h3>
      <div className="rp-list">{next.map(plan => <button key={plan.id} className="rp-row rp-pg-next"
        onClick={() => select(plan.day)}>
        <strong>{shortDate(plan.day, it)}</strong>{plan.time}
        <span>{games[plan.gameId]?.name ?? tr("Game unavailable", "Gioco non disponibile")}</span>
        <span className="rp-end">{formatTime(plan.minutes, it)}</span>
      </button>)}</div>
    </section>}
  </>;
}

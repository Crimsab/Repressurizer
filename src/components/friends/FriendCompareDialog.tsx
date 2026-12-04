import { useState, useMemo } from "react";
import { useGameStore } from "../../stores/gameStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useFriendsStore } from "../../stores/friendsStore";
import { useHltbStore } from "../../stores/hltbStore";
import { fetchLibrary, resolveVanityUrl, fetchPlayerSummary, fetchFriendList } from "../../lib/tauri";
import type { OwnedGame } from "../../lib/types";
import {
  intersectGroupLibraries,
  matchesSharedGameFilters,
  type FriendLibrarySnapshot,
} from "../../lib/friendMatcher";
import { X, UsersThree, MagnifyingGlass, ArrowsClockwise, CaretDown, CaretRight, Check } from "@phosphor-icons/react";
import { SteamImage } from "../games/SteamImage";
import { useT } from "../../lib/i18n";
import { DialogOverlay } from "../ui/DialogOverlay";

interface FriendCompareDialogProps {
  onClose: () => void;
}

type Section = "both" | "only-me" | "only-them";

export function FriendCompareDialog({ onClose }: FriendCompareDialogProps) {
  const t = useT();
  const myGames = useGameStore((s) => s.games);
  const details = useGameStore((s) => s.details);
  const installedAppIds = useGameStore((s) => s.installedAppIds);
  const hltbData = useHltbStore((s) => s.data);
  const { apiKey, steamId64, hltbTimeMode } = useSettingsStore();
  const { friends, saveFriend, saveFriends, removeFriend } = useFriendsStore();

  const [input, setInput] = useState("");
  const [selectedFriends, setSelectedFriends] = useState<FriendLibrarySnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [section, setSection] = useState<Section>("both");
  const [search, setSearch] = useState("");
  const [friendSearch, setFriendSearch] = useState("");
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [importingFriends, setImportingFriends] = useState(false);

  const [coopOnly, setCoopOnly] = useState(false);
  const [multiplayerOnly, setMultiplayerOnly] = useState(false);
  const [installedOnly, setInstalledOnly] = useState(false);
  const [shortHltbOnly, setShortHltbOnly] = useState(false);

  const installedSet = useMemo(
    () => (installedAppIds.length > 0 ? new Set(installedAppIds) : null),
    [installedAppIds],
  );

  const resolveAndFetch = async (rawInput: string): Promise<{ id: string; games: OwnedGame[] }> => {
    let friendId = rawInput.trim();
    if (!/^\d{17}$/.test(friendId)) {
      const profileMatch = friendId.match(/\/profiles\/(\d{17})/);
      if (profileMatch) {
        friendId = profileMatch[1];
      } else {
        const vanityMatch = friendId.match(/\/id\/([^/]+)/);
        const vanityName = (vanityMatch ? vanityMatch[1] : friendId).replace(/\/$/, "");
        friendId = await resolveVanityUrl(apiKey, vanityName);
      }
    }
    const games = await fetchLibrary(apiKey, friendId);
    return { id: friendId, games };
  };

  const upsertSelectedFriend = (snapshot: FriendLibrarySnapshot) => {
    setSelectedFriends((prev) => {
      const next = prev.filter((item) => item.steamId64 !== snapshot.steamId64);
      const merged = [...next, snapshot];
      if (merged.length > 1) setSection("both");
      return merged;
    });
  };

  const handleCompare = async () => {
    if (!input.trim()) return;
    if (!apiKey) {
      setError(t("friends.apiKeyRequired"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { id, games } = await resolveAndFetch(input);
      let displayName = `Friend #${id.slice(-6)}`;
      let avatar: string | undefined;
      try {
        const summary = await fetchPlayerSummary(apiKey, id);
        displayName = summary.personaname;
        avatar = summary.avatar;
      } catch {}
      saveFriend({
        steamId64: id,
        displayName,
        avatar,
        lastCompared: Date.now(),
        gameCount: games.length,
      });
      upsertSelectedFriend({ steamId64: id, displayName, games });
      setInput("");
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleToggleFriend = async (targetSteamId64: string) => {
    const alreadySelected = selectedFriends.some((item) => item.steamId64 === targetSteamId64);
    if (alreadySelected) {
      setSelectedFriends((prev) => prev.filter((item) => item.steamId64 !== targetSteamId64));
      return;
    }
    if (!apiKey) {
      setError(t("friends.apiKeyRequired"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      const games = await fetchLibrary(apiKey, targetSteamId64);
      const existing = friends.find((f) => f.steamId64 === targetSteamId64);
      let displayName = existing?.displayName ?? `Friend #${targetSteamId64.slice(-6)}`;
      let avatar = existing?.avatar;
      if (!existing || existing.displayName.startsWith("Friend #")) {
        try {
          const summary = await fetchPlayerSummary(apiKey, targetSteamId64);
          displayName = summary.personaname;
          avatar = summary.avatar;
        } catch {}
      }
      saveFriend({
        steamId64: targetSteamId64,
        displayName,
        avatar,
        lastCompared: Date.now(),
        gameCount: games.length,
      });
      upsertSelectedFriend({ steamId64: targetSteamId64, displayName, games });
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleForceRefresh = async () => {
    if (selectedFriends.length === 0 || !apiKey) return;
    setLoading(true);
    setError("");
    try {
      const refreshed = await Promise.all(
        selectedFriends.map(async (friend) => ({
          ...friend,
          games: await fetchLibrary(apiKey, friend.steamId64),
        })),
      );
      setSelectedFriends(refreshed);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleImportFriends = async () => {
    if (!apiKey || !steamId64) {
      setError(t("friends.apiKeyRequired"));
      return;
    }
    setImportingFriends(true);
    setError("");
    try {
      const imported = await fetchFriendList(apiKey, steamId64);
      saveFriends(imported.map((friend) => ({
        steamId64: friend.steamid,
        displayName: friend.personaname || `Friend #${friend.steamid.slice(-6)}`,
        avatar: friend.avatar,
        lastCompared: 0,
        gameCount: -1,
      })));
      setFriendsOpen(imported.length > 0);
      if (imported.length === 0) {
        setError(t("friends.importEmpty"));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setImportingFriends(false);
    }
  };

  const sharedGroupGames = useMemo(
    () => intersectGroupLibraries(myGames, selectedFriends),
    [myGames, selectedFriends],
  );

  const singleFriend = selectedFriends.length === 1 ? selectedFriends[0] : null;

  const { onlyMe, onlyThem } = useMemo(() => {
    if (!singleFriend) return { onlyMe: [] as OwnedGame[], onlyThem: [] as OwnedGame[] };
    const friendIds = new Set(singleFriend.games.map((g) => g.appid));
    const myIds = new Set(Object.keys(myGames).map(Number));
    const mineOnly = Object.values(myGames)
      .filter((g) => !friendIds.has(g.appid))
      .sort((a, b) => b.playtime_forever - a.playtime_forever);
    const theirsOnly = singleFriend.games
      .filter((g) => !myIds.has(g.appid))
      .sort((a, b) => b.playtime_forever - a.playtime_forever);
    return { onlyMe: mineOnly, onlyThem: theirsOnly };
  }, [myGames, singleFriend]);

  const filterGame = (name: string) => {
    if (!search.trim()) return true;
    return name.toLowerCase().includes(search.trim().toLowerCase());
  };

  const filteredSharedGames = useMemo(() => {
    const filterState = { coopOnly, multiplayerOnly, installedOnly, shortHltbOnly };
    const context = { details, installedAppIds: installedSet, hltbData, hltbTimeMode };
    return sharedGroupGames.filter(
      (entry) =>
        filterGame(String(entry.mine.name ?? "")) &&
        matchesSharedGameFilters(entry.mine.appid, filterState, context),
    );
  }, [coopOnly, details, hltbData, hltbTimeMode, installedOnly, installedSet, multiplayerOnly, search, sharedGroupGames, shortHltbOnly]);

  const sectionLabel: Record<Section, string> = {
    both: selectedFriends.length > 1
      ? t("friends.groupOwn", { count: filteredSharedGames.length })
      : t("friends.bothOwn", { count: filteredSharedGames.length }),
    "only-me": t("friends.onlyMe", { count: onlyMe.length }),
    "only-them": t("friends.onlyThem", { count: onlyThem.length }),
  };

  const filteredFriends = useMemo(() => {
    const query = friendSearch.trim().toLowerCase();
    if (!query) return friends;
    return friends.filter((friend) =>
      friend.displayName.toLowerCase().includes(query) ||
      friend.steamId64.includes(query)
    );
  }, [friends, friendSearch]);

  const selectedIds = useMemo(
    () => new Set(selectedFriends.map((item) => item.steamId64)),
    [selectedFriends],
  );

  const visibleSections: Section[] = selectedFriends.length > 1
    ? ["both"]
    : ["both", "only-me", "only-them"];

  return (
    <DialogOverlay
      label={t("friends.title")}
      onClose={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm pt-16 pb-8 px-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex h-full w-full max-w-2xl flex-col rounded-2xl border border-repressurizer-border bg-repressurizer-surface shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-repressurizer-border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <UsersThree size={18} className="text-repressurizer-accent" weight="fill" />
            <h2 className="text-base font-semibold text-white">{t("friends.title")}</h2>
          </div>
          <button
            onClick={onClose}
            aria-label={t("common.close")}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-repressurizer-text-muted transition-colors hover:bg-repressurizer-surface-hover hover:text-white"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        {/* Input */}
        <div className="border-b border-repressurizer-border-subtle px-4 py-3 space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void handleCompare()}
              placeholder={t("friends.inputPlaceholder")}
              className="flex-1 rounded-lg border border-repressurizer-border bg-repressurizer-bg px-3 py-1.5 text-sm text-repressurizer-text placeholder:text-repressurizer-text-faint focus:border-repressurizer-accent focus:outline-none"
            />
            <button
              onClick={() => { void handleCompare(); }}
              disabled={loading || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-repressurizer-accent px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-repressurizer-accent-hover disabled:opacity-40"
            >
              <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
              {t("friends.compare")}
            </button>
            <button
              onClick={() => { void handleImportFriends(); }}
              disabled={importingFriends || !apiKey || !steamId64}
              className="inline-flex items-center gap-1.5 rounded-lg border border-repressurizer-border bg-repressurizer-bg px-3 py-1.5 text-sm font-medium text-repressurizer-text-muted transition-colors hover:text-white disabled:opacity-40"
            >
              <UsersThree size={14} className={importingFriends ? "animate-pulse" : ""} />
              {importingFriends ? t("friends.importing") : t("friends.import")}
            </button>
          </div>
          {error && <p className="text-xs text-repressurizer-danger">{error}</p>}

          {/* Active group chips */}
          {selectedFriends.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedFriends.map((friend) => (
                <span
                  key={friend.steamId64}
                  className="inline-flex items-center gap-1.5 rounded-full border border-repressurizer-accent/40 bg-repressurizer-accent/10 px-2.5 py-0.5 text-[11px] font-medium text-repressurizer-accent"
                >
                  {friend.displayName}
                  <button
                    type="button"
                    aria-label={`${t("friends.remove")} ${friend.displayName}`}
                    onClick={() => setSelectedFriends((prev) => prev.filter((item) => item.steamId64 !== friend.steamId64))}
                    className="rounded-full p-0.5 hover:bg-repressurizer-accent/20"
                  >
                    <X size={10} weight="bold" />
                  </button>
                </span>
              ))}
              {selectedFriends.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSelectedFriends([])}
                  className="text-[11px] text-repressurizer-text-faint hover:text-repressurizer-text"
                >
                  {t("friends.clearGroup")}
                </button>
              )}
            </div>
          )}

          {/* Saved friends */}
          {friends.length > 0 && (
            <div className="rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg">
              <button
                onClick={() => setFriendsOpen((v) => !v)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-repressurizer-text-muted transition-colors hover:text-repressurizer-text"
              >
                {friendsOpen ? <CaretDown size={12} /> : <CaretRight size={12} />}
                <span className="font-medium text-repressurizer-text">{t("friends.saved")}</span>
                <span className="font-mono text-repressurizer-text-faint tabular-nums">{friends.length}</span>
                <span className="ml-auto text-[10px] text-repressurizer-text-faint">{t("friends.saved.multiDesc")}</span>
              </button>
              {friendsOpen && (
                <div className="border-t border-repressurizer-border-subtle p-2">
                  <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-repressurizer-border bg-repressurizer-surface px-2 py-1">
                    <MagnifyingGlass size={12} className="text-repressurizer-text-faint" />
                    <input
                      value={friendSearch}
                      onChange={(e) => setFriendSearch(e.target.value)}
                      placeholder={t("friends.search")}
                      className="min-w-0 flex-1 bg-transparent text-[11px] text-repressurizer-text placeholder:text-repressurizer-text-faint focus:outline-none"
                    />
                  </div>
                  <div className="grid max-h-32 grid-cols-2 gap-1.5 overflow-auto md:grid-cols-3">
                    {filteredFriends.map((f) => {
                      const isSelected = selectedIds.has(f.steamId64);
                      return (
                        <div
                          key={f.steamId64}
                          className={`group inline-flex min-w-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                            isSelected
                              ? "border-repressurizer-accent/40 bg-repressurizer-accent/10 text-repressurizer-accent"
                              : "border-repressurizer-border-subtle bg-repressurizer-surface text-repressurizer-text-muted hover:text-repressurizer-text hover:border-repressurizer-border"
                          }`}
                        >
                          {f.avatar && (
                            <img src={f.avatar} alt="" className="h-4 w-4 rounded-full shrink-0" />
                          )}
                          <button
                            onClick={() => { void handleToggleFriend(f.steamId64); }}
                            disabled={loading}
                            className="min-w-0 flex-1 truncate text-left disabled:opacity-40"
                            title={`${f.displayName}${f.gameCount >= 0 ? ` (${f.gameCount} games)` : ""}`}
                          >
                            {f.displayName}
                          </button>
                          {isSelected && <Check size={11} weight="bold" className="shrink-0" />}
                          {!isSelected && f.gameCount >= 0 && (
                            <span className="text-[10px] text-repressurizer-text-faint font-mono tabular-nums">{f.gameCount}</span>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              removeFriend(f.steamId64);
                              setSelectedFriends((prev) => prev.filter((item) => item.steamId64 !== f.steamId64));
                            }}
                            className="opacity-0 group-hover:opacity-100 text-repressurizer-text-faint hover:text-repressurizer-danger transition-all"
                            title={t("friends.remove")}
                          >
                            <X size={10} weight="bold" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {filteredFriends.length === 0 && (
                    <p className="py-4 text-center text-xs text-repressurizer-text-faint">{t("common.noResults")}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tabs + Quick Matcher Filters + Search + Force Refresh */}
        {selectedFriends.length > 0 && (
          <div className="space-y-2 border-b border-repressurizer-border-subtle px-4 py-2">
            <div className="flex flex-wrap items-center gap-2">
              {visibleSections.map((s) => (
                <button
                  key={s}
                  onClick={() => setSection(s)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    section === s
                      ? "border-repressurizer-accent bg-repressurizer-accent/10 text-repressurizer-accent"
                      : "border-repressurizer-border-subtle bg-repressurizer-bg text-repressurizer-text-muted hover:text-repressurizer-text"
                  }`}
                >
                  {sectionLabel[s]}
                </button>
              ))}
              <button
                onClick={() => { void handleForceRefresh(); }}
                disabled={loading}
                className="rounded-lg border border-repressurizer-border-subtle px-2 py-1 text-[11px] text-repressurizer-text-muted hover:text-white transition-colors disabled:opacity-40"
                title={t("friends.forceRefresh")}
              >
                <ArrowsClockwise size={12} className={loading ? "animate-spin" : ""} />
              </button>
              <div className="ml-auto flex items-center gap-1 rounded-lg border border-repressurizer-border bg-repressurizer-bg px-2 py-1">
                <MagnifyingGlass size={12} className="text-repressurizer-text-faint" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("friends.filter")}
                  className="w-28 bg-transparent text-[11px] text-repressurizer-text placeholder:text-repressurizer-text-faint focus:outline-none"
                />
              </div>
            </div>
            {section === "both" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <FilterChip active={coopOnly} onClick={() => setCoopOnly((v) => !v)} label={t("friends.filter.coop")} />
                <FilterChip active={multiplayerOnly} onClick={() => setMultiplayerOnly((v) => !v)} label={t("friends.filter.multiplayer")} />
                <FilterChip active={installedOnly} onClick={() => setInstalledOnly((v) => !v)} label={t("friends.filter.installed")} />
                <FilterChip active={shortHltbOnly} onClick={() => setShortHltbOnly((v) => !v)} label={t("friends.filter.short")} />
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-auto">
          {selectedFriends.length === 0 && !loading && (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-repressurizer-text-faint">
              <UsersThree size={40} weight="duotone" className="opacity-30" />
              <p className="text-sm">{t("friends.empty")}</p>
              {friends.length > 0 && (
                <p className="text-xs">{t("friends.empty.saved")}</p>
              )}
            </div>
          )}

          {selectedFriends.length > 0 && section === "both" && (
            <div className="divide-y divide-repressurizer-border-subtle">
              {filteredSharedGames.length === 0 ? (
                <p className="py-12 text-center text-xs text-repressurizer-text-faint">{t("common.noResults")}</p>
              ) : (
                filteredSharedGames.map(({ mine, friends: matchedFriends }) => (
                  <div key={mine.appid} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="h-8 w-14 shrink-0 overflow-hidden rounded-md bg-repressurizer-bg">
                      <SteamImage appId={mine.appid} alt="" kind="header" className="h-full w-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{String(mine.name ?? "")}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] font-mono tabular-nums">
                      <span className="text-repressurizer-accent">{(mine.playtime_forever / 60).toFixed(1)}h</span>
                      {matchedFriends.length === 1 ? (
                        <>
                          <span className="text-repressurizer-text-faint">{t("friends.vs")}</span>
                          <span className="text-repressurizer-text-muted">
                            {(matchedFriends[0].playtime_forever / 60).toFixed(1)}h
                          </span>
                        </>
                      ) : (
                        matchedFriends.map((friend) => (
                          <span
                            key={friend.steamId64}
                            title={friend.displayName}
                            className="rounded border border-repressurizer-border-subtle bg-repressurizer-bg px-1.5 py-0.5 text-[10px] text-repressurizer-text-muted"
                          >
                            {friend.displayName.slice(0, 10)}: {(friend.playtime_forever / 60).toFixed(0)}h
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {singleFriend && section === "only-me" && (
            <div className="divide-y divide-repressurizer-border-subtle">
              {onlyMe.filter((g) => filterGame(String(g.name ?? ""))).map((g) => (
                <GameRow key={g.appid} game={g} />
              ))}
            </div>
          )}

          {singleFriend && section === "only-them" && (
            <div className="divide-y divide-repressurizer-border-subtle">
              {onlyThem.filter((g) => filterGame(String(g.name ?? ""))).map((g) => (
                <GameRow key={g.appid} game={g} />
              ))}
            </div>
          )}
        </div>
      </div>
    </DialogOverlay>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`btn-press rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
        active
          ? "border-repressurizer-accent bg-repressurizer-accent/15 text-repressurizer-accent"
          : "border-repressurizer-border-subtle bg-repressurizer-bg text-repressurizer-text-muted hover:border-repressurizer-border hover:text-repressurizer-text"
      }`}
    >
      {label}
    </button>
  );
}

function GameRow({ game }: { game: OwnedGame }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <div className="h-8 w-14 shrink-0 overflow-hidden rounded-md bg-repressurizer-bg">
        <SteamImage appId={game.appid} alt="" kind="header" className="h-full w-full object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-white">{String(game.name ?? "")}</p>
      </div>
      <span className="text-[11px] font-mono tabular-nums text-repressurizer-text-muted">
        {(game.playtime_forever / 60).toFixed(1)}h
      </span>
    </div>
  );
}

import { normalizeSearchText } from "../../lib/search";

const phrases = [
  ["Giochi mai giocati", "Unplayed games"],
  ["Giochi installati da finire in meno di 10 ore", "Installed games I can finish in under 10 hours"],
  ["Giochi verificati su Steam Deck", "Games verified on Steam Deck"],
  ["Giochi brevi nel backlog", "Short games in my backlog"],
  ["Giochi con più di 100 ore giocate", "Games with over 100 hours played"],
  ["Giochi con Metacritic almeno 90", "Games with Metacritic at least 90"],
  ["Giochi con metadati mancanti", "Games with missing metadata"],
  ["Giochi non installati", "Games not installed"],
];
const operators = [
  "genre:RPG",
  "genre:Action",
  "hours:0",
  "hours:>10",
  "status:playing",
  "status:completed",
  "installed:true",
  "installed:false",
  "hltb:<10",
  "deck:verified",
  "year:2020..2026",
  "meta:>=85",
  "duplicate:true",
];
export function suggestSearch(value: string, it: boolean) {
  const raw = value.trim();
  if (raw.length < 2 || raw.length > 100 || raw.startsWith("/")) return [];
  const token = raw.split(/\s/).at(-1)!.toLowerCase();
  const found =
    token.length < 2
      ? []
      : operators
          .filter((s) => s.toLowerCase().startsWith(token) && s.toLowerCase() !== token)
          .map((s) => raw.slice(0, -token.length) + s);
  const q = normalizeSearchText(raw);
  if (q.length > 1 && !raw.includes(":")) {
    for (const pair of phrases) {
      const sample = pair[it ? 0 : 1];
      if (normalizeSearchText(sample).startsWith(q) && sample !== raw) found.push(sample);
    }
  }
  return found.slice(0, 4);
}

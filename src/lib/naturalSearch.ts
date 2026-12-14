/** A small, offline grammar. The generated query goes through the normal search parser. */
export interface NaturalSearch {
  query: string;
  labels: string[];
  /** Words outside the grammar still participate in the ordinary text search. */
  text: string;
  needsData: boolean;
}

type Rule = readonly [pattern: RegExp, operator: string, en: string, it: string];

// Bare genre/platform keywords are common in titles and tags. Only narrow them to
// a specific field when a request ("show games …") or another filter sets context.
const short: Rule = [/^(?:short|brevi|corti)$/, "hltb:<10", "HLTB < 10 h", "HLTB < 10 h"];
const keywords: Rule[] = [
  [/^(?:rpgs?|gdr)$/, "genre:rpg", "RPG", "GDR"],
  [/^(?:strategy|strategia|strategici)$/, "genre:strategy", "Strategy", "Strategia"],
  [/^(?:action|azione|d'azione)$/, "genre:action", "Action", "Azione"],
  [/^(?:adventure|avventura|d'avventura)$/, "genre:adventure", "Adventure", "Avventura"],
  [/^indie$/, "genre:indie", "Indie", "Indie"],
  [/^(?:simulation|simulazione)$/, "genre:simulation", "Simulation", "Simulazione"],
  [/^(?:racing|di corse)$/, "genre:racing", "Racing", "Corse"],
  [/^(?:linux|native linux)$/, "platform:linux", "Linux", "Linux"],
  [/^windows$/, "platform:windows", "Windows", "Windows"],
  [/^(?:mac|macos)$/, "platform:mac", "macOS", "macOS"],
  [/^(?:steam )?deck$/, "deck:compatible", "Deck verified or playable", "Deck verificati o giocabili"],
  [/^(?:single[ -]?player|giocatore singolo)$/, "category:single-player", "Single-player", "Giocatore singolo"],
  [/^(?:multi[ -]?player|multigiocatore)$/, "category:multi-player", "Multiplayer", "Multigiocatore"],
  [/^(?:co[ -]?op|cooperativi|cooperativa)$/, "category:co-op", "Co-op", "Cooperativa"],
  [/^(?:playing|i'm playing|in corso)$/, "status:playing", "Playing", "In corso"],
  [/^(?:beaten|finished|finiti|terminati)$/, "status:beaten", "Beaten", "Finiti"],
  [/^(?:completed|completati)$/, "status:completed", "Completed", "Completati"],
  [/^(?:abandoned|abbandonati)$/, "status:abandoned", "Abandoned", "Abbandonati"],
  short,
  [/^(?:duplicates|duplicati|doppioni)$/, "duplicate:true", "Possible duplicates", "Possibili duplicati"],
  [/^(?:delisted|rimossi dallo store)$/, "delisted:true", "Possibly delisted", "Forse rimossi dal negozio"],
];

const phrases: Rule[] = [
  [/^giochi di ruolo$/, "genre:rpg", "RPG", "GDR"],
  [/^(?:(?:i have |i've )?never played|haven't played|unplayed|(?:non ho )?mai giocat[io]|mai avviat[io]|non giocat[io]|da iniziare)$/, "hours:0", "Never played", "Mai giocati"],
  [/^(?:already played|gia giocat[io])$/, "hours:>0", "Already played", "Già giocati"],
  [/^(?:not installed|uninstalled|non installat[io])$/, "installed:false", "Not installed", "Non installati"],
  [/^(?:installed|installat[io])$/, "installed:true", "Installed", "Installati"],
  [/^(?:missing (?:details|metadata)|without metadata|senza (?:dettagli|metadati)|metadati mancanti)$/, "missing:true", "Missing metadata", "Senza metadati"],
  [/^(?:family shared|family sharing|steam family|condivisi in famiglia|in famiglia)$/, "family:true", "Family shared", "Condivisi in famiglia"],
  [/^(?:local co[ -]?op|co[ -]?op locale|cooperativa locale)$/, 'category:"local co-op"', "Local co-op", "Cooperativa locale"],
  [/^(?:controller support|with (?:a )?controller(?: support)?|con (?:il )?controller|supporto (?:per )?(?:il )?controller)$/, "category:controller", "Controller support", "Supporto controller"],
  [/^(?:online co[ -]?op|co[ -]?op online|cooperativa online)$/, 'category:"online co-op"', "Online co-op", "Cooperativa online"],
  [/^(?:(?:steam )?deck verified|verified (?:on |for )?(?:steam )?deck|verificati (?:su |per )?(?:steam )?deck)$/, "deck:verified", "Deck verified", "Verificati su Deck"],
  [/^(?:steam )?deck playable$/, "deck:playable", "Deck playable", "Giocabili su Deck"],
  [/^(?:compatible with|playable on|compatibili con|giocabili su) (?:steam )?deck$/, "deck:compatible", "Deck verified or playable", "Deck verificati o giocabili"],
  [/^(?:(?:in|from) (?:my |the )?backlog|nel (?:mio )?backlog|diary backlog)$/, "diary:backlog", "Diary backlog", "Backlog del diario"],
  [/^(?:archived|archiviati|in archivio)$/, "diary:archived", "Archived in diary", "Archiviati nel diario"],
  [/^(?:diary finished|finiti nel diario)$/, "diary:finished", "Finished in diary", "Finiti nel diario"],
  [/^(?:diary playing|in corso nel diario)$/, "diary:playing", "Playing in diary", "In corso nel diario"],
  [/^(?:without (?:a )?status|senza stato)$/, "status:none", "No status", "Senza stato"],
];

const comparisons: [RegExp, string][] = [
  [/^(?:no more than|at most|up to|within|al massimo|massimo|fino a|entro|<=)$/, "<="],
  [/^(?:at least|almeno|minimo|>=)$/, ">="],
  [/^(?:less than|under|below|shorter than|meno di|sotto(?: le| il| i)?|inferiore a|<)$/, "<"],
  [/^(?:more than|over|above|longer than|piu di|oltre(?: le| i)?|sopra(?: le| il| i)?|superiore a|>)$/, ">"],
];

const comparison = comparisons.map(([pattern]) => pattern.source.slice(1, -1)).join("|");
const amount = `(?:(${comparison}) ?)?(\\d+(?:[.,]\\d+)?)(\\+)?`;
const duration = new RegExp(
  `^(?:(played|playtime|giocat[io]|tempo di gioco|hltb|duration|durata|da finire|da completare|finibili|completabili|che durano|finish|beat|to beat|to finish) (?:in |per |for )?)?${amount} ?(?:h|hrs?|hours?|or[ae])(?: (played|of playtime|giocate|di gioco|to finish|to beat|per finirl[oi]))?$`
);
const score = new RegExp(`^(metacritic|meta|my rating|rating|voto|mio voto|achievements?|obiettivi) (?:di )?${amount}(%|/10|/100)?$`);
const year = /^(?:(?:released|usciti|pubblicati) )?(before|after|since|from|in|prima del|dopo il|dopo|dal|nel) ((?:19|20)\d{2})$/;
const range = /^(?:(?:released|usciti|pubblicati|played|giocati|hltb) )?(?:between|from|tra|fra|dal|da) (\d+) (?:and|to|e|a|al) (\d+)(?: ?(h|hours?|ore)( played| giocate)?)?$/;

function numericRule(value: string): Rule | undefined {
  if (!/\d/.test(value)) return;
  const years = year.exec(value);
  if (years) {
    const sign = /^(before|prima del)$/.test(years[1]) ? "<" : /^(after|dopo( il)?)$/.test(years[1]) ? ">"
      : /^(since|from|dal)$/.test(years[1]) ? ">=" : "";
    return numericLabel(year, "year", sign + years[2], `${sign === ">=" ? "≥" : sign || "="} ${years[2]}`);
  }

  const between = range.exec(value);
  if (between) {
    const [, low, high, unit, played] = between;
    if (!Number.isFinite(+high) || +low > +high || (!unit && (+low < 1900 || +high > 2099))) return;
    const field = !unit ? "year" : played || /^(played|giocati) /.test(value) ? "hours" : "hltb";
    return numericLabel(range, field, `${low}..${high}`, `${low}–${high}`);
  }

  const time = duration.exec(value);
  const match = time ?? score.exec(value);
  if (!match) return;
  const [, prefix = "", comparisonText, number, plus, suffix = ""] = match;
  const n = Number(number.replace(",", "."));
  if (!Number.isFinite(n) || (plus && comparisonText) || /e/i.test(String(n))) return;
  const sign = plus ? ">=" : comparisons.find(([pattern]) => pattern.test(comparisonText))?.[1]
    ?? (/^(?:finish|beat|to finish|to beat|da finire|da completare|finibili|completabili)$/.test(prefix) ? "<=" : "");
  let field: keyof typeof fields;
  if (time) {
    if (!prefix && !suffix && !sign) return; // Titles such as "12 Hours".
    field = /^(played|playtime|giocat[io]|tempo di gioco)$/.test(prefix) || /^(played|of playtime|giocate|di gioco)$/.test(suffix)
      ? "hours" : "hltb";
  } else {
    field = prefix.startsWith("meta") ? "meta" : /^(achievement|obiettivi)/.test(prefix) ? "ach" : "rating";
    if (n > (field === "rating" ? 10 : 100)) return;
    if (suffix && suffix !== { ach: "%", meta: "/100", rating: "/10" }[field]) return;
  }
  const symbol = sign === "<=" ? "≤" : sign === ">=" ? "≥" : sign || "=";
  return numericLabel(time ? duration : score, field, sign + n, `${symbol} ${n}`);
}

const fields = {
  hltb: ["HLTB", "HLTB", " h"],
  hours: ["Played", "Tempo di gioco", " h"],
  year: ["Released", "Uscita", ""],
  meta: ["Metacritic", "Metacritic", ""],
  rating: ["My rating", "Il mio voto", "/10"],
  ach: ["Achievements", "Obiettivi", "%"],
};

function numericLabel(pattern: RegExp, field: keyof typeof fields, filter: string, value: string): Rule {
  const [en, it, unit] = fields[field];
  return [pattern, `${field}:${filter}`, `${en} ${value}${unit}`, `${it} ${value.replace(".", ",")}${unit}`];
}

const proton = /^protondb (at least |almeno )?(native|platinum|gold|silver|bronze|borked)(\+)?$/;
function protonRule(value: string): Rule | undefined {
  const match = proton.exec(value);
  if (!match) return;
  const tier = match[2] + (match[1] || match[3] ? "+" : "");
  return [proton, `protondb:${tier}`, `ProtonDB ${tier}`, `ProtonDB ${tier}`];
}

const request = /^(?:show|find|games?|titles|giochi|titoli|mostrami|trova|cerca)$/;
const connector = /^(?:me|my|all|the|with|for|on|and|that|i|can|in|tutti|miei|che|ho|posso|con|per|su|e|di|da|il|un)$/;

// Each operator occupies a field in SearchFilter. Don't silently overwrite a
// conflicting clause (including an existing operator written with an alias).
const aliases: Record<string, string> = {
  proton: "protondb", cat: "category", playtime: "hours", hltbmain: "hltb", metacritic: "meta",
  myrating: "rating", achievements: "ach", achievement: "ach", release: "year",
  released: "year", date: "year", duplicates: "duplicate", dupe: "duplicate",
  metadata: "missing", diarystatus: "diary", "diary-status": "diary",
};

export function searchTokens(input: string): string[] {
  return input.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
}

export function parseNaturalSearch(input: string, it = false): NaturalSearch | null {
  // Protect operators, regexes, and quoted titles. Bound work while typing/pasting.
  if (!input || input.length > 512 || !/[a-z]/i.test(input) || (input.match(/"/g)?.length ?? 0) % 2) return null;
  const tokens = searchTokens(input);
  const words = tokens.map((token) => /[":]|^\//.test(token) ? "" :
    token.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/’/g, "'").replace(/[,?]$/, ""));
  const operators: string[] = [];
  const labels: string[] = [];
  const text: string[] = [];
  const pending: string[] = [];
  let intent = false;
  let naturalCount = 0;
  let shortRequested = false;
  const occupied = new Set<string>();
  const add = (operator: string, label: string) => {
    const key = operator.split(":", 1)[0].toLowerCase();
    const field = Object.hasOwn(aliases, key) ? aliases[key] : key;
    if (occupied.has(field)) return false;
    occupied.add(field);
    operators.push(operator);
    labels.push(label);
    return true;
  };

  for (let i = 0; i < tokens.length;) {
    let rule: Rule | undefined;
    let size = 0;
    let phrase = "";
    for (let j = i; j < Math.min(i + 10, words.length) && words[j]; j++) {
      phrase += (j === i ? "" : " ") + words[j];
      const candidate = numericRule(phrase) ?? protonRule(phrase)
        ?? phrases.find(([re]) => re.test(phrase))
        ?? keywords.find(([re]) => re.test(phrase));
      if (candidate) {
        size = j - i + 1;
        rule = candidate;
      }
    }
    if (rule) {
      if (!keywords.includes(rule) || pending.some((s) => /^(for|on|su|per)$/i.test(s))) intent = true;
      const [, operator, en, italian] = rule;
      // An explicit duration is more useful than the default for "short".
      if (rule === short) shortRequested = true;
      else if (!add(operator, it ? italian : en)) return null;
      naturalCount++;
      pending.length = 0;
      i += size;
      continue;
    }

    const token = tokens[i];
    const word = words[i++];
    if (request.test(word) || connector.test(word) || /^[,?]$/.test(token)) {
      if (request.test(word)) intent = true;
      pending.push(token);
      continue;
    }
    // Decline unsupported negation and alternatives rather than inverting intent.
    if (/^(?:not|non|without|senza|or|oppure|o)$/.test(word)) return null;
    if (/^\w[\w-]*:|^\//.test(token)) {
      if (!add(token, token)) return null;
    } else {
      if (text.length) text.push(...pending);
      else if (/^(the|il|my)$/i.test(pending.at(-1) ?? "")) text.push(pending[pending.length - 1]);
      text.push(token);
    }
    pending.length = 0;
  }

  if (!naturalCount || (!intent && (text.length || naturalCount < 2))) return null;
  if (shortRequested && !occupied.has("hltb")) add(short[1], it ? short[3] : short[2]);
  const needsData = operators.some((op) => !/^(?:missing|status|diary|duplicate|delisted):/.test(op));
  return { query: [...operators, ...text].join(" "), labels, text: text.join(" "), needsData };
}

// Shared types, league + sportsbook catalogs and deterministic sample data.

export type LeagueId = "nba" | "nfl" | "ncaaf" | "ncaab" | "nhl" | "mlb" | "soccer";

export const LEAGUES: { id: LeagueId; label: string; oddsKey: string; sport: string }[] = [
  { id: "nba", label: "NBA", oddsKey: "basketball_nba", sport: "basketball" },
  { id: "nfl", label: "NFL", oddsKey: "americanfootball_nfl", sport: "football" },
  { id: "ncaaf", label: "NCAAF", oddsKey: "americanfootball_ncaaf", sport: "football" },
  { id: "ncaab", label: "NCAAM", oddsKey: "basketball_ncaab", sport: "basketball" },
  { id: "soccer", label: "Soccer", oddsKey: "soccer_epl", sport: "soccer" },
  { id: "nhl", label: "NHL", oddsKey: "icehockey_nhl", sport: "hockey" },
  { id: "mlb", label: "MLB", oddsKey: "baseball_mlb", sport: "baseball" },
];

export const BOOKS: { key: string; name: string }[] = [
  { key: "fanduel", name: "FanDuel" },
  { key: "draftkings", name: "DraftKings" },
  { key: "betmgm", name: "BetMGM" },
  { key: "fanatics", name: "Fanatics" },
  { key: "caesars", name: "Caesars" },
  { key: "espnbet", name: "theScore Bet" },
  { key: "betrivers", name: "BetRivers" },
  { key: "prizepicks", name: "PrizePicks" },
  { key: "underdog", name: "Underdog" },
  { key: "novig", name: "Novig" },
  { key: "prophetx", name: "ProphetX" },
  { key: "sleeper", name: "Sleeper" },
  { key: "kalshi", name: "Kalshi" },
  { key: "polymarket", name: "Polymarket" },
  { key: "sample", name: "Edgeline" }, { key: "edgeline", name: "Edgeline" },
];

export const bookName = (key: string) => BOOKS.find((b) => b.key === key)?.name ?? key;

/** Books the app scrapes live (filter UI). */
export type BookId = "fanduel" | "draftkings";
export const LIVE_BOOKS: { id: BookId; name: string }[] = [
  { id: "fanduel", name: "FanDuel" },
  { id: "draftkings", name: "DraftKings" },
];
export const isBookId = (v: unknown): v is BookId => v === "fanduel" || v === "draftkings";


export type Team = { name: string; abbr: string; record: string };
export type Price = { point?: number; price: number };
export type BookLine = {
  book: string;
  ml?: { home: number; away: number; draw?: number };
  spread?: { home: Price; away: Price };
  total?: { over: Price; under: Price };
};
export type GameStatus = {
  state: "pre" | "in" | "post";
  detail: string;
  period?: number;
  clock?: string;
  homeScore?: number;
  awayScore?: number;
};
export type Game = {
  id: string;
  league: LeagueId;
  espnId?: string;
  status?: GameStatus;
  home: Team;
  away: Team;
  commence: string;
  lines: BookLine[];
  betPctHome: number;
  /** Sample trend stats (last-10 cover rates etc). */
  stats: { homeL10: number; awayL10: number; h2hHome: number; overL10: number };
  /** Edgeline win chance (0–1); market = books' no-vig home chance. Live games only. */
  model?: { home: number; away: number; draw?: number; market?: number };
  /** Real recent form from ESPN. Live games only. */
  form?: { home: import("./model").TeamRow; away: import("./model").TeamRow; teams: number };
};
export type GamesResult = { games: Game[]; live: boolean; error?: string };

export type PlayerProp = {
  id: string;
  league: LeagueId;
  player: string;
  team: string;
  opp: string;
  oppRank: number;
  position: string;
  market: string;
  side: "Over" | "Under";
  line: number;
  price: number;
  book: string;
  impliedPct: number;
  l5: number;
  l10: number;
  l20: number;
  season: number;
  h2h: number;
  history: { date: string; opp: string; value: number }[];
  note?: string;
};

export type Trend = { id: string; league: LeagueId; team: string; matchup: string; when: string; headline: string; bet: string; price: number; pct: number; sample: string };

// ---------- deterministic randomness (seeded, never at module scope) ----------
export function seeded(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const TEAMS: Record<LeagueId, [string, string][]> = {
  nba: [["Nets","BKN"],["Bulls","CHI"],["Hornets","CHA"],["Raptors","TOR"],["Warriors","GSW"],["Pelicans","NOP"],["Celtics","BOS"],["Hawks","ATL"],["Spurs","SAS"],["Grizzlies","MEM"],["Lakers","LAL"],["Nuggets","DEN"]],
  nfl: [["Cowboys","DAL"],["Seahawks","SEA"],["49ers","SF"],["Chargers","LAC"],["Dolphins","MIA"],["Packers","GB"],["Ravens","BAL"],["Steelers","PIT"],["Chiefs","KC"],["Bills","BUF"]],
  ncaaf: [["Georgia","UGA"],["Alabama","BAMA"],["Ohio State","OSU"],["Michigan","MICH"],["Texas","TEX"],["Oregon","ORE"]],
  ncaab: [["Duke","DUKE"],["UConn","UCONN"],["Kansas","KU"],["Houston","HOU"],["Purdue","PUR"],["Arizona","ARIZ"]],
  soccer: [["Hamburg","HSV"],["Schalke","SCH"],["Levante","LEV"],["Alavés","ALA"],["Venezia","VEN"],["Cagliari","CAG"],["Arsenal","ARS"],["Chelsea","CHE"]],
  nhl: [["Blue Jackets","CBJ"],["Lightning","TB"],["Capitals","WSH"],["Canucks","VAN"],["Bruins","BOS"],["Rangers","NYR"]],
  mlb: [["Yankees","NYY"],["Red Sox","BOS"],["Dodgers","LAD"],["Giants","SF"]],
};

const round5 = (n: number) => Math.round(n / 5) * 5;
const american = (p: number) => {
  const v = p >= 0.5 ? (-100 * p) / (1 - p) : (100 * (1 - p)) / p;
  return round5(v);
};

export function sampleGames(league: LeagueId, day: string): Game[] {
  const teams = TEAMS[league];
  const r = seeded(league + day);
  const games: Game[] = [];
  const base = new Date(day + "T00:00:00Z").getTime();
  for (let i = 0; i + 1 < teams.length; i += 2) {
    const a = teams[i];
    const h = teams[i + 1];
    if (!a || !h) continue;
    const pHome = 0.3 + r() * 0.4;
    const isSoccer = league === "soccer";
    const spreadPt = Math.round((pHome - 0.5) * (league === "nba" || league === "ncaab" ? 30 : 20) * 2) / 2;
    const totalPt = { nba: 221.5, ncaab: 145.5, nfl: 44.5, ncaaf: 52.5, nhl: 6.5, mlb: 8.5, soccer: 2.5 }[league];
    const lines: BookLine[] = BOOKS.slice(0, 7).map((b) => {
      const j = (r() - 0.5) * 0.04;
      const ph = Math.min(0.92, Math.max(0.08, pHome + j));
      const line: BookLine = { book: b.key };
      if (isSoccer) {
        const pd = 0.26;
        line.ml = { home: american(ph * (1 - pd) * 1.05), away: american((1 - ph) * (1 - pd) * 1.05), draw: american(pd * 1.05) };
      } else {
        line.ml = { home: american(ph * 1.024), away: american((1 - ph) * 1.024) };
        line.spread = { home: { point: -spreadPt, price: round5(-110 + (r() - 0.5) * 20) }, away: { point: spreadPt, price: round5(-110 + (r() - 0.5) * 20) } };
      }
      line.total = { over: { point: totalPt, price: round5(-110 + (r() - 0.5) * 30) }, under: { point: totalPt, price: round5(-110 + (r() - 0.5) * 30) } };
      return line;
    });
    const w = () => Math.floor(r() * 12) + 1;
    games.push({
      id: `${league}-${day}-${i}`,
      league,
      home: { name: h[0], abbr: h[1], record: `${w()}-${w()}` },
      away: { name: a[0], abbr: a[1], record: `${w()}-${w()}` },
      commence: new Date(base + (17 + (i % 5)) * 3600_000 + 30 * 60_000 * (i % 2)).toISOString(),
      lines,
      betPctHome: Math.round(30 + r() * 40),
      stats: { homeL10: Math.round(r() * 10) * 10, awayL10: Math.round(r() * 10) * 10, h2hHome: Math.round(r() * 10) * 10, overL10: Math.round(r() * 10) * 10 },
    });
  }
  return games;
}

const PLAYERS: { name: string; team: string; opp: string; pos: string; league: LeagueId; markets: [string, number][] }[] = [
  { name: "Jeremiah Fears", team: "NOP", opp: "GSW", pos: "PG", league: "nba", markets: [["Assists", 3.5], ["Three Pointers", 2.5], ["Points", 14.5]] },
  { name: "Stephen Curry", team: "GSW", opp: "NOP", pos: "G", league: "nba", markets: [["Three Pointers", 4.5], ["Points", 27.5]] },
  { name: "Brandin Podziemski", team: "GSW", opp: "NOP", pos: "SG", league: "nba", markets: [["Rebounds", 9.5], ["Assists", 4.5]] },
  { name: "Draymond Green", team: "GSW", opp: "NOP", pos: "PF", league: "nba", markets: [["Rebounds", 8.5], ["Pts + Reb + Ast", 22.5]] },
  { name: "Stephon Castle", team: "SAS", opp: "MEM", pos: "SG", league: "nba", markets: [["Three Pointers", 1.5]] },
  { name: "Nickeil Alexander-Walker", team: "ATL", opp: "BOS", pos: "SG", league: "nba", markets: [["Three Pointers", 3.5]] },
  { name: "De'Anthony Melton", team: "GSW", opp: "NOP", pos: "SG", league: "nba", markets: [["Points + Assists", 8.5]] },
  { name: "CeeDee Lamb", team: "DAL", opp: "SEA", pos: "WR", league: "nfl", markets: [["Receiving Yards", 78.5], ["Receptions", 6.5]] },
  { name: "Lamar Jackson", team: "BAL", opp: "PIT", pos: "QB", league: "nfl", markets: [["Passing Yards", 224.5], ["Rushing Yards", 52.5]] },
  { name: "Connor McDavid", team: "EDM", opp: "CGY", pos: "C", league: "nhl", markets: [["Points", 1.5], ["Shots on Goal", 3.5]] },
  { name: "Auston Matthews", team: "TOR", opp: "BOS", pos: "C", league: "nhl", markets: [["Goals", 0.5], ["Shots on Goal", 4.5]] },
  { name: "Shohei Ohtani", team: "LAD", opp: "SF", pos: "DH", league: "mlb", markets: [["Hits", 1.5], ["Total Bases", 2.5]] },
  { name: "Aaron Judge", team: "NYY", opp: "BOS", pos: "RF", league: "mlb", markets: [["Hits", 1.5], ["RBIs", 1.5]] },
  { name: "Arch Manning", team: "TEX", opp: "ORE", pos: "QB", league: "ncaaf", markets: [["Passing Yards", 245.5], ["Rushing Yards", 28.5]] },
  { name: "Jeremiah Smith", team: "OSU", opp: "MICH", pos: "WR", league: "ncaaf", markets: [["Receiving Yards", 88.5], ["Receptions", 6.5]] },
  { name: "Cameron Boozer", team: "DUKE", opp: "KU", pos: "F", league: "ncaab", markets: [["Points", 19.5], ["Rebounds", 9.5]] },
  { name: "Darryn Peterson", team: "KU", opp: "DUKE", pos: "G", league: "ncaab", markets: [["Points", 18.5], ["Assists", 4.5]] },
  { name: "Erling Haaland", team: "MCI", opp: "ARS", pos: "ST", league: "soccer", markets: [["Shots", 3.5], ["Goals", 0.5]] },
  { name: "Bukayo Saka", team: "ARS", opp: "MCI", pos: "RW", league: "soccer", markets: [["Shots on Target", 1.5], ["Shots", 2.5]] },
];

const FIRST = ["Jalen", "Marcus", "Tyler", "Darius", "Andre", "Caleb", "Isaiah", "Mason", "Elijah", "Xavier", "Jordan", "Cole", "Devin", "Malik", "Owen", "Rafael", "Luca", "Theo", "Niko", "Brandon"];
const LAST = ["Hayes", "Brooks", "Carter", "Vaughn", "Mercer", "Okafor", "Lindqvist", "Ramos", "Whitfield", "Sutton", "Delgado", "Pryor", "Kessler", "Moreau", "Banks", "Ashford", "Novak", "Reyes", "Holloway", "Grant"];
/** ~160 seeded fictional players per league so every tab has a deep, pickable board. */
function generatedPlayers(league: LeagueId) {
  const base = PLAYERS.filter((x) => x.league === league);
  if (!base.length) return [];
  return Array.from({ length: 160 }, (_, i) => {
    const t = base[i % base.length]!;
    const r = seeded(`${league}-gen-${i}`);
    const name = `${FIRST[i % FIRST.length]} ${LAST[(Math.floor(i / FIRST.length) + i) % LAST.length]}`;
    return { ...t, name, markets: t.markets.map(([m, l]) => [m, Math.max(0.5, Math.round(l * (0.5 + r()) * 2) / 2)] as typeof t.markets[number]) };
  });
}

export function sampleProps(league: LeagueId, day: string): PlayerProp[] {
  const out: PlayerProp[] = [];
  for (const p of [...PLAYERS.filter((x) => x.league === league), ...generatedPlayers(league)]) {
    for (const [market, line] of p.markets) {
      const r = seeded(p.name + market + day);
      const side: "Over" | "Under" = r() > 0.5 ? "Over" : "Under";
      const history = Array.from({ length: 10 }, (_, i) => ({
        date: new Date(Date.parse(day) - (10 - i) * 3 * 86400_000).toISOString().slice(5, 10).replace("-", "/"),
        opp: ["HOU", "SAS", "NOP", "DAL", "MEM", "BOS", "SAC", "POR", "LAC", "UTA"][i] ?? "OPP",
        value: Math.max(0, Math.round(line + (r() - 0.5) * line * 1.2)),
      }));
      const hits = (n: number) => {
        const s = history.slice(-n);
        return Math.round((s.filter((g) => (side === "Over" ? g.value > line : g.value < line)).length / s.length) * 100);
      };
      const price = round5(-260 + r() * 380);
      out.push({
        id: `${p.name}-${market}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        league, player: p.name, team: p.team, opp: p.opp, position: p.pos,
        oppRank: Math.floor(r() * 30) + 1, market, side, line, price,
        book: BOOKS[Math.floor(r() * 7)]?.key ?? "fanduel",
        impliedPct: Math.round((price > 0 ? 100 / (price + 100) : -price / (-price + 100)) * 100),
        l5: hits(5), l10: hits(10), l20: Math.round(hits(10) * 0.9), season: Math.round(40 + r() * 50), h2h: Math.round(r() * 100),
        history,
        ...(r() > 0.7 ? { note: `${p.name.split(" ")[1]} injury may impact playing time` } : {}),
      });
    }
  }
  return out;
}

export function sampleTrends(league: LeagueId, day: string): Trend[] {
  return sampleGames(league, day).flatMap((g, i) => {
    const r = seeded(g.id + "trend");
    const won = 4 + Math.floor(r() * 4);
    const of = won + 1 + Math.floor(r() * 3);
    return [
      { id: g.id + "a", league, team: g.home.name, matchup: `${g.away.abbr} vs ${g.home.abbr}`, when: g.commence, headline: `${g.home.name} are ${won}-${of - won} (${Math.round((won / of) * 100)}%) in their last ${of} games as a favorite`, bet: `${g.home.abbr} Money Line`, price: g.lines[0]?.ml?.home ?? -110, pct: Math.round((won / of) * 100), sample: `in the last ${of} games` },
      ...(i % 2 === 0 ? [{ id: g.id + "b", league, team: g.away.name, matchup: `${g.away.abbr} vs ${g.home.abbr}`, when: g.commence, headline: `The under hit in ${won} of the ${g.away.name} last ${of} games vs. top 10 offenses`, bet: `Under ${g.lines[0]?.total?.under.point ?? ""}`, price: g.lines[0]?.total?.under.price ?? -110, pct: Math.round((won / of) * 100), sample: `in the last ${of} games` }] : []),
    ];
  });
}

/** Lines for one sportsbook only (no mixing). */
export function linesForBook(lines: BookLine[], book: string | undefined) {
  if (!book) return lines;
  return lines.filter((l) => l.book === book);
}

/**
 * Price for a market from a single book when `book` is set.
 * If book is omitted, falls back to best (highest) payout across books.
 */
export function best<T>(lines: BookLine[], pick: (l: BookLine) => T | undefined, price: (v: T) => number, book?: string) {
  const pool = linesForBook(lines, book);
  let out: { value: T; book: string } | undefined;
  for (const l of pool) {
    const v = pick(l);
    if (v === undefined) continue;
    if (!out || price(v) > price(out.value)) out = { value: v, book: l.book };
  }
  return out;
}

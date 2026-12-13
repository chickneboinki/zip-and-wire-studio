import { espn } from "./espn.server";
import { fanduelGames } from "./fanduel.server";
import { draftkingsGames } from "./draftkings.server";
import { LEAGUES, sampleGames, type BookLine, type Game, type GamesResult, type LeagueId } from "./sports";

type OddsApiEvent = {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: { key: string; markets: { key: string; outcomes: { name: string; price: number; point?: number }[] }[] }[];
};

const abbr = (name: string) => {
  const parts = name.split(" ");
  return (parts.length > 1 ? parts.map((p) => p[0]).join("") : name.slice(0, 3)).toUpperCase().slice(0, 4);
};

function mapEvent(league: LeagueId, e: OddsApiEvent): Game {
  const lines: BookLine[] = e.bookmakers.map((b) => {
    const line: BookLine = { book: b.key };
    for (const m of b.markets) {
      const find = (n: string) => m.outcomes.find((o) => o.name === n);
      if (m.key === "h2h") {
        const h = find(e.home_team), a = find(e.away_team), d = find("Draw");
        if (h && a) line.ml = { home: h.price, away: a.price, ...(d ? { draw: d.price } : {}) };
      } else if (m.key === "spreads") {
        const h = find(e.home_team), a = find(e.away_team);
        if (h && a) line.spread = { home: { point: h.point ?? 0, price: h.price }, away: { point: a.point ?? 0, price: a.price } };
      } else if (m.key === "totals") {
        const o = find("Over"), u = find("Under");
        if (o && u) line.total = { over: { point: o.point ?? 0, price: o.price }, under: { point: u.point ?? 0, price: u.price } };
      }
    }
    return line;
  });
  const stats = sampleGames(league, e.commence_time.slice(0, 10))[0]?.stats ?? { homeL10: 50, awayL10: 50, h2hHome: 50, overL10: 50 };
  return {
    id: e.id, league, commence: e.commence_time, lines, betPctHome: 50, stats,
    home: { name: e.home_team, abbr: abbr(e.home_team), record: "" },
    away: { name: e.away_team, abbr: abbr(e.away_team), record: "" },
  };
}

type EspnBoard = { events?: { id: string; date: string; status?: { period?: number; displayClock?: string; type?: { state?: string; detail?: string; shortDetail?: string } }; competitions?: { competitors?: { homeAway: string; team: { displayName: string; abbreviation: string }; score?: string; records?: { summary: string }[] }[]; odds?: { provider?: { name?: string }; spread?: number; overUnder?: number; homeTeamOdds?: { moneyLine?: number; spreadOdds?: number }; awayTeamOdds?: { moneyLine?: number; spreadOdds?: number }; overOdds?: number; underOdds?: number }[] }[] }[] };

/** Backup when The Odds API is down/out of credits: real schedule + ESPN's posted (DraftKings) lines. */
export async function espnGames(league: LeagueId, day: string): Promise<Game[] | null> {
  const board = await espn<EspnBoard>(league, `scoreboard?dates=${day.replace(/-/g, "")}&limit=1000`, 30_000);
  if (!board) return null;
  if (!board.events?.length) return [];
  return board.events.flatMap((e) => {
    const c = e.competitions?.[0];
    const h = c?.competitors?.find((x) => x.homeAway === "home"), a = c?.competitors?.find((x) => x.homeAway === "away");
    if (!h || !a) return [];
    const o = c?.odds?.[0];
    const line: BookLine = { book: "draftkings" };
    const hm = o?.homeTeamOdds?.moneyLine, am = o?.awayTeamOdds?.moneyLine;
    if (hm != null && am != null) line.ml = { home: hm, away: am };
    if (o?.spread != null) line.spread = { home: { point: o.spread, price: o.homeTeamOdds?.spreadOdds ?? -110 }, away: { point: -o.spread, price: o.awayTeamOdds?.spreadOdds ?? -110 } };
    if (o?.overUnder != null) line.total = { over: { point: o.overUnder, price: o.overOdds ?? -110 }, under: { point: o.overUnder, price: o.underOdds ?? -110 } };
    const stats = sampleGames(league, day)[0]?.stats ?? { homeL10: 50, awayL10: 50, h2hHome: 50, overL10: 50 };
    const state = e.status?.type?.state;
    const homeScore = Number(h.score), awayScore = Number(a.score);
    const game: Game = {
      id: `espn-${e.id}`, espnId: e.id, league, commence: e.date, lines: line.ml || line.spread || line.total ? [line] : [], betPctHome: 50, stats,
      home: { name: h.team.displayName, abbr: h.team.abbreviation, record: h.records?.[0]?.summary ?? "" },
      away: { name: a.team.displayName, abbr: a.team.abbreviation, record: a.records?.[0]?.summary ?? "" },
      status: {
        state: state === "in" || state === "post" ? state : "pre",
        detail: e.status?.type?.detail ?? e.status?.type?.shortDetail ?? "Scheduled",
        ...(e.status?.period !== undefined ? { period: e.status.period } : {}),
        ...(e.status?.displayClock ? { clock: e.status.displayClock } : {}),
        ...(h.score !== undefined && Number.isFinite(homeScore) ? { homeScore } : {}),
        ...(a.score !== undefined && Number.isFinite(awayScore) ? { awayScore } : {}),
      },
    };
    return [game];
  });
}

async function fallback(league: LeagueId, day: string, why: string): Promise<GamesResult> {
  const g = await espnGames(league, day).catch(() => null);
  if (g) return { games: g, live: true, error: "Live multi-book odds are paused — showing ESPN's posted lines." };
  return { games: sampleGames(league, day), live: false, error: why };
}

export async function loadGames(league: LeagueId, day: string): Promise<GamesResult> {
  const key = process.env["ODDS_API_KEY"];
  const meta = LEAGUES.find((l) => l.id === league);
  if (!meta) return { games: sampleGames(league, day), live: false };

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const teamKey = (g: Game) => `${norm(g.away.name)}|${norm(g.home.name)}`;

  const [fdGames, dkGames, board] = await Promise.all([
    fanduelGames(league, day).catch(() => null),
    draftkingsGames(league, day).catch(() => null),
    espnGames(league, day).catch(() => null),
  ]);

  // Merge FanDuel + DraftKings lines onto one game row per matchup
  const merged = new Map<string, Game>();
  const ingest = (games: Game[] | null) => {
    if (!games) return;
    for (const g of games) {
      const k = teamKey(g);
      const prev = merged.get(k);
      if (!prev) {
        merged.set(k, { ...g, lines: [...g.lines] });
        continue;
      }
      const books = new Set(prev.lines.map((l) => l.book));
      for (const line of g.lines) {
        if (!books.has(line.book)) prev.lines.push(line);
      }
    }
  };
  ingest(fdGames);
  ingest(dkGames);

  if (merged.size) {
    const games = [...merged.values()].map((g) => {
      const b = board?.find(
        (x) =>
          norm(x.home.name) === norm(g.home.name) ||
          norm(x.away.name) === norm(g.away.name) ||
          (norm(x.home.name) === norm(g.home.name) && norm(x.away.name) === norm(g.away.name)),
      );
      if (!b) return g;
      return {
        ...g,
        ...(b.espnId ? { espnId: b.espnId } : {}),
        ...(b.status ? { status: b.status } : {}),
        home: { ...g.home, abbr: b.home.abbr || g.home.abbr, record: b.home.record || g.home.record },
        away: { ...g.away, abbr: b.away.abbr || g.away.abbr, record: b.away.record || g.away.record },
      };
    });
    for (const b of board ?? []) if (!games.some((g) => teamKey(g) === teamKey(b))) games.push({ ...b, lines: [] });
    return { live: true, games };
  }

  // Odds API fallback when scrapers empty
  if (!key) return fallback(league, day, "Showing sample lines.");
  try {
    const url = `https://api.the-odds-api.com/v4/sports/${meta.oddsKey}/odds?regions=us,us2&markets=h2h,spreads,totals&oddsFormat=american&apiKey=${key}`;
    const res = await fetch(url);
    if (!res.ok) {
      console.error("Odds API error", res.status, await res.text());
      return fallback(league, day, "Live odds are unavailable right now — showing sample lines.");
    }
    const events = (await res.json()) as OddsApiEvent[];
    const games = events.map((e) => mapEvent(league, e)).map((g) => {
      const live = board?.find((b) => norm(b.home.name) === norm(g.home.name) && norm(b.away.name) === norm(g.away.name));
      if (!live) return g;
      return {
        ...g,
        ...(live.espnId ? { espnId: live.espnId } : {}),
        ...(live.status ? { status: live.status } : {}),
        home: { ...g.home, abbr: live.home.abbr, record: live.home.record },
        away: { ...g.away, abbr: live.away.abbr, record: live.away.record },
      };
    });
    return { games, live: true };
  } catch (err) {
    console.error("Odds API fetch failed", err);
    return fallback(league, day, "Live odds are unavailable right now — showing sample lines.");
  }
}


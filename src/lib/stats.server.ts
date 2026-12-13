// Free live stats from ESPN's public site API + player props from The Odds API.
import { loadGames } from "./odds.server";
import { statValue } from "./props-math";
import { findTeam, formWinProb, marketWinProb, modelWinProb, type TeamRow } from "./model";
import { LEAGUES, sampleProps, sampleTrends, type Game, type GamesResult, type LeagueId } from "./sports";
import { espn, forget, getJson, ESPN_PATH } from "./espn.server";
import { loadProjectionProps } from "./projections.server";

// ---------- injuries ----------
export type Injury = { team: string; player: string; position: string; status: string; detail: string; returnDate: string };
type EspnInj = { injuries?: { displayName: string; injuries?: { status?: string; athlete?: { displayName?: string; position?: { abbreviation?: string } }; details?: { type?: string; detail?: string; returnDate?: string }; shortComment?: string }[] }[] };
export async function loadInjuries(league: LeagueId): Promise<Injury[]> {
  const d = await getJson<EspnInj>(`https://site.web.api.espn.com/apis/site/v2/sports/${ESPN_PATH[league]}/injuries`, 15 * 60_000);
  return (d?.injuries ?? []).flatMap((t) => (t.injuries ?? []).map((i) => ({
    team: t.displayName, player: i.athlete?.displayName ?? "", position: i.athlete?.position?.abbreviation ?? "",
    status: i.status ?? "", detail: [i.details?.type, i.details?.detail].filter(Boolean).join(" · ") || (i.shortComment ?? ""), returnDate: i.details?.returnDate ?? "",
  })));
}

// ---------- team form ----------
export type FormGame = { date: string; opp: string; home: boolean; a: number; b: number };
type EspnTeams = { sports?: { leagues?: { teams?: { team: { id: string; displayName: string; shortDisplayName?: string; abbreviation?: string } }[] }[] }[] };
type EspnSched = { events?: { date: string; competitions?: { status?: { type?: { completed?: boolean } }; competitors?: { homeAway: string; team: { id: string; abbreviation?: string }; score?: { value?: number; displayValue?: string } }[] }[] }[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
async function teamId(league: LeagueId, name: string) {
  const d = await espn<EspnTeams>(league, "teams?limit=500", 24 * 3600_000);
  const teams = d?.sports?.[0]?.leagues?.[0]?.teams ?? [];
  const n = norm(name);
  return teams.find((t) => norm(t.team.displayName) === n)?.team.id
    ?? teams.find((t) => n.includes(norm(t.team.shortDisplayName ?? "~")) || norm(t.team.displayName).includes(n))?.team.id;
}
export async function loadTeamForm(league: LeagueId, name: string): Promise<FormGame[]> {
  const id = await teamId(league, name);
  if (!id) return [];
  const d = await espn<EspnSched>(league, `teams/${id}/schedule`);
  const out: FormGame[] = [];
  for (const e of d?.events ?? []) {
    const c = e.competitions?.[0];
    if (!c?.status?.type?.completed) continue;
    const me = c.competitors?.find((x) => x.team.id === id), op = c.competitors?.find((x) => x.team.id !== id);
    if (!me || !op) continue;
    const sc = (x: typeof me) => x.score?.value ?? Number(x.score?.displayValue ?? 0);
    out.push({ date: e.date, opp: op.team.abbreviation ?? "", home: me.homeAway === "home", a: sc(me), b: sc(op) });
  }
  return out.sort((x, y) => y.date.localeCompare(x.date)).slice(0, 20);
}

// ---------- trends ----------
export type LiveTrend = { id: string; gameId: string; team: string; matchup: string; when: string; headline: string; bet: string; price: number; book: string; pct: number; sample: string };
export async function loadTrends(league: LeagueId, day: string): Promise<{ trends: LiveTrend[]; live: boolean }> {
  const res = await loadGames(league, day);
  const samples = () => ({
    trends: sampleTrends(league, day).map((t) => ({ ...t, gameId: t.id.slice(0, -1), book: "sample" })),
    live: false,
  });
  if (!res.live) return samples();
  const games = res.games.slice(0, 8);
  const trends: LiveTrend[] = [];
  await Promise.all(games.map(async (g) => {
    const matchup = `${g.away.abbr} @ ${g.home.abbr}`;
    const line = g.lines[0];
    for (const side of ["home", "away"] as const) {
      const team = g[side];
      const form = (await loadTeamForm(league, team.name)).slice(0, 10);
      if (form.length < 5) continue;
      const wins = form.filter((f) => f.a > f.b).length;
      const total = line?.total?.over.point;
      const ml = line?.ml?.[side];
      if (ml !== undefined) trends.push({ id: `${g.id}-${side}-w`, gameId: g.id, team: team.name, matchup, when: g.commence, headline: `${team.name} are ${wins}-${form.length - wins} in their last ${form.length} games`, bet: `${team.abbr} Money Line`, price: ml, book: line?.book ?? "", pct: Math.round((wins / form.length) * 100), sample: `in the last ${form.length} games` });
      if (total !== undefined && line?.total) {
        const overs = form.filter((f) => f.a + f.b > total).length;
        const over = overs * 2 >= form.length;
        const k = over ? overs : form.length - overs;
        trends.push({ id: `${g.id}-${side}-t`, gameId: g.id, team: team.name, matchup, when: g.commence, headline: `The ${over ? "over" : "under"} ${total} hit in ${k} of the ${team.name}' last ${form.length} games`, bet: `${over ? "Over" : "Under"} ${total}`, price: over ? line.total.over.price : line.total.under.price, book: line.book, pct: Math.round((k / form.length) * 100), sample: `in the last ${form.length} games` });
      }
    }
  }));
  return trends.length ? { trends: trends.sort((a, b) => b.pct - a.pct), live: true } : samples();
}

// ---------- player props ----------
export const PROP_MARKETS: Record<string, { label: string; stat: string[] }> = {
  player_points: { label: "Points", stat: ["points", "avgPoints"] },
  player_rebounds: { label: "Rebounds", stat: ["totalRebounds", "rebounds"] },
  player_assists: { label: "Assists", stat: ["assists"] },
  player_threes: { label: "Three Pointers", stat: ["threePointFieldGoalsMade-threePointFieldGoalsAttempted"] },
  player_steals: { label: "Steals", stat: ["steals"] },
  player_blocks: { label: "Blocks", stat: ["blocks"] },
  player_pass_yds: { label: "Passing Yards", stat: ["passingYards", "netPassingYards"] },
  player_pass_tds: { label: "Passing TDs", stat: ["passingTouchdowns"] },
  player_rush_yds: { label: "Rushing Yards", stat: ["rushingYards"] },
  player_reception_yds: { label: "Receiving Yards", stat: ["receivingYards"] },
  player_receptions: { label: "Receptions", stat: ["receptions"] },
  player_goals: { label: "Goals", stat: ["goals"] },
  player_shots_on_goal: { label: "Shots on Goal", stat: ["shotsOnGoal", "shotsTotal", "shots"] },
  player_strikeouts: { label: "Strikeouts", stat: ["strikeouts"] },
  player_hits: { label: "Hits", stat: ["hits"] },
  player_total_bases: { label: "Total Bases", stat: ["totalBases"] },
  player_rbis: { label: "RBIs", stat: ["RBIs", "runsBattedIn"] },
  player_shots: { label: "Shots", stat: ["shots"] },
  player_shots_on_target: { label: "Shots on Target", stat: ["shotsOnTarget"] },
};
export const PROP_LEAGUES: LeagueId[] = ["nba", "nfl", "nhl", "mlb", "ncaab", "ncaaf"];
export type Quote = { price: number; book: string };
export type LiveProp = {
  id: string; league: LeagueId; home: string; away: string; player: string; market: string; marketKey: string; line: number;
  over?: Quote; under?: Quote; matchup: string; commence: string; books: { book: string; over?: number; under?: number }[];
  projection?: boolean; seasonAvg?: number; team?: string; opp?: string; position?: string;
  history?: { date: string; opp: string; value: number }[];
  result?: { actual: number; outcome: "over" | "under" | "push" };
  /** One-way milestone lines (e.g. 250+), FanDuel alt markets. */
  alts?: { line: number; price: number }[];
};
type OddsEvent = { id: string; commence_time: string; home_team: string; away_team: string };
type OddsEventOdds = { bookmakers?: { key: string; markets: { key: string; outcomes: { name: string; description?: string; price: number; point?: number }[] }[] }[] };

const abbr = (n: string) => n.split(" ").map((p) => p[0]).join("").toUpperCase().slice(0, 4);
async function loadBookProps(league: LeagueId): Promise<{ props: LiveProp[]; live: boolean; error?: string }> {
  const key = process.env["ODDS_API_KEY"];
  const meta = LEAGUES.find((l) => l.id === league);
  if (!key || !meta || !PROP_LEAGUES.includes(league)) return { props: [], live: false };
  const base = `https://api.the-odds-api.com/v4/sports/${meta.oddsKey}`;
  const events = await getJson<OddsEvent[]>(`${base}/events?apiKey=${key}`, 5 * 60_000);
  if (!events) return { props: [], live: false, error: "Live props are unavailable right now." };
  const soon = events.filter((e) => Date.parse(e.commence_time) < Date.now() + 36 * 3600_000).slice(0, 6);
  const props = new Map<string, LiveProp>();
  await Promise.all(soon.map(async (e) => {
    const d = await getJson<OddsEventOdds>(`${base}/events/${e.id}/odds?regions=us&markets=${Object.keys(PROP_MARKETS).join(",")}&oddsFormat=american&apiKey=${key}`, 5 * 60_000);
    for (const b of d?.bookmakers ?? []) for (const m of b.markets) {
      const mk = PROP_MARKETS[m.key];
      if (!mk) continue;
      for (const o of m.outcomes) {
        if (!o.description || o.point === undefined) continue;
        const id: string = `${o.description}-${mk.label}-${o.point}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
        const p: LiveProp = props.get(id) ?? { id, league, home: e.home_team, away: e.away_team, player: o.description, market: mk.label, marketKey: m.key, line: o.point, matchup: `${abbr(e.away_team)} @ ${abbr(e.home_team)}`, commence: e.commence_time, books: [] };
        const row = p.books.find((x: LiveProp["books"][number]) => x.book === b.key) ?? (p.books.push({ book: b.key }), p.books[p.books.length - 1]!);
        if (o.name === "Over") { row.over = o.price; if (!p.over || o.price > p.over.price) p.over = { price: o.price, book: b.key }; }
        if (o.name === "Under") { row.under = o.price; if (!p.under || o.price > p.under.price) p.under = { price: o.price, book: b.key }; }
        props.set(id, p);
      }
    }
  }));
  return { props: [...props.values()].sort((a, b) => a.commence.localeCompare(b.commence) || a.player.localeCompare(b.player)), live: true };
}

export function sampleLiveProps(league: LeagueId): LiveProp[] {
  const day = new Date().toISOString().slice(0, 10);
  return sampleProps(league, day).map((p) => {
    const marketKey = Object.entries(PROP_MARKETS).find(([, m]) => m.label === p.market)?.[0] ?? "player_points";
    const over = { price: p.price, book: "sample" };
    const under = { price: -110, book: "sample" };
    return {
      id: `sample-${league}-${p.id}`, league, home: p.opp, away: p.team,
      player: p.player, market: p.market, marketKey, line: p.line,
      over, under, matchup: `${p.team} @ ${p.opp}`, commence: `${day}T18:00:00.000Z`,
      books: [{ book: "sample", over: p.price, under: -110 }], projection: true,
      team: p.team, opp: p.opp, position: p.position,
      history: p.history.map((g) => ({ ...g, date: `${day.slice(0, 4)}-${g.date.replace("/", "-")}` })),
    };
  });
}

export async function loadProps(league: LeagueId, day?: string): Promise<{ props: LiveProp[]; live: boolean; error?: string }> {
  const d = day || new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const { fanduelProps } = await import("./fanduel.server");
  const { draftkingsProps } = await import("./draftkings.server");
  const [fd, dk, books] = await Promise.all([
    fanduelProps(league, d).catch(() => [] as LiveProp[]),
    draftkingsProps(league, d).catch(() => [] as LiveProp[]),
    loadBookProps(league).catch(() => ({ props: [] as LiveProp[], live: false })),
  ]);

  const map = new Map<string, LiveProp>();
  const keyOf = (p: LiveProp) =>
    `${p.player.toLowerCase()}|${p.marketKey}|${p.line}|${p.home.toLowerCase()}`;

  const mergeIn = (list: LiveProp[]) => {
    for (const p of list) {
      const k = keyOf(p);
      const prev = map.get(k);
      if (!prev) {
        map.set(k, { ...p, books: [...(p.books ?? [])] });
        continue;
      }
      const seen = new Set(prev.books.map((b) => b.book));
      for (const b of p.books ?? []) {
        if (!seen.has(b.book)) {
          prev.books.push(b);
          seen.add(b.book);
        }
      }
      if (!prev.over && p.over) prev.over = p.over;
      if (!prev.under && p.under) prev.under = p.under;
      if (p.alts?.length) prev.alts = [...(prev.alts ?? []), ...p.alts];
    }
  };
  mergeIn(fd);
  mergeIn(dk);
  mergeIn(books.props);

  const props = [...map.values()].sort(
    (a, b) => a.commence.localeCompare(b.commence) || a.player.localeCompare(b.player),
  );
  if (props.length) return { props, live: true };

  const projected = await loadProjectionProps(league, d).catch(() => []);
  if (projected.length) {
    return {
      props: projected,
      live: false,
      error: "Edgeline projection odds — our model, not sportsbook prices.",
    };
  }
  if ("error" in books && books.error) return { props: [], live: false, error: books.error };
  return { props: [], live: false, error: "No player props for this day yet." };
}
// ---------- player game log ----------
export type PlayerLog = { team: string; position: string; games: { date: string; opp: string; value: number }[] };
type EspnSearch = { items?: { id: string; displayName: string; league?: string }[] };
type EspnLog = { names?: string[]; events?: Record<string, { gameDate: string; opponent?: { abbreviation?: string }; team?: { abbreviation?: string } }>; seasonTypes?: { displayName?: string; categories?: { events?: { eventId: string; stats: string[] }[] }[] }[] };
type EspnAthlete = { athlete?: { team?: { abbreviation?: string }; position?: { abbreviation?: string } } };
export async function loadPlayerLog(league: LeagueId, player: string, marketKey: string): Promise<PlayerLog | null> {
  const mk = PROP_MARKETS[marketKey];
  if (!mk) return null;
  // FanDuel adds team tags like "(HOU)"; ESPN search labels college leagues by slug.
  const name = player.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const slug = ESPN_PATH[league].split("/")[1];
  const inLeague = (i: { league?: string }) => i.league === league || i.league === slug;
  const search = async (q: string) => {
    const url = `https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(q)}&type=player&limit=10`;
    const r = await getJson<EspnSearch>(url, 24 * 3600_000);
    const items = (r?.items ?? []).filter(inLeague);
    if (items.length === 0) forget(url); // never keep an empty/failed lookup, so the next pull retries
    return items;
  };
  let a = (await search(name))[0] ?? null;
  // Nickname fallback ("Mouhamed Dioubate" -> "Mo Dioubate"): search the last name, match first initial.
  const parts = name.replace(/\b(jr|sr|ii|iii|iv)\.?$/i, "").trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? "";
  if (!a && parts.length > 1 && last.length > 2) {
    const first = (parts[0] ?? "").charAt(0).toLowerCase();
    a = (await search(last)).find((i) => {
      const w = i.displayName.toLowerCase().split(/\s+/);
      return w.includes(last.toLowerCase()) && (w[0] ?? "").startsWith(first);
    }) ?? null;
  }
  if (!a) return null;
  const [log, info] = await Promise.all([
    getJson<EspnLog>(`https://site.web.api.espn.com/apis/common/v3/sports/${ESPN_PATH[league]}/athletes/${a.id}/gamelog`, 30 * 60_000),
    getJson<EspnAthlete>(`https://site.web.api.espn.com/apis/common/v3/sports/${ESPN_PATH[league]}/athletes/${a.id}`, 24 * 3600_000),
  ]);
  const idx = log?.names?.findIndex((name) => mk.stat.includes(name)) ?? -1;
  if (!log || idx < 0) return null;
  const seen = new Set<string>();
  const games: PlayerLog["games"] = [];
  for (const st of log.seasonTypes ?? []) {
    if (st.displayName?.toLowerCase().includes("preseason")) continue;
    for (const c of st.categories ?? []) for (const ev of c.events ?? []) {
      const meta = log.events?.[ev.eventId];
      if (!meta || seen.has(ev.eventId)) continue;
      seen.add(ev.eventId);
      games.push({ date: meta.gameDate, opp: meta.opponent?.abbreviation ?? "", value: statValue(ev.stats[idx]) });
    }
  }
  games.sort((x, y) => y.date.localeCompare(x.date));
  return { team: info?.athlete?.team?.abbreviation ?? "", position: info?.athlete?.position?.abbreviation ?? "", games: games.slice(0, 20) };
}

// ---------- league team table (form + defense ranks) ----------
// One schedule call per team (~30), so it's skipped for college leagues with hundreds of teams.
const TABLE_LEAGUES: LeagueId[] = ["nba", "nfl", "nhl", "mlb", "soccer"];
const tableCache = new Map<LeagueId, { at: number; v: TeamRow[] }>();
export async function loadTeamTable(league: LeagueId): Promise<TeamRow[]> {
  if (!TABLE_LEAGUES.includes(league)) return [];
  const hit = tableCache.get(league);
  if (hit && Date.now() - hit.at < 60 * 60_000) return hit.v;
  const d = await espn<EspnTeams>(league, "teams?limit=500", 24 * 3600_000);
  const teams = (d?.sports?.[0]?.leagues?.[0]?.teams ?? []).slice(0, 40);
  const rows = (await Promise.all(teams.map(async ({ team }) => {
    const s = await espn<EspnSched>(league, `teams/${team.id}/schedule`, 60 * 60_000);
    const done: { date: string; a: number; b: number }[] = [];
    for (const e of s?.events ?? []) {
      const c = e.competitions?.[0];
      if (!c?.status?.type?.completed) continue;
      const me = c.competitors?.find((x) => x.team.id === team.id), op = c.competitors?.find((x) => x.team.id !== team.id);
      if (!me || !op) continue;
      const sc = (x: typeof me) => x.score?.value ?? Number(x.score?.displayValue ?? 0);
      done.push({ date: e.date, a: sc(me), b: sc(op) });
    }
    if (done.length === 0) return null;
    done.sort((x, y) => y.date.localeCompare(x.date));
    const l10 = done.slice(0, 10);
    const w = done.filter((g) => g.a > g.b).length, l = done.filter((g) => g.a < g.b).length;
    const avg = (f: (g: { a: number; b: number }) => number) => l10.reduce((t, g) => t + f(g), 0) / l10.length;
    const row: TeamRow = {
      name: team.displayName, abbr: team.abbreviation ?? "", record: `${w}-${l}`,
      l10W: l10.filter((g) => g.a > g.b).length, l10N: l10.length, ppg: avg((g) => g.a), papg: avg((g) => g.b),
      margins: l10.map((g) => g.a - g.b), totals: l10.map((g) => g.a + g.b), defRank: 0,
    };
    return row;
  }))).filter((r): r is TeamRow => r !== null);
  [...rows].sort((x, y) => x.papg - y.papg).forEach((r, i) => { r.defRank = i + 1; });
  if (rows.length) tableCache.set(league, { at: Date.now(), v: rows });
  return rows;
}

/** Adds real records, last-10 rates and Edgeline's win chance to each game. */
export async function withModel(league: LeagueId, res: GamesResult): Promise<GamesResult> {
  if (!res.live) return res;
  const table = await loadTeamTable(league);
  return {
    ...res,
    games: res.games.map((g) => {
      const h = findTeam(table, g.home.name), a = findTeam(table, g.away.name);
      const market = marketWinProb(g.lines);
      const form = h && a ? formWinProb(league, h, a) : null;
      const home = modelWinProb(market?.home ?? null, form);
      const out: Game = { ...g, home: { ...g.home, record: h?.record ?? g.home.record }, away: { ...g.away, record: a?.record ?? g.away.record } };
      if (home !== null) {
        const draw = market?.draw;
        out.model = draw !== undefined ? { home: home * (1 - draw), away: (1 - home) * (1 - draw), draw } : { home, away: 1 - home };
        if (market) out.model.market = market.home;
      }
      if (h && a) out.form = { home: h, away: a, teams: table.length };
      return out;
    }),
  };
}

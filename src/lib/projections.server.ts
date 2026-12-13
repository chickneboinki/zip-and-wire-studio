// All-league, roster-correct fallback adapted from the uploaded sports scraper.
// Lines are season-average projections, never invented sportsbook prices.
import { espn, getJson, ESPN_PATH } from "./espn.server";
import type { LeagueId } from "./sports";
import type { LiveProp } from "./stats.server";
import { edgelinePrice } from "./projection-odds";
import { boxStat, loadBoxValues } from "./live.server";

type Market = { key: string; label: string; stat: string; min: number; max: number; share?: number };
// Football quarter props: a quarter is roughly a quarter of the game average.
const QUARTER_MARKETS: Market[] = (["1st", "2nd", "3rd", "4th"] as const).flatMap((q, i) => [
  { key: `player_rush_yds_q${i + 1}`, label: `${q} Quarter Rushing Yards`, stat: "rushingYards", min: 0.5, max: 40, share: 0.25 },
  { key: `player_reception_yds_q${i + 1}`, label: `${q} Quarter Receiving Yards`, stat: "receivingYards", min: 0.5, max: 40, share: 0.25 },
  { key: `player_pass_yds_q${i + 1}`, label: `${q} Quarter Passing Yards`, stat: "passingYards", min: 20, max: 110, share: 0.25 },
]);
const FOOTBALL_SKILL = new Set(["QB", "RB", "FB", "WR", "TE"]);
const MARKETS: Record<LeagueId, Market[]> = {
  nba: [
    { key: "player_points", label: "Points", stat: "avgPoints", min: 4, max: 40 },
    { key: "player_rebounds", label: "Rebounds", stat: "avgRebounds", min: 1, max: 18 },
    { key: "player_assists", label: "Assists", stat: "avgAssists", min: 1, max: 14 },
    { key: "player_steals", label: "Steals", stat: "avgSteals", min: 0.5, max: 4 },
    { key: "player_blocks", label: "Blocks", stat: "avgBlocks", min: 0.5, max: 4 },
  ],
  ncaab: [
    { key: "player_points", label: "Points", stat: "avgPoints", min: 4, max: 35 },
    { key: "player_rebounds", label: "Rebounds", stat: "avgRebounds", min: 1, max: 15 },
    { key: "player_assists", label: "Assists", stat: "avgAssists", min: 1, max: 12 },
  ],
  nfl: [
    { key: "player_pass_yds", label: "Passing Yards", stat: "passingYards", min: 120, max: 380 },
    { key: "player_rush_yds", label: "Rushing Yards", stat: "rushingYards", min: 15, max: 140 },
    { key: "player_reception_yds", label: "Receiving Yards", stat: "receivingYards", min: 15, max: 140 },
    { key: "player_receptions", label: "Receptions", stat: "receptions", min: 1.5, max: 12 },
    ...QUARTER_MARKETS,
  ],
  ncaaf: [
    { key: "player_pass_yds", label: "Passing Yards", stat: "passingYards", min: 100, max: 400 },
    { key: "player_rush_yds", label: "Rushing Yards", stat: "rushingYards", min: 20, max: 180 },
    { key: "player_reception_yds", label: "Receiving Yards", stat: "receivingYards", min: 15, max: 150 },
    { key: "player_receptions", label: "Receptions", stat: "receptions", min: 1.5, max: 12 },
    ...QUARTER_MARKETS,
  ],
  nhl: [
    { key: "player_points", label: "Points", stat: "avgPoints", min: 0.5, max: 3 },
    { key: "player_goals", label: "Goals", stat: "avgGoals", min: 0.5, max: 2 },
    { key: "player_assists", label: "Assists", stat: "avgAssists", min: 0.5, max: 2 },
    { key: "player_shots_on_goal", label: "Shots on Goal", stat: "avgShots", min: 1.5, max: 6 },
  ],
  mlb: [
    { key: "player_strikeouts", label: "Strikeouts", stat: "strikeouts", min: 2.5, max: 12 },
    { key: "player_hits", label: "Hits", stat: "hits", min: 0.5, max: 3 },
    { key: "player_total_bases", label: "Total Bases", stat: "totalBases", min: 0.5, max: 4 },
    { key: "player_rbis", label: "RBIs", stat: "RBIs", min: 0.5, max: 3 },
  ],
  soccer: [
    { key: "player_shots", label: "Shots", stat: "shots", min: 0.5, max: 6 },
    { key: "player_shots_on_target", label: "Shots on Target", stat: "shotsOnTarget", min: 0.5, max: 4 },
    { key: "player_goals", label: "Goals", stat: "goals", min: 0.5, max: 2 },
  ],
};

const ALIASES: Record<string, string[]> = {
  avgPoints: ["avgPoints", "points", "scoringAverage"],
  avgRebounds: ["avgRebounds", "rebounds", "avgTotalRebounds", "totalRebounds"],
  avgAssists: ["avgAssists", "assists"],
  avgSteals: ["avgSteals", "steals"],
  avgBlocks: ["avgBlocks", "blocks"],
  avgGoals: ["avgGoals", "goals"],
  avgShots: ["avgShots", "shots", "shotsOnGoal"],
  passingYards: ["passingYards", "netPassingYards", "avgPassingYards"],
  rushingYards: ["rushingYards", "avgRushingYards"],
  receivingYards: ["receivingYards", "avgReceivingYards"],
  receptions: ["receptions", "avgReceptions"],
  strikeouts: ["strikeouts", "avgStrikeouts"],
  hits: ["hits", "avgHits"],
  totalBases: ["totalBases"],
  RBIs: ["RBIs", "rbi", "runsBattedIn"],
  shots: ["shots", "avgShots"],
  shotsOnTarget: ["shotsOnTarget", "shotsOnGoal"],
  goals: ["goals", "avgGoals"],
};

type Board = {
  events?: {
    id: string;
    date: string;
    shortName?: string;
    competitions?: {
      competitors?: {
        homeAway: string;
        team: { id: string; displayName: string; abbreviation: string };
      }[];
    }[];
  }[];
};
type RosterAthlete = { id: string; displayName: string; position?: { abbreviation?: string; displayName?: string } };
type Roster = { athletes?: (RosterAthlete & { items?: RosterAthlete[] })[] };
type Overview = { statistics?: { names?: string[]; splits?: { displayName?: string; stats?: (string | number | null)[] }[] } };
type Athlete = { id: string; name: string; position: string };

function resolveStat(raw: Record<string, number>, key: string): number | null {
  for (const k of ALIASES[key] ?? [key]) if (raw[k] !== undefined) return raw[k] ?? null;
  const token = key.replace(/^avg/, "").toLowerCase();
  const found = Object.entries(raw).find(([k]) => k.toLowerCase().includes(token));
  return found?.[1] ?? null;
}

async function seasonAverages(league: LeagueId, id: string): Promise<Record<string, number>> {
  const d = await getJson<Overview>(`https://site.api.espn.com/apis/common/v3/sports/${ESPN_PATH[league]}/athletes/${id}/overview`, 6 * 3600_000);
  const st = d?.statistics;
  const football = league === "nfl" || league === "ncaaf";
  // Football splits are season totals; "Last 5 Games" / 5 gives a per-game average.
  const last5 = football ? st?.splits?.find((s) => /last 5/i.test(s.displayName ?? "")) : undefined;
  const split = last5 ?? st?.splits?.find((s) => /regular/i.test(s.displayName ?? "")) ?? st?.splits?.[0];
  const perGame = last5 ? 5 : 1;
  const raw: Record<string, number> = {};
  for (const [i, name] of (st?.names ?? []).entries()) {
    const n = Number(String(split?.stats?.[i] ?? "").replace(/,/g, ""));
    if (Number.isFinite(n)) raw[name] = /pct|per|avg|rating|long/i.test(name) ? n : n / perGame;
  }
  return raw;
}

async function roster(league: LeagueId, teamId: string): Promise<Athlete[]> {
  const d = await espn<Roster>(league, `teams/${teamId}/roster`, 60 * 60_000);
  // Football rosters are grouped (offense/defense/special teams) under `items`.
  const all = (d?.athletes ?? []).flatMap((a) => a.items ?? [a]);
  const football = league === "nfl" || league === "ncaaf";
  const pool = football ? all.filter((a) => FOOTBALL_SKILL.has(a.position?.abbreviation ?? "")) : all;
  return pool.filter((a) => a.id && a.displayName).slice(0, football ? 16 : 12).map((a) => ({
    id: String(a.id),
    name: a.displayName,
    position: a.position?.abbreviation ?? a.position?.displayName ?? "",
  }));
}

export async function loadProjectionProps(league: LeagueId, dayISO?: string): Promise<LiveProp[]> {
  const today = new Date().toISOString().slice(0, 10);
  const pick = dayISO ?? today;
  const board = await espn<Board>(league, `scoreboard?dates=${pick.replace(/-/g, "")}`, 5 * 60_000);
  const now = Date.now();
  const events = (board?.events ?? []).filter((e) => {
    if (pick !== today) return true;
    const t = Date.parse(e.date);
    return t > now - 6 * 3600_000 && t < now + 36 * 3600_000;
  }).slice(0, 10);
  const props = await Promise.all(events.map(async (e) => {
    const c = e.competitions?.[0];
    const home = c?.competitors?.find((x) => x.homeAway === "home")?.team;
    const away = c?.competitors?.find((x) => x.homeAway === "away")?.team;
    if (!home || !away) return [];
    const done = (e as { status?: { type?: { state?: string } } }).status?.type?.state === "post";
    const [homeRoster, awayRoster, box] = await Promise.all([roster(league, home.id), roster(league, away.id), done ? loadBoxValues(league, e.id).catch(() => null) : null]);
    const players = [
      ...awayRoster.map((p) => ({ ...p, team: away.abbreviation, opp: home.abbreviation })),
      ...homeRoster.map((p) => ({ ...p, team: home.abbreviation, opp: away.abbreviation })),
    ];
    const rows = await Promise.all(players.map(async (p) => {
      const averages = await seasonAverages(league, p.id);
      return MARKETS[league].flatMap((m): LiveProp[] => {
        const full = resolveStat(averages, m.stat);
        if (full === null || full <= 0) return [];
        const avg = full * (m.share ?? 1);
        if (avg < m.min || (m.share && avg < 5)) return []; // no long-shot lines for bench players
        const line = Math.max(m.min, Math.min(m.max, Math.floor(avg) + 0.5));
        const id = `${e.id}-${p.id}-${m.key}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
        return [{
          id, league, home: home.displayName, away: away.displayName,
          player: p.name, market: m.label, marketKey: m.key, line,
          matchup: e.shortName ?? `${away.abbreviation} @ ${home.abbreviation}`,
          commence: e.date, books: [edgelinePrice(avg, line)], projection: true, seasonAvg: avg,
          team: p.team, opp: p.opp, position: p.position,
          ...(() => {
            const actual = box && !m.share ? boxStat(box.get(p.name), m.key) : null;
            return actual === null ? {} : { result: { actual, outcome: actual > line ? "over" as const : actual < line ? "under" as const : "push" as const } };
          })(),
        }];
      });
    }));
    return rows.flat();
  }));
  return props.flat().sort((a, b) => a.commence.localeCompare(b.commence) || a.player.localeCompare(b.player));
}

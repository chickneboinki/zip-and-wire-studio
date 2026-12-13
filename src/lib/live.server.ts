// Live/final score and player box stats, adapted from the uploaded all-league scraper.
import { espn } from "./espn.server";
import type { LeagueId } from "./sports";

export type LiveBoxPlayer = {
  id: string;
  name: string;
  team: string;
  position: string;
  stats: { label: string; value: string }[];
};
export type LiveBox = {
  id: string;
  state: "pre" | "in" | "post";
  detail: string;
  homeScore: number | null;
  awayScore: number | null;
  players: LiveBoxPlayer[];
  updatedAt: string;
};

type Summary = {
  header?: {
    competitions?: {
      status?: { type?: { state?: string; detail?: string; shortDetail?: string } };
      competitors?: { homeAway: string; score?: string | number }[];
    }[];
  };
  boxscore?: {
    players?: {
      team?: { abbreviation?: string };
      statistics?: {
        labels?: string[];
        names?: string[];
        keys?: string[];
        athletes?: {
          athlete?: { id?: string; displayName?: string; position?: { abbreviation?: string } };
          stats?: (string | number | null)[];
          didNotPlay?: boolean;
        }[];
      }[];
    }[];
  };
};

const WANTED: Record<LeagueId, string[]> = {
  nba: ["MIN", "PTS", "REB", "AST"],
  ncaab: ["MIN", "PTS", "REB", "AST"],
  nfl: ["CMP/ATT", "YDS", "TD", "INT", "CAR", "REC"],
  ncaaf: ["CMP/ATT", "YDS", "TD", "INT", "CAR", "REC"],
  nhl: ["TOI", "G", "A", "SOG", "+/-"],
  mlb: ["AB", "R", "H", "RBI", "IP", "SO"],
  soccer: ["MIN", "G", "A", "SH", "ST"],
};

export async function loadGameLive(league: LeagueId, id: string): Promise<LiveBox | null> {
  const eventId = id.replace(/^espn-/, "");
  if (!/^\d+$/.test(eventId)) return null;
  const d = await espn<Summary>(league, `summary?event=${eventId}`, 30_000);
  const comp = d?.header?.competitions?.[0];
  if (!d || !comp) return null;
  const score = (side: string) => {
    const value = comp.competitors?.find((c) => c.homeAway === side)?.score;
    const n = Number(value);
    return value !== undefined && Number.isFinite(n) ? n : null;
  };
  const players: LiveBoxPlayer[] = [];
  for (const team of d.boxscore?.players ?? []) {
    for (const group of team.statistics ?? []) {
      const labels = group.labels ?? group.names ?? group.keys ?? [];
      for (const row of group.athletes ?? []) {
        if (!row.athlete?.displayName || row.didNotPlay) continue;
        const all = labels.flatMap((label, i) => {
          const value = row.stats?.[i];
          return value === undefined || value === null || value === "" ? [] : [{ label, value: String(value) }];
        });
        const preferred = WANTED[league];
        const stats = preferred.flatMap((key) => {
          const found = all.find((s) => s.label === key && !players.some((p) => p.id === row.athlete?.id && p.stats.some((x) => x.label === key)));
          return found ? [found] : [];
        }).slice(0, 4);
        const selected = stats.length ? stats : all.slice(0, 4);
        if (!selected.length) continue;
        players.push({
          id: row.athlete.id ?? `${row.athlete.displayName}-${players.length}`,
          name: row.athlete.displayName,
          team: team.team?.abbreviation ?? "",
          position: row.athlete.position?.abbreviation ?? "",
          stats: selected,
        });
      }
    }
  }
  const rawState = comp.status?.type?.state;
  return {
    id: eventId,
    state: rawState === "in" || rawState === "post" ? rawState : "pre",
    detail: comp.status?.type?.detail ?? comp.status?.type?.shortDetail ?? "",
    homeScore: score("home"),
    awayScore: score("away"),
    players,
    updatedAt: new Date().toISOString(),
  };
}

/** Final box values per player name, keyed by "LABEL" and "group:LABEL" (e.g. "passing:YDS"). */
export async function loadBoxValues(league: LeagueId, eventId: string): Promise<Map<string, Record<string, number>>> {
  const out = new Map<string, Record<string, number>>();
  const d = await espn<Summary & { boxscore?: { players?: { statistics?: { name?: string }[] }[] } }>(league, `summary?event=${eventId}`, 10 * 60_000);
  for (const team of d?.boxscore?.players ?? []) {
    for (const group of (team.statistics ?? []) as (NonNullable<NonNullable<NonNullable<Summary["boxscore"]>["players"]>[number]["statistics"]>[number] & { name?: string })[]) {
      const labels = group.labels ?? group.names ?? [];
      for (const row of group.athletes ?? []) {
        const name = row.athlete?.displayName;
        if (!name || row.didNotPlay) continue;
        const rec = out.get(name) ?? {};
        labels.forEach((label, i) => {
          const n = Number(String(row.stats?.[i] ?? "").split("/")[0]);
          if (!Number.isFinite(n)) return;
          if (group.name) rec[`${group.name}:${label}`] = n;
          if (rec[label] === undefined) rec[label] = n;
        });
        out.set(name, rec);
      }
    }
  }
  return out;
}

const BOX_KEYS: Record<string, string[][]> = {
  player_points: [["PTS"], ["G", "A"]],
  player_rebounds: [["REB"]],
  player_assists: [["AST"], ["A"]],
  player_steals: [["STL"]],
  player_blocks: [["BLK"]],
  player_goals: [["G"]],
  player_shots_on_goal: [["SOG"], ["S"]],
  player_pass_yds: [["passing:YDS"]],
  player_rush_yds: [["rushing:YDS"]],
  player_reception_yds: [["receiving:YDS"]],
  player_receptions: [["receiving:REC"]],
  player_strikeouts: [["pitching:K"], ["K"]],
  player_hits: [["batting:H"], ["H"]],
  player_rbis: [["batting:RBI"], ["RBI"]],
  player_shots: [["SH"], ["TSH"]],
  player_shots_on_target: [["ST"], ["SOT"]],
};
/** Actual final stat for a market, or null when the box score doesn't carry it. */
export function boxStat(rec: Record<string, number> | undefined, marketKey: string): number | null {
  if (!rec) return null;
  for (const keys of BOX_KEYS[marketKey] ?? []) {
    if (keys.every((k) => rec[k] !== undefined)) return keys.reduce((t, k) => t + (rec[k] ?? 0), 0);
  }
  return null;
}

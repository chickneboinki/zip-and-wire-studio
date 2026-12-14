import type { Game, GameStatus } from "./sports";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function matchingGame(games: Game[], prop: { home: string; away: string }): Game | undefined {
  return games.find((g) => norm(g.home.name) === norm(prop.home) && norm(g.away.name) === norm(prop.away));
}
export function activeProp(state: GameStatus["state"] | undefined, liveOnly = false): boolean {
  return state !== "post" && (!liveOnly || state === "in");
}
export function propProgress(actual: number | null, line: number, side: "Over" | "Under" | "Milestone"): string {
  if (actual === null) return "Live stat unavailable";
  if (side === "Under") return actual < line ? `${actual} / ${line} · Under so far (not settled)` : `${actual} / ${line} · At or above line`;
  const reached = side === "Milestone" ? actual >= line : actual > line;
  return reached ? `${actual} / ${line} · Target reached (not settled)` : `${actual} / ${line} · ${Math.max(0, line - actual).toFixed(1)} to target`;
}
export function historyComplete(history: unknown): boolean {
  return Array.isArray(history) && history.length > 0;
}

const BOX_KEYS: Record<string, string[][]> = {
  player_points: [["PTS"], ["G", "A"]],
  player_threes: [["3PT"], ["3PM"]],
  player_rebounds: [["REB"]],
  player_assists: [["AST"], ["A"]],
  player_steals: [["STL"]],
  player_blocks: [["BLK"]],
  player_goals: [["G"]],
  player_shots_on_goal: [["SOG"], ["S"]],
  player_pass_yds: [["passing:YDS"]],
  player_pass_tds: [["passing:TD"]],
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
  if (!rec || /quarter|period/i.test(marketKey)) return null;
  for (const keys of BOX_KEYS[marketKey] ?? []) {
    if (keys.every((k) => rec[k] !== undefined)) return keys.reduce((t, k) => t + (rec[k] ?? 0), 0);
  }
  return null;
}

/** Final grade of a prop from the actual stat; null when the stat is unknown. */
export function gradeProp(actual: number | null, line: number): { actual: number; outcome: "over" | "under" | "push" } | null {
  if (actual === null) return null;
  return { actual, outcome: actual > line ? "over" : actual < line ? "under" : "push" };
}

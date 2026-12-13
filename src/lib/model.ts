// Edgeline's own models: win chance for games, and matchup / streak / score for player props.
// Pure functions only — no fetching — so they can be tested and run on server or client.
import { expectedValue, noVig } from "./odds-math";
import { hitRate, type Side } from "./props-math";
import type { BookLine } from "./sports";

export type TeamRow = {
  name: string;
  abbr: string;
  record: string;
  /** Last-10 wins and games played. */
  l10W: number;
  l10N: number;
  /** Last-10 average points scored / allowed. */
  ppg: number;
  papg: number;
  /** Last-10 point margins and combined game totals, most recent first. */
  margins: number[];
  totals: number[];
  /** 1 = allows the fewest points (toughest defense). */
  defRank: number;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function findTeam(table: TeamRow[], name: string): TeamRow | undefined {
  const n = norm(name);
  return table.find((t) => norm(t.name) === n) ?? table.find((t) => norm(t.name).includes(n) || n.includes(norm(t.name)));
}

/** Consensus no-vig win chance from every book's money line (0–1). */
export function marketWinProb(lines: BookLine[]): { home: number; away: number; draw?: number } | null {
  let h = 0, a = 0, d = 0, n = 0;
  for (const l of lines) {
    if (!l.ml) continue;
    const prices = l.ml.draw !== undefined ? [l.ml.home, l.ml.away, l.ml.draw] : [l.ml.home, l.ml.away];
    const { fair } = noVig(prices);
    h += fair[0] ?? 0; a += fair[1] ?? 0; d += fair[2] ?? 0; n++;
  }
  if (n === 0) return null;
  return d > 0 ? { home: h / n, away: a / n, draw: d / n } : { home: h / n, away: a / n };
}

const HOME_EDGE: Record<string, number> = { nba: 2.5, ncaab: 3, nfl: 1.5, ncaaf: 2.5, nhl: 0.15, mlb: 0.15, soccer: 0.3 };
const SCALE: Record<string, number> = { nba: 11, ncaab: 10, nfl: 12, ncaaf: 14, nhl: 1.4, mlb: 2.4, soccer: 1.2 };

/** Win chance from recent form: last-10 net margin of each side plus home edge (logistic). */
export function formWinProb(league: string, home: TeamRow, away: TeamRow): number {
  const diff = home.ppg - home.papg - (away.ppg - away.papg) + (HOME_EDGE[league] ?? 0);
  return 1 / (1 + Math.exp(-diff / (SCALE[league] ?? 10)));
}

/** Edgeline win chance: 70% market consensus, 30% recent form. Falls back to whichever exists. */
export function modelWinProb(market: number | null, form: number | null): number | null {
  if (market !== null && form !== null) return 0.7 * market + 0.3 * form;
  return market ?? form;
}

/** % of games where margin + spread point > 0 (covered). */
export function coverRate(margins: number[], point: number): number | null {
  if (margins.length === 0) return null;
  return Math.round((margins.filter((m) => m + point > 0).length / margins.length) * 100);
}

/** % of games whose combined total went over the line. */
export function overRate(totals: number[], line: number): number | null {
  if (totals.length === 0) return null;
  return Math.round((totals.filter((t) => t > line).length / totals.length) * 100);
}

// ---------- player props ----------
export type Heat = "hot" | "cold" | "neutral";
export type Grade = "favorable" | "tough" | "neutral";

/** Consecutive most-recent games that hit the side. */
export function hitStreak(values: number[], line: number, side: Side): number {
  let n = 0;
  for (const v of values) { if (side === "Over" ? v > line : v < line) n++; else break; }
  return n;
}

/** Hot: hit 4+ of last 5 or 4 straight. Cold: hit 1 or fewer of last 5. Needs 5 games. */
export function heat(values: number[], line: number, side: Side): Heat {
  if (values.length < 5) return "neutral";
  const l5 = hitRate(values, line, side, 5) ?? 0;
  if (l5 >= 80 || hitStreak(values, line, side) >= 4) return "hot";
  if (l5 <= 20) return "cold";
  return "neutral";
}

/** Opponent defense rank (1 = toughest) → matchup grade for this side. Bottom third favours overs. */
export function matchupGrade(defRank: number, teams: number, side: Side): Grade {
  if (!defRank || teams < 3) return "neutral";
  const third = teams / 3;
  const soft = defRank > teams - third, hard = defRank <= third;
  if (!soft && !hard) return "neutral";
  return (side === "Over") === soft ? "favorable" : "tough";
}

export type PropModel = { prob: number; ev: number | null; score: number };
/** Edgeline prop model: recent hit rates (L5/L10/L20) blended 50/50 with the books' no-vig price, ±4% for matchup. */
export function propModel(o: { values: number[]; line: number; side: Side; price?: number; other?: number; grade: Grade }): PropModel | null {
  const r = (n: number) => hitRate(o.values, o.line, o.side, n);
  const l5 = r(5), l10 = r(10), l20 = r(20);
  if (l10 === null) return null;
  const hist = (0.3 * (l5 ?? l10) + 0.5 * l10 + 0.2 * (l20 ?? l10)) / 100;
  const market = o.price !== undefined && o.other !== undefined ? (noVig([o.price, o.other]).fair[0] ?? null) : null;
  let prob = market !== null ? 0.5 * market + 0.5 * hist : hist;
  prob += o.grade === "favorable" ? 0.04 : o.grade === "tough" ? -0.04 : 0;
  prob = Math.min(0.97, Math.max(0.03, prob));
  return { prob, ev: o.price !== undefined ? expectedValue(prob, o.price) : null, score: Math.round(prob * 100) };
}

// Pure helpers for player-prop hit rates and team trends.
export type Side = "Over" | "Under";

/** % of games (most recent first) that cleared the line on the given side. Null when no games. */
export function hitRate(values: number[], line: number, side: Side, n?: number): number | null {
  const s = n ? values.slice(0, n) : values;
  if (s.length === 0) return null;
  const hits = s.filter((v) => (side === "Over" ? v > line : v < line)).length;
  return Math.round((hits / s.length) * 100);
}

/** Parse ESPN stat cells like "4-7" (made-attempted) or "25". */
export function statValue(cell: string | undefined): number {
  if (!cell) return 0;
  const n = parseFloat(cell.split("-")[0] ?? "0");
  return Number.isFinite(n) ? n : 0;
}

/** Share of the last n games where the player reached a one-way milestone (value >= target). */
export function milestoneRate(values: number[], target: number, n?: number): number | null {
  const s = n ? values.slice(0, n) : values;
  if (s.length === 0) return null;
  return Math.round((s.filter((v) => v >= target).length / s.length) * 100);
}

/** Milestone shown by default: FanDuel's alt rung nearest the main line, else the line rounded up. */
export function suggestedMilestone(line: number, alts: { line: number; price: number }[] = []): { line: number; price?: number } {
  if (alts.length) return alts.reduce((a, b) => (Math.abs(b.line - line) < Math.abs(a.line - line) ? b : a));
  return { line: Math.ceil(line) };
}

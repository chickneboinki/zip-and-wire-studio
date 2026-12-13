// Combines a live prop, the player's game log and the league team table into Edgeline's read on it.
import { findTeam, heat, hitStreak, matchupGrade, propModel, type Grade, type Heat, type PropModel, type TeamRow } from "./model";
import { hitRate, type Side } from "./props-math";

type PropLike = { line: number; home: string; away: string; books: { book: string; over?: number; under?: number }[] };
type LogLike = { team: string; games: { opp: string; value: number }[] } | null | undefined;

export type Insight = {
  rates: { l5: number | null; l10: number | null; l20: number | null; vsOpp: number | null };
  vsOppN: number;
  heat: Heat;
  streak: number;
  grade: Grade;
  opp?: TeamRow;
  teams: number;
  model: PropModel | null;
  quote?: { price: number; book: string };
};

/** Best price for a side among the chosen books (all books when none chosen). */
export function bestQuote(p: PropLike, side: Side, books: string[]) {
  let q: { price: number; book: string } | undefined;
  for (const b of p.books) {
    if (books.length && !books.includes(b.book)) continue;
    const price = side === "Over" ? b.over : b.under;
    if (price !== undefined && (!q || price > q.price)) q = { price, book: b.book };
  }
  return q;
}

export function insight(p: PropLike, side: Side, log: LogLike, table: TeamRow[], books: string[] = []): Insight {
  const values = log?.games.map((g) => g.value) ?? [];
  const h = findTeam(table, p.home), a = findTeam(table, p.away);
  const opp = log?.team ? (h?.abbr === log.team ? a : a?.abbr === log.team ? h : undefined) : undefined;
  const grade = opp ? matchupGrade(opp.defRank, table.length, side) : "neutral";
  const vs = opp ? (log?.games ?? []).filter((g) => g.opp === opp.abbr).map((g) => g.value) : [];
  const quote = bestQuote(p, side, books);
  const other = bestQuote(p, side === "Over" ? "Under" : "Over", books);
  return {
    rates: { l5: hitRate(values, p.line, side, 5), l10: hitRate(values, p.line, side, 10), l20: hitRate(values, p.line, side, 20), vsOpp: hitRate(vs, p.line, side) },
    vsOppN: vs.length,
    heat: heat(values, p.line, side),
    streak: hitStreak(values, p.line, side),
    grade, teams: table.length,
    ...(opp ? { opp } : {}),
    model: propModel({ values, line: p.line, side, grade, ...(quote ? { price: quote.price } : {}), ...(other ? { other: other.price } : {}) }),
    ...(quote ? { quote } : {}),
  };
}

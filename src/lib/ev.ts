import { expectedValue, kelly, noVig, probToAmerican } from "./odds-math";
import type { Game } from "./sports";

export type EvBet = {
  id: string;
  gameId: string;
  league: string;
  market: string;
  selection: string;
  matchup: string;
  commence: string;
  book: string;
  price: number;
  fairPrice: number;
  vig: number;
  ev: number;
  kelly: number;
  books: number;
  allPrices: { book: string; price: number }[];
};

type Side = { label: string; get: (l: Game["lines"][number]) => number | undefined };

/** Finds +EV bets by comparing each book's price to the no-vig consensus across all books. */
export function findEvBets(games: Game[], minEv = 0): EvBet[] {
  const out: EvBet[] = [];
  for (const g of games) {
    const matchup = `${g.away.abbr} @ ${g.home.abbr}`;
    const markets: { market: string; sides: Side[] }[] = [
      { market: "Money Line", sides: [
        { label: g.home.abbr, get: (l) => l.ml?.home },
        { label: g.away.abbr, get: (l) => l.ml?.away },
        ...(g.lines.some((l) => l.ml?.draw !== undefined) ? [{ label: "Draw", get: (l: Game["lines"][number]) => l.ml?.draw }] : []),
      ] },
      { market: "Spread", sides: [
        { label: `${g.home.abbr} ${fmtPt(g.lines[0]?.spread?.home.point)}`, get: (l) => l.spread?.home.price },
        { label: `${g.away.abbr} ${fmtPt(g.lines[0]?.spread?.away.point)}`, get: (l) => l.spread?.away.price },
      ] },
      { market: "Total O/U", sides: [
        { label: `Over ${g.lines[0]?.total?.over.point ?? ""}`, get: (l) => l.total?.over.price },
        { label: `Under ${g.lines[0]?.total?.under.point ?? ""}`, get: (l) => l.total?.under.price },
      ] },
    ];
    for (const m of markets) {
      const complete = g.lines.filter((l) => m.sides.every((s) => s.get(l) !== undefined));
      if (complete.length < 2) continue;
      const fairs = complete.map((l) => noVig(m.sides.map((s) => s.get(l) ?? 0)));
      m.sides.forEach((side, si) => {
        const fair = fairs.reduce((a, f) => a + (f.fair[si] ?? 0), 0) / fairs.length;
        const allPrices = complete.map((l) => ({ book: l.book, price: side.get(l) ?? 0 }));
        const top = allPrices.reduce((a, b) => (b.price > a.price ? b : a));
        const ev = expectedValue(fair, top.price);
        if (ev <= minEv) return;
        const bookIdx = complete.findIndex((l) => l.book === top.book);
        out.push({
          id: `${g.id}-${m.market}-${si}`,
          gameId: g.id, league: g.league, market: m.market, selection: side.label, matchup, commence: g.commence,
          book: top.book, price: top.price, fairPrice: probToAmerican(fair),
          vig: fairs[bookIdx]?.vig ?? 0, ev, kelly: kelly(fair, top.price), books: complete.length, allPrices,
        });
      });
    }
  }
  return out.sort((a, b) => b.ev - a.ev);
}

const fmtPt = (p?: number) => (p === undefined ? "" : p > 0 ? `+${p}` : `${p}`);

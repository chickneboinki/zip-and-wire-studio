// Collapses a player's ladder of lines (Points 5/10/15/20…) into one card: the main line, with the rest as milestone rungs.
type P = { player: string; marketKey: string; home: string; line: number; books: { over?: number; under?: number }[]; alts?: { line: number; price: number }[] };

const prob = (a: number) => (a < 0 ? -a / (-a + 100) : 100 / (a + 100));

export function groupProps<T extends P>(props: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const p of props) {
    const k = `${p.player.toLowerCase()}|${p.marketKey}|${p.home.toLowerCase()}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
  }
  const out: T[] = [];
  for (const list of groups.values()) {
    if (list.length === 1) { out.push(list[0]!); continue; }
    const two = list.filter((p) => p.books.some((b) => b.over !== undefined && b.under !== undefined));
    const pool = two.length ? two : list;
    // Main line = the one priced closest to a coin flip.
    const dist = (p: T) => { const o = p.books.find((b) => b.over !== undefined)?.over; return o === undefined ? 1 : Math.abs(prob(o) - 0.5); };
    const main = pool.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    const rungs = new Map<number, number>();
    for (const r of main.alts ?? []) rungs.set(r.line, r.price);
    for (const p of list) {
      if (p === main) continue;
      const o = p.books.find((b) => b.over !== undefined)?.over;
      if (o !== undefined && !rungs.has(p.line)) rungs.set(p.line, o);
    }
    out.push({ ...main, alts: [...rungs].map(([line, price]) => ({ line, price })).sort((a, b) => a.line - b.line) });
  }
  return out;
}

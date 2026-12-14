// Pure, credit-free betting engine: reads a plain-English ask and picks legs from the candidate pool.
import type { LeagueId } from "./sports";

export type Kind = "prop" | "milestone" | "moneyline" | "spread" | "total";
export type EngineLeg = { id: string; league: string; kind: Kind; label: string; detail: string; price: number; prob: number; l5?: number | null; l10?: number | null; market?: string; player?: string; side?: "Over" | "Under"; flags?: string[] };

export type AskSpec = {
  leagues: LeagueId[] | null;
  kinds: Set<Kind>;
  /** Kinds that must appear at least once ("for sure gamelines"). */
  required: Kind[];
  legs: number | null;
  minHit: number | null;
  side: "Over" | "Under" | null;
  /** Markets where over/under is still allowed despite "no over/under" (e.g. "unless shots on goal"). */
  ouExceptions: string[];
  markets: string[];
  names: string[];
  avoid: string[];
  risky: boolean;
  live: boolean;
};

const LEAGUE_WORDS: [RegExp, LeagueId][] = [
  [/\bnba\b|basketball/i, "nba"], [/\bnfl\b|football(?! club)/i, "nfl"], [/\bnhl\b|hockey/i, "nhl"], [/\bmlb\b|baseball/i, "mlb"],
  [/\bcfb\b|ncaaf|college football/i, "ncaaf"], [/ncaab|college basketball|cbb\b/i, "ncaab"], [/soccer|premier league|\bepl\b|mls\b/i, "soccer"],
];
const MARKET_WORDS: [RegExp, string][] = [
  [/\bpoints?\b|\bpts\b/i, "point"], [/threes?|3pt|3-pointers?|three pointers?/i, "three"], [/rebounds?|\brebs?\b/i, "rebound"], [/assists?|\bast\b/i, "assist"],
  [/shots? on goal|\bsog\b/i, "shots on goal"], [/\bgoals?\b(?! line)/i, "goal"], [/pass(ing)? ?(yds|yards)/i, "pass"], [/rush(ing)? ?(yds|yards)/i, "rush"],
  [/rec(eiving)? ?(yds|yards)|receptions?/i, "rec"], [/strikeouts?|\bks\b/i, "strikeout"], [/\bhits\b/i, "hit"], [/steals?/i, "steal"], [/blocks?/i, "block"],
];
const NUM_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

export function parseAsk(ask: string, live = false): AskSpec {
  const a = ask.toLowerCase().replace(/[’']/g, "");
  const leagues = LEAGUE_WORDS.filter(([r]) => r.test(a)).map(([, l]) => l);
  const noOU = /no (over|o\/u|over\s*(\/|or|and)\s*unders?)|not? (any )?over\s*(\/|or|and)\s*unders?|without over|no (straight|regular) (lines|props)/.test(a);
  const noMs = /no milestones?|no alts?/.test(a);
  const noMl = /no (money ?lines?|mls?|game ?lines)|props? only|only (player )?props|all player props/.test(a);
  const gameLines = /game ?lines?|money ?lines?|\bmls?\b|to win|winners?/.test(a) && !noMl;
  const spreadsWanted = /spreads?|\bats\b/.test(a) && !/no spreads?/.test(a);
  const totalsWanted = /(game )?totals?|(over|under)s? on (the )?game|team totals?/.test(a) && !/no totals?/.test(a);
  const msWanted = /milestones?|alts?\b|\d+\+/.test(a) && !noMs;
  const propsWanted = /player props?|\bprops?\b/.test(a);
  const onlyMs = /only milestones?|milestones? only|all milestones?|just milestones?/.test(a) || (msWanted && noOU && !gameLines && !spreadsWanted && !totalsWanted);

  let kinds: Set<Kind>;
  if (onlyMs) kinds = new Set(["milestone"]);
  else {
    const mentioned = new Set<Kind>();
    if (gameLines) mentioned.add("moneyline");
    if (spreadsWanted) mentioned.add("spread");
    if (totalsWanted) mentioned.add("total");
    if (msWanted) mentioned.add("milestone");
    if (propsWanted) { mentioned.add("milestone"); mentioned.add("prop"); }
    kinds = mentioned.size ? mentioned : new Set<Kind>(["moneyline", "prop", "milestone", "spread", "total"]);
  }
  if (noOU) { kinds.delete("prop"); kinds.delete("total"); }
  if (noMs) kinds.delete("milestone");
  if (noMl) { kinds.delete("moneyline"); kinds.delete("spread"); }
  if (kinds.size === 0) kinds.add("milestone");

  const required: Kind[] = [];
  if (gameLines && /(for sure|definitely|must|need|include|with|and) (some |a |the )?(game ?lines?|money ?lines?|mls?)|game ?lines? (for sure|too|as well|aswell)/.test(a)) required.push("moneyline");
  if (gameLines && kinds.size > 1 && !required.length) required.push("moneyline");

  const ouExceptions: string[] = [];
  const unless = /(unless|except|but|besides)\s+(?:its |it is |for |on )?([a-z ]{3,30})/.exec(a);
  if (noOU && unless) for (const [r, m] of MARKET_WORDS) if (r.test(unless[2] ?? "")) ouExceptions.push(m);
  if (ouExceptions.length) kinds.add("prop");

  const legWord = /\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]*(leg|pick|team|man|bet|selection)s?\b/.exec(a);
  const legs = legWord ? Math.min(25, Math.max(1, Number(legWord[1]) || NUM_WORDS[legWord[1] ?? ""] || 0)) || null : null;
  const pct = /(\d{2,3})\s*%/.exec(a);
  const minHit = pct ? Math.min(100, Number(pct[1])) : /perfect|100 ?percent|every game|never missed|5\/5|10\/10/.test(a) ? 100 : /lock|for sure|safe|high (chance|prob|hit)|likely|confident/.test(a) ? 80 : null;
  const side = /only unders?|unders? only|all unders?|just unders?/.test(a) ? "Under" : /only overs?|overs? only|all overs?/.test(a) ? "Over" : null;
  const markets = MARKET_WORDS.filter(([r]) => r.test(a.replace(/(unless|except|but|besides)\s+[a-z ]{3,30}/, ""))).map(([, m]) => m);
  const quoted = [...ask.matchAll(/"([^"]{2,40})"/g)].map((m) => m[1]!.toLowerCase());
  const avoid = [...a.matchAll(/(?:no|not|avoid|without|exclude|fade)\s+([a-z]{3,}(?: [a-z]{3,})?)/g)].map((m) => m[1]!).filter((w) => !/^(over|under|money|milestone|alt|prop|spread|total|game|live|ml|o\/u|straight|regular)/.test(w));
  return { leagues: leagues.length ? leagues : null, kinds, required, legs, minHit, side, ouExceptions, markets, names: quoted, avoid, risky: /risky|long ?shot|lotto|big payout|huge/.test(a), live: live || /\blive\b|in[- ]?play|right now|currently|in progress/.test(a) };
}

/** Whether a leg satisfies the parsed ask's hard rules. */
export function fits(c: EngineLeg, s: AskSpec): boolean {
  const text = `${c.label} ${c.detail} ${c.market ?? ""}`.toLowerCase();
  if (c.kind === "prop" && !s.kinds.has("prop")) return false;
  if (c.kind === "prop" && s.ouExceptions.length && !s.ouExceptions.some((m) => text.includes(m))) return false;
  if (c.kind !== "prop" && !s.kinds.has(c.kind)) return false;
  if (s.side && c.kind === "prop" && c.side !== s.side) return false;
  if (s.markets.length && (c.kind === "prop" || c.kind === "milestone") && !s.markets.some((m) => text.includes(m))) return false;
  if (s.minHit !== null && (c.kind === "prop" || c.kind === "milestone") && c.l5 != null && c.l5 < s.minHit) return false;
  if (s.avoid.some((w) => text.includes(w))) return false;
  return true;
}

const dec = (p: number) => (p > 0 ? 1 + p / 100 : 1 + 100 / -p);
const groupOf = (c: EngineLeg) => (c.player ? `${c.player}|${c.market}` : c.detail + (c.kind === "total" ? "|t" : "|g"));

/** Ranking score: hit chance first, then consistency and value. */
export function score(c: EngineLeg, s: AskSpec): number {
  let v = c.prob;
  if (c.l5 != null && c.l10 != null) v += 0.05 * ((c.l5 + c.l10) / 200);
  if (c.l5 === 100 && c.l10 != null && c.l10 >= 90) v += 0.03;
  if (c.flags?.includes("questionable")) v -= 0.12;
  if (c.flags?.includes("no-log")) v -= 0.05;
  if (s.risky) v += 0.02 * Math.log(dec(c.price));
  if (s.names.some((n) => `${c.label} ${c.detail}`.toLowerCase().includes(n))) v += 1;
  return v;
}

/** Picks legs honoring kinds, required kinds, leg count and target odds; one leg per player+stat and per game line. */
export function pickLegs(pool: EngineLeg[], s: AskSpec, target: number | null): EngineLeg[] {
  const ranked = pool.filter((c) => fits(c, s)).sort((a, b) => score(b, s) - score(a, s));
  const out: EngineLeg[] = [];
  const used = new Set<string>();
  const perGame = new Map<string, number>();
  const take = (c: EngineLeg) => { out.push(c); used.add(groupOf(c)); perGame.set(c.detail, (perGame.get(c.detail) ?? 0) + 1); };
  const ok = (c: EngineLeg) => !used.has(groupOf(c)) && !out.includes(c) && (perGame.get(c.detail) ?? 0) < (s.legs && s.legs > 6 ? 4 : 3);
  for (const k of s.required) { const c = ranked.find((x) => x.kind === k && ok(x)); if (c) take(c); }
  const goal = target ? 1 + target / 100 : null;
  const max = s.legs ?? 25;
  const total = () => out.reduce((t, c) => t * dec(c.price), 1);
  for (const c of ranked) {
    if (out.length >= max) break;
    if (!s.legs && (goal ? total() >= goal : out.length >= 4)) break;
    if (ok(c)) take(c);
  }
  // Exact leg count plus a target: swap the shortest-priced legs for longer ones of near-equal chance until odds reach the target.
  if (s.legs && goal) {
    for (let i = 0; i < 40 && total() < goal; i++) {
      const weakest = [...out].filter((c) => !s.required.includes(c.kind) || out.filter((o) => o.kind === c.kind).length > 1).sort((a, b) => dec(a.price) - dec(b.price))[0];
      if (!weakest) break;
      out.splice(out.indexOf(weakest), 1); used.delete(groupOf(weakest)); perGame.set(weakest.detail, (perGame.get(weakest.detail) ?? 1) - 1);
      const sub = ranked.find((c) => ok(c) && dec(c.price) > dec(weakest.price) && c !== weakest);
      if (!sub) { take(weakest); break; }
      take(sub);
    }
  }
  return out;
}

/** Share of regulation left from period/clock (0–1). */
export function remainingShare(league: string, period: number | undefined, clock: string | undefined): number {
  const cfg: Record<string, [number, number]> = { nba: [4, 12], ncaab: [2, 20], nfl: [4, 15], ncaaf: [4, 15], nhl: [3, 20], soccer: [2, 45], mlb: [9, 1] };
  const [periods, mins] = cfg[league] ?? [4, 15];
  if (!period) return 1;
  if (period > periods) return 0.05;
  const [m, sec] = (clock ?? "0:00").split(":").map(Number);
  const left = league === "mlb" ? 0.5 : (m || 0) + (sec || 0) / 60;
  return Math.max(0, Math.min(1, ((periods - period) * mins + left) / (periods * mins)));
}

/** P(X >= k) for Poisson mean lambda. */
export function poissonAtLeast(lambda: number, k: number): number {
  if (k <= 0) return 1;
  if (lambda <= 0) return 0;
  let term = Math.exp(-lambda), cdf = term;
  for (let i = 1; i < k; i++) { term *= lambda / i; cdf += term; }
  return Math.max(0, Math.min(1, 1 - cdf));
}

/** Live chance a stat ends at or above `need` more, from per-game average and share of game left. */
export function liveStatChance(avg: number, share: number, need: number): number {
  return poissonAtLeast(avg * share, Math.ceil(need));
}

/** Live win chance for the leader from lead size and time left (normal approx on remaining scoring). */
export function liveWinChance(league: string, lead: number, share: number): number {
  const sd: Record<string, number> = { nba: 13, ncaab: 11, nfl: 13, ncaaf: 15, nhl: 1.6, soccer: 1.4, mlb: 3.5 };
  const sigma = (sd[league] ?? 10) * Math.sqrt(Math.max(share, 0.01));
  const z = lead / sigma;
  return Math.max(0.01, Math.min(0.995, 0.5 * (1 + erf(z / Math.SQRT2))));
}
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

/** Plain-English summary of how the ask was read and why the legs were chosen. */
export function explain(s: AskSpec, legs: EngineLeg[], target: number | null): string {
  const kinds = [...s.kinds].map((k) => ({ prop: "over/unders", milestone: "milestones", moneyline: "moneylines", spread: "spreads", total: "game totals" })[k]).join(", ");
  const avgL5 = legs.filter((l) => l.l5 != null);
  const parts = [`Read your ask as: ${s.leagues?.map((l) => l.toUpperCase()).join("/") ?? "selected sports"}, ${kinds}${s.ouExceptions.length ? ` (over/under only for ${s.ouExceptions.join(", ")})` : ""}${s.legs ? `, ${s.legs} legs` : ""}${s.minHit ? `, ${s.minHit}%+ L5 hit rate` : ""}${target ? `, target +${target}` : ""}.`];
  if (avgL5.length) parts.push(`Player legs average ${Math.round(avgL5.reduce((t, l) => t + (l.l5 ?? 0), 0) / avgL5.length)}% over the last 5 games, ranked by hit chance from real ESPN logs and FanDuel prices.`);
  if (legs.some((l) => l.kind === "moneyline")) parts.push("Moneylines are the strongest favorites by model and market win chance.");
  if (s.legs && legs.length < s.legs) parts.push(`Only ${legs.length} legs met every rule.`);
  if (legs.some((l) => l.flags?.includes("questionable"))) parts.push("A questionable player is included; check status before betting.");
  parts.push("Chances are estimates, not guarantees.");
  return parts.join(" ");
}

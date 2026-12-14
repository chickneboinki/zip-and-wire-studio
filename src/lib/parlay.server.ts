// Builds parlay candidates from real games/props, then the credit-free engine (parlay-engine.ts) picks legs.
import { loadGames } from "./odds.server";
import { loadPlayerLog, loadProps, loadInjuries, withModel } from "./stats.server";
import { hitRate, milestoneRate } from "./props-math";
import { impliedProb } from "./odds-math";
import { parlayAmerican, parlayChance, parlayPayout, type ParlayLeg } from "./parlay";
import type { LeagueId } from "./sports";

import { loadParlayContext } from "./parlay-context.server";
import { playerKey, unavailablePlayer } from "./parlay-context";

const PROPS_PER_LEAGUE = 60;
type ContextLeg = ParlayLeg & EngineLeg & { context?: string; playerContext?: string };


import { espnGames } from "./odds.server";
import { matchingGame, boxStat } from "./live-props";
import { loadBoxValues } from "./live.server";
import { parseAsk, pickLegs, explain, remainingShare, liveStatChance, liveWinChance, type EngineLeg } from "./parlay-engine";

async function candidates(leagues: LeagueId[], day: string): Promise<ContextLeg[]> {
  const out: ContextLeg[] = [];
  await Promise.all(leagues.map(async (league) => {
    const [g, p, injuries] = await Promise.all([loadGames(league, day).then((games) => withModel(league, games)).catch(() => null), loadProps(league, day).catch(() => null), loadInjuries(league).catch(() => [])]);
    const context = await loadParlayContext(league, day, g?.live ? g.games : []).catch(() => new Map<string, string>());
    const gameContext = (away: string, home: string) => {
      const relevant = injuries.filter((i) => [playerKey(away), playerKey(home)].includes(playerKey(i.team)));
      const injuryText = relevant.length ? relevant.map((i) => `${i.player} (${i.position}) ${i.status}; ${i.detail}; return ${i.returnDate || "unknown"}`).slice(0, 24).join("; ") : "No matching team injuries returned; completeness/health unverified.";
      return `${context.get(`${away}|${home}`) ?? "Matchup/weather data unavailable"}\nCurrent ESPN injury report: ${injuryText}`;
    };
    for (const game of g?.games ?? []) {
      if (game.status?.state !== "pre" || Date.parse(game.commence) <= Date.now()) continue;
      const ml = game.lines.find((l) => l.ml)?.ml;
      if (!ml) continue;
      for (const side of ["home", "away"] as const) {
        const team = game[side];
        const prob = game.model?.[side] ?? impliedProb(ml[side]);
        out.push({ id: `ml:${game.id}:${side}`, league, kind: "moneyline", label: `${team.name} ML`, detail: `${game.away.abbr} @ ${game.home.abbr}`, price: ml[side], prob, context: gameContext(game.away.name, game.home.name) });
      }
      const sp = game.lines.find((l) => l.spread)?.spread;
      if (sp) for (const side of ["home", "away"] as const) {
        const other = side === "home" ? "away" : "home";
        const q = impliedProb(sp[side].price), r = impliedProb(sp[other].price);
        out.push({ id: `sp:${game.id}:${side}`, league, kind: "spread", label: `${game[side].name} ${sp[side].point !== undefined && sp[side].point! > 0 ? "+" : ""}${sp[side].point ?? ""}`, detail: `${game.away.abbr} @ ${game.home.abbr}`, price: sp[side].price, prob: q / (q + r) });
      }
      const tot = game.lines.find((l) => l.total)?.total;
      if (tot) for (const side of ["over", "under"] as const) {
        const q = impliedProb(tot[side].price), r = impliedProb(tot[side === "over" ? "under" : "over"].price);
        out.push({ id: `tt:${game.id}:${side}`, league, kind: "total", side: side === "over" ? "Over" : "Under", label: `${side === "over" ? "Over" : "Under"} ${tot[side].point ?? ""} total`, detail: `${game.away.abbr} @ ${game.home.abbr}`, price: tot[side].price, prob: q / (q + r) });
      }
    }
    const board = await espnGames(league, day).catch(() => null);
    const open = (p?.props ?? []).filter((x) => !x.result && !x.projection && matchingGame(board ?? [], x)?.status?.state === "pre" && Date.parse(x.commence) > Date.now());
    const props = [...open.filter((x) => x.alts?.length), ...open.filter((x) => !x.alts?.length)].slice(0, PROPS_PER_LEAGUE);
    // Three player lookups at a time to keep ESPN requests within the worker's connection budget.
    for (let offset = 0; offset < props.length; offset += 3) await Promise.all(props.slice(offset, offset + 3).map(async (x) => {
      const injury = injuries.find((i) => playerKey(i.player) === playerKey(x.player));
      if (injury && unavailablePlayer(injury.status)) return;
      const flags = injury ? ["questionable"] : [];
      const meta = { player: x.player, market: x.market.toLowerCase() };
      const log = x.history?.length ? { games: x.history } : await loadPlayerLog(x.league, x.player, x.marketKey).catch(() => null);
      const vals = (log?.games ?? []).map((v) => v.value);
      const history = (log?.games ?? []).slice(0, 10).map((v) => `${v.date.slice(0, 10)} vs ${v.opp}: ${v.value}`).join("; ");
      const playerContext = `${x.player} (${x.market}) · Player team: ${x.team || (log && "team" in log ? log.team : "unknown")}; injury: ${injury ? `${injury.status}, ${injury.detail}, reported return ${injury.returnDate || "unknown"}` : "not listed on available report (not proof of health)"}; recent dated stats: ${history || "unavailable"}. Gaps alone do not prove an injury return.`;
      if (vals.length < 5) {
        // No usable game log (ESPN miss or rate limit): still offer FanDuel milestones priced by the book alone.
        for (const a of (x.alts ?? []).filter((r) => impliedProb(r.price) >= 0.6).sort((a, b) => b.line - a.line).slice(0, 3)) {
          out.push({ id: `ms:${x.id}:${a.line}`, league, kind: "milestone", label: `${x.player} ${a.line}+ ${x.market}`, detail: x.matchup, price: a.price, prob: Math.min(0.97, impliedProb(a.price)), l5: null, l10: null, ...meta, flags: [...flags, "no-log"], context: gameContext(x.away, x.home), playerContext });
        }
        return;
      }
      for (const side of ["Over", "Under"] as const) {
        const price = x.books.map((b) => (side === "Over" ? b.over : b.under)).find((v) => typeof v === "number");
        if (price === undefined) continue;
        const l5 = hitRate(vals, x.line, side, 5), l10 = hitRate(vals, x.line, side, 10);
        const prob = Math.min(0.95, 0.5 * impliedProb(price) + 0.5 * ((0.4 * (l5 ?? 0) + 0.6 * (l10 ?? l5 ?? 0)) / 100));
        out.push({ id: `pp:${x.id}:${side}`, league, kind: "prop", label: `${x.player} ${side} ${x.line} ${x.market}`, detail: x.matchup, price, prob, l5, l10, ...meta, side, flags, context: gameContext(x.away, x.home), playerContext });
      }
      // FanDuel alt / milestone rungs (one-way "X+" bets); keep the best few by recent hit rate.
      const rungs = (x.alts ?? []).map((a) => ({ ...a, l5: milestoneRate(vals, a.line, 5), l10: milestoneRate(vals, a.line, 10) }))
        .filter((a) => (a.l5 ?? 0) >= 60).sort((a, b) => b.line - a.line).slice(0, 4);
      for (const a of rungs) {
        const prob = Math.min(0.97, 0.5 * impliedProb(a.price) + 0.5 * ((0.4 * (a.l5 ?? 0) + 0.6 * (a.l10 ?? a.l5 ?? 0)) / 100));
        out.push({ id: `ms:${x.id}:${a.line}`, league, kind: "milestone", label: `${x.player} ${a.line}+ ${x.market}`, detail: x.matchup, price: a.price, prob, l5: a.l5, l10: a.l10, ...meta, flags, context: gameContext(x.away, x.home), playerContext });
      }
    }));
  }));
  return out;
}

export type ParlayResult = { legs: ParlayLeg[]; note: string; stake: number; payout: number; odds: number; chance: number; error?: string };

/** Live candidates: in-progress games, priced from current box stats, score and time left. */
async function liveCandidates(leagues: LeagueId[], day: string): Promise<{ legs: ContextLeg[]; games: string[] }> {
  const legs: ContextLeg[] = [];
  const games: string[] = [];
  await Promise.all(leagues.map(async (league) => {
    const [board, p, odds] = await Promise.all([espnGames(league, day).catch(() => null), loadProps(league, day).catch(() => null), loadGames(league, day).catch(() => null)]);
    for (const g of (board ?? []).filter((x) => x.status?.state === "in")) {
      const st = g.status!;
      const share = remainingShare(league, st.period, st.clock);
      const detail = `${g.away.abbr} @ ${g.home.abbr} · LIVE ${st.detail}`;
      games.push(`${g.away.abbr} @ ${g.home.abbr} (${st.detail}, ${st.awayScore ?? 0}-${st.homeScore ?? 0})`);
      const ref = (odds?.games ?? []).find((o) => matchingGame([g], { home: o.home.name, away: o.away.name }));
      const lead = (st.homeScore ?? 0) - (st.awayScore ?? 0);
      if (lead !== 0) {
        const side = lead > 0 ? "home" : "away";
        const prob = liveWinChance(league, Math.abs(lead), share);
        const pre = ref?.lines.find((l) => l.ml)?.ml?.[side];
        const price = Math.round(prob >= 0.5 ? -100 * prob / (1 - prob) * 0.95 : 100 * (1 - prob) / prob * 0.95);
        legs.push({ id: `lml:${g.id}:${side}`, league, kind: "moneyline", label: `${g[side].name} ML (leading by ${Math.abs(lead)})`, detail: `${detail} · est. fair ${price > 0 ? "+" : ""}${price}${pre ? `, pregame ${pre > 0 ? "+" : ""}${pre}` : ""}`, price: Math.min(price, -105), prob });
      }
      const tot = ref?.lines.find((l) => l.total)?.total;
      const score = (st.homeScore ?? 0) + (st.awayScore ?? 0);
      if (tot?.over.point !== undefined && share < 1 && share > 0) {
        const pace = score / (1 - share);
        const lambda = pace * share;
        const need = tot.over.point - score;
        const pOver = need <= 0 ? 0 : liveStatChance(pace, share, need);
        if (need > 0) for (const side of ["Over", "Under"] as const) {
          const prob = side === "Over" ? pOver : 1 - pOver;
          if (prob < 0.55) continue;
          legs.push({ id: `ltt:${g.id}:${side}`, league, kind: "total", side, label: `${side} ${tot.over.point} total (now ${score}, pace ${Math.round(score + lambda)})`, detail: `${detail} · pregame price; check live odds`, price: side === "Over" ? tot.over.price : tot.under.price, prob });
        }
      }
      const box = g.espnId ? await loadBoxValues(league, g.espnId).catch(() => null) : null;
      if (!box) continue;
      const props = (p?.props ?? []).filter((x) => !x.projection && matchingGame([g], x)).slice(0, 40);
      for (let o = 0; o < props.length; o += 3) await Promise.all(props.slice(o, o + 3).map(async (x) => {
        const name = [...box.keys()].find((k) => playerKey(k) === playerKey(x.player));
        const now = boxStat(name ? box.get(name) : undefined, x.marketKey);
        if (now === null) return;
        const log = x.history?.length ? { games: x.history } : await loadPlayerLog(x.league, x.player, x.marketKey).catch(() => null);
        const vals = (log?.games ?? []).map((v) => v.value).slice(0, 10);
        if (vals.length < 3) return;
        const avg = vals.reduce((t, v) => t + v, 0) / vals.length;
        const meta = { player: x.player, market: x.market.toLowerCase() };
        for (const a of x.alts ?? []) {
          if (now >= a.line) continue;
          const prob = liveStatChance(avg, share, a.line - now);
          if (prob < 0.6) continue;
          legs.push({ id: `lms:${x.id}:${a.line}`, league, kind: "milestone", label: `${x.player} ${a.line}+ ${x.market} (has ${now})`, detail: `${detail} · pregame price; check live odds`, price: a.price, prob, l5: milestoneRate(vals, a.line, 5), l10: milestoneRate(vals, a.line, 10), ...meta });
        }
        const over = x.books.map((b) => b.over).find((v) => typeof v === "number");
        const under = x.books.map((b) => b.under).find((v) => typeof v === "number");
        if (now <= x.line) {
          const pOver = liveStatChance(avg, share, x.line - now + 0.5);
          if (over !== undefined && pOver >= 0.6) legs.push({ id: `lpp:${x.id}:Over`, league, kind: "prop", side: "Over", label: `${x.player} Over ${x.line} ${x.market} (has ${now})`, detail: `${detail} · pregame price; check live odds`, price: over, prob: pOver, l5: hitRate(vals, x.line, "Over", 5), l10: hitRate(vals, x.line, "Over", 10), ...meta });
          if (under !== undefined && 1 - pOver >= 0.6) legs.push({ id: `lpp:${x.id}:Under`, league, kind: "prop", side: "Under", label: `${x.player} Under ${x.line} ${x.market} (has ${now})`, detail: `${detail} · pregame price; check live odds`, price: under, prob: 1 - pOver, l5: hitRate(vals, x.line, "Under", 5), l10: hitRate(vals, x.line, "Under", 10), ...meta });
        }
      }));
    }
  }));
  return { legs, games };
}

export async function buildParlay(leagues: LeagueId[], day: string, ask: string, stake: number, liveOnly = false): Promise<ParlayResult> {
  const spec = parseAsk(ask, liveOnly);
  const use = spec.leagues ?? leagues;
  const target = targetOdds(ask, stake);
  const empty = { legs: [], stake, payout: 0, odds: 0, chance: 0 };
  let pool: ContextLeg[];
  let liveNote = "";
  if (spec.live) {
    const live = await liveCandidates(use, day);
    if (!live.games.length) return { ...empty, note: "No live games right now for those sports. Turn off Live to build a pregame slip." };
    pool = live.legs;
    liveNote = ` Live games: ${live.games.join("; ")}. Chances use the current score, clock and each player's stats so far vs their per-game average. Prices shown are pregame/fair references — confirm the live odds in your sportsbook before betting.`;
  } else pool = await candidates(use, day);
  if (pool.length === 0) return { ...empty, note: spec.live ? `No live legs reached a 60%+ chance.${liveNote}` : "No open games or props for those sports on this day." };
  const picked = pickLegs(pool, spec, target);
  if (picked.length === 0) return { ...empty, note: `No bets matched every rule (${explain(spec, [], target)}) Try loosening the rules.` };
  const legs: ParlayLeg[] = picked.map((c) => ({ id: c.id, league: c.league, kind: c.kind, label: c.label, detail: c.detail, price: c.price, prob: c.prob, l5: c.l5 ?? null, l10: c.l10 ?? null }));
  const prices = legs.map((l) => l.price);
  return { legs, note: explain(spec, picked, target) + liveNote, stake, payout: parlayPayout(stake, prices), odds: parlayAmerican(prices), chance: parlayChance(legs.map((l) => l.prob)) };
}

/** Target American odds from asks like "bet 10 win 100", "+1000" or "pays $150". Null when none. */
export function targetOdds(ask: string, stake: number): number | null {
  const plus = /\+\s?(\d{3,5})\b/.exec(ask);
  if (plus && !/win\s*\+?\s*(of\s*)?\$?\d/i.test(ask)) return Number(plus[1]);
  const win = /win\s*\+?\s*(?:of\s*)?\$?(\d+)/i.exec(ask);
  if (win && stake > 0) return Math.round((Number(win[1]) / stake) * 100);
  const pays = /pays?\s*\$?(\d+)/i.exec(ask);
  if (pays && stake > 0 && Number(pays[1]) > stake) return Math.round(((Number(pays[1]) - stake) / stake) * 100);
  return null;
}


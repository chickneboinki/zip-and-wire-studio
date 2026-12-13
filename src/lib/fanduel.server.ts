// Live FanDuel Sportsbook odds (public sbapi JSON). Hardened: multi-region, retries, cache.
import type { BookLine, Game, LeagueId } from "./sports";
import type { LiveProp } from "./stats.server";
import { scraperFetch } from "./scraper-proxy";

const AK = "FhMFpcPWXMeyZxOx";
const REGIONS = ["nj", "il", "pa", "mi", "va", "wv", "in"];
const PAGE: Record<LeagueId, string> = {
  nba: "nba", nfl: "nfl", ncaaf: "ncaaf", ncaab: "ncaab", nhl: "nhl", mlb: "mlb", soccer: "soccer",
};
const COMMON =
  "currencyCode=USD&exchangeLocale=en_US&includePrices=true&language=en&regionCode=NAMERICA";

type Runner = {
  runnerName?: string;
  handicap?: number;
  result?: { type?: string };
  winRunnerOdds?: { americanDisplayOdds?: { americanOddsInt?: number; americanOdds?: number } };
};
type FdMarket = { eventId?: number; marketName?: string; marketType?: string; runners?: Runner[] };
type FdEvent = { eventId: number; name: string; openDate?: string };
type FdPage = { attachments?: { events?: Record<string, FdEvent>; markets?: Record<string, FdMarket> } };

const UAS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
];

const cache = new Map<string, { at: number; v: FdPage | null }>();
let workingRegion = "nj";

function headers() {
  return {
    "User-Agent": UAS[Math.floor(Math.random() * UAS.length)]!,
    Accept: "application/json",
    "Accept-Language": "en-US,en;q=0.9",
    Origin: "https://sportsbook.fanduel.com",
    Referer: "https://sportsbook.fanduel.com/",
  };
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function fd(path: string, ttl: number): Promise<FdPage | null> {
  const cacheKey = path;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < ttl) return hit.v;

  const regions = [workingRegion, ...REGIONS.filter((r) => r !== workingRegion)];
  let lastErr: unknown;
  for (const region of regions) {
    const base = `https://sbapi.${region}.sportsbook.fanduel.com/api`;
    const url = `${base}${path}${path.includes("?") ? "&" : "?"}_ak=${AK}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await scraperFetch(url, {
          headers: headers(),
          signal: AbortSignal.timeout(20_000),
        });
        if (res.status === 429 || res.status === 403) {
          await sleep(400 * (attempt + 1) + Math.random() * 400);
          continue;
        }
        if (!res.ok) {
          lastErr = res.status;
          break;
        }
        const v = (await res.json()) as FdPage;
        workingRegion = region;
        cache.set(cacheKey, { at: Date.now(), v });
        return v;
      } catch (e) {
        lastErr = e;
        await sleep(300 * (attempt + 1));
      }
    }
  }
  console.error("FanDuel fetch failed", lastErr);
  cache.set(cacheKey, { at: Date.now(), v: null });
  return null;
}

const KEYS: [RegExp, string][] = [
  [/^\d(st|nd|rd|th) quarter/i, ""],
  [/pass(ing)? (tds|touchdowns)/i, "player_pass_tds"],
  [/pass(ing)? yards/i, "player_pass_yds"],
  [/rush(ing)? yards/i, "player_rush_yds"],
  [/receiving yards/i, "player_reception_yds"],
  [/receptions/i, "player_receptions"],
  [/three|3-?pt|threes/i, "player_threes"],
  [/rebounds/i, "player_rebounds"],
  [/assists/i, "player_assists"],
  [/steals/i, "player_steals"],
  [/blocks/i, "player_blocks"],
  [/shots on goal/i, "player_shots_on_goal"],
  [/goals/i, "player_goals"],
  [/strikeouts/i, "player_strikeouts"],
  [/total bases/i, "player_total_bases"],
  [/points/i, "player_points"],
];

function keyFor(market: string) {
  for (const [re, k] of KEYS) if (re.test(market)) return k;
  return "player_points";
}

function price(r?: Runner): number | undefined {
  if (!r) return undefined;
  const ad = r.winRunnerOdds?.americanDisplayOdds;
  const v = ad?.americanOddsInt ?? ad?.americanOdds;
  return typeof v === "number" ? v : undefined;
}

function split(name: string): { home: string; away: string } | null {
  const m = name.match(/^(.+?)\s+@\s+(.+)$/) || name.match(/^(.+?)\s+v(?:s\.?)?\s+(.+)$/i);
  if (!m) return null;
  return { away: m[1]!.trim(), home: m[2]!.trim() };
}

function abbr(n: string) {
  return n
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .toUpperCase()
    .slice(0, 4);
}

function dayStartEnd(day: string) {
  const start = new Date(`${day}T00:00:00-05:00`).getTime();
  return { start, end: start + 36 * 3600_000 };
}

async function board(league: LeagueId, day: string) {
  const page = PAGE[league];
  if (!page) return null;
  const data = await fd(
    `/content-managed-page?${COMMON}&timezone=America/New_York&page=CUSTOM&customPageId=${page}`,
    2 * 60_000,
  );
  if (!data?.attachments?.events) return null;
  const { start, end } = dayStartEnd(day);
  const events = Object.values(data.attachments.events).filter((e) => {
    if (!e.openDate || !split(e.name)) return false;
    const t = Date.parse(e.openDate);
    return t >= start && t < end;
  });
  return { events, markets: data.attachments.markets ?? {} };
}

function lineFromMarkets(markets: FdMarket[], eventId: number): BookLine {
  const line: BookLine = { book: "fanduel" };
  for (const m of Object.values(markets)) {
    if (m.eventId !== undefined && m.eventId !== eventId) continue;
    const name = (m.marketName ?? "").toLowerCase();
    const runners = m.runners ?? [];
    if (name === "moneyline" || m.marketType === "MATCH_ODDS") {
      const home = runners.find((r) => r.result?.type === "HOME") ?? runners[1];
      const away = runners.find((r) => r.result?.type === "AWAY") ?? runners[0];
      const hp = price(home), ap = price(away);
      if (hp != null && ap != null) line.ml = { home: hp, away: ap };
    } else if (/spread|puck line|run line|handicap/i.test(name)) {
      const home = runners.find((r) => r.result?.type === "HOME") ?? runners[0];
      const away = runners.find((r) => r.result?.type === "AWAY") ?? runners[1];
      const hp = price(home), ap = price(away);
      if (home?.handicap != null && away?.handicap != null && hp != null && ap != null) {
        line.spread = {
          home: { point: home.handicap, price: hp },
          away: { point: away.handicap, price: ap },
        };
      }
    } else if (/^total|total goals|total points|total runs/i.test(name)) {
      const over = runners.find((r) => /over/i.test(r.runnerName ?? ""));
      const under = runners.find((r) => /under/i.test(r.runnerName ?? ""));
      const op = price(over), up = price(under);
      const pt = over?.handicap ?? under?.handicap;
      if (pt != null && op != null && up != null) {
        line.total = { over: { point: pt, price: op }, under: { point: pt, price: up } };
      }
    }
  }
  return line;
}

export async function fanduelGames(league: LeagueId, day: string): Promise<Game[] | null> {
  const b = await board(league, day);
  if (!b) return null;
  if (!b.events.length) return [];
  const stats = { homeL10: 50, awayL10: 50, h2hHome: 50, overL10: 50 };
  return b.events.map((e) => {
    const t = split(e.name)!;
    const line = lineFromMarkets(Object.values(b.markets), e.eventId);
    return {
      id: `fd-${e.eventId}`,
      league,
      commence: e.openDate!,
      lines: line.ml || line.spread || line.total ? [line] : [],
      betPctHome: 50,
      stats,
      home: { name: t.home, abbr: abbr(t.home), record: "" },
      away: { name: t.away, abbr: abbr(t.away), record: "" },
    } satisfies Game;
  });
}

export async function fanduelProps(league: LeagueId, day: string): Promise<LiveProp[]> {
  const b = await board(league, day);
  if (!b) return [];
  const out: LiveProp[] = [];
  const alts: { key: string; line: number; price: number }[] = [];
  await Promise.all(
    b.events.slice(0, 12).map(async (e) => {
      const t = split(e.name)!;
      const ep = await fd(
        `/event-page?${COMMON}&priceHistory=0&eventId=${e.eventId}&tab=popular`,
        5 * 60_000,
      );
      for (const m of Object.values(ep?.attachments?.markets ?? {})) {
        const name = m.marketName ?? "";
        const dash = name.indexOf(" - ");
        // Player O/U style: "Player Name - Points"
        if (dash >= 0) {
          const player = name.slice(0, dash).trim();
          const market = name
            .slice(dash + 3)
            .replace(/^Alt(ernate)?\s+/i, "")
            .replace(/\bYds\b/, "Yards")
            .trim();
          if (/alt/i.test(name.slice(dash + 3, dash + 7))) {
            for (const r of m.runners ?? []) {
              const n = /(\d+(?:\.\d+)?)\+/.exec(r.runnerName ?? "")?.[1];
              const pr = price(r);
              if (n && pr != null) alts.push({ key: `${player}|${market}`, line: Number(n), price: pr });
            }
            continue;
          }
          const o = m.runners?.find((r) => / Over$/.test(r.runnerName ?? ""));
          const u = m.runners?.find((r) => / Under$/.test(r.runnerName ?? ""));
          const op = price(o), up = price(u);
          if (!o || o.handicap == null || (op == null && up == null)) continue;
          const id = `fd-${player}-${market}-${o.handicap}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
          out.push({
            id,
            league,
            home: t.home,
            away: t.away,
            player,
            market,
            marketKey: keyFor(market),
            line: o.handicap,
            ...(op != null ? { over: { price: op, book: "fanduel" } } : {}),
            ...(up != null ? { under: { price: up, book: "fanduel" } } : {}),
            matchup: `${abbr(t.away)} @ ${abbr(t.home)}`,
            commence: e.openDate!,
            books: [
              {
                book: "fanduel",
                ...(op != null ? { over: op } : {}),
                ...(up != null ? { under: up } : {}),
              },
            ],
          });
          continue;
        }
        // NHL-style milestone props: "1+ Shots on Goal" with player runners
        if (/\d\+\s/.test(name) || /anytime|scorer|shots on goal/i.test(name)) {
          for (const r of m.runners ?? []) {
            const pr = price(r);
            const player = (r.runnerName ?? "").replace(/\s+\d+\+.*$/, "").trim();
            if (!player || pr == null) continue;
            const lineMatch = /(\d+(?:\.\d+)?)\+/.exec(name);
            const line = lineMatch ? Number(lineMatch[1]) : 0.5;
            const market = name.replace(/^\d+\+\s*/, "").trim() || name;
            const id = `fd-${player}-${market}-${line}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
            out.push({
              id,
              league,
              home: t.home,
              away: t.away,
              player,
              market,
              marketKey: keyFor(market),
              line,
              over: { price: pr, book: "fanduel" },
              matchup: `${abbr(t.away)} @ ${abbr(t.home)}`,
              commence: e.openDate!,
              books: [{ book: "fanduel", over: pr }],
            });
          }
        }
      }
    }),
  );
  for (const p of out) {
    const a = alts
      .filter((x) => x.key === `${p.player}|${p.market}`)
      .map(({ line, price: pr }) => ({ line, price: pr }))
      .sort((x, y) => x.line - y.line);
    if (a.length) p.alts = a;
  }
  return out.sort((a, c) => a.commence.localeCompare(c.commence) || a.player.localeCompare(c.player));
}

// Live DraftKings odds via sportscontent API (no key). Hardened fetch + cache.
import type { BookLine, Game, LeagueId } from "./sports";
import type { LiveProp } from "./stats.server";
import { scraperFetch } from "./scraper-proxy";

const LEAGUE_IDS: Record<LeagueId, number> = {
  nfl: 88808,
  nba: 42648,
  nhl: 42133,
  mlb: 84240,
  ncaaf: 87637,
  ncaab: 92483,
  soccer: 40253,
};

const HOSTS = [
  "https://sportsbook-nash.draftkings.com",
  "https://sportsbook.draftkings.com",
];
const REGIONS = ["dkusnj", "dkussb", "dkusil", "dkuspa", "dkusva", "dkusmi"];

type DkSelection = {
  id?: string;
  marketId?: string;
  label?: string;
  displayOdds?: { american?: string };
  points?: number | null;
  participants?: { name?: string }[];
  main?: boolean;
};
type DkMarket = {
  id?: string;
  eventId?: string;
  name?: string;
  main?: boolean;
  marketType?: string;
  subcategoryId?: number;
};
type DkEvent = {
  id?: string;
  name?: string;
  startEventDate?: string;
  participants?: { name?: string; venueRole?: string }[];
  status?: string;
};
type DkPayload = {
  events?: DkEvent[];
  markets?: DkMarket[];
  selections?: DkSelection[];
  categories?: { id?: string | number; name?: string }[];
};

const UAS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
];

const cache = new Map<string, { at: number; v: DkPayload | null }>();
let workingBase: string | null = null;

function headers() {
  return {
    "User-Agent": UAS[Math.floor(Math.random() * UAS.length)]!,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    Origin: "https://sportsbook.draftkings.com",
    Referer: "https://sportsbook.draftkings.com/",
    "sec-fetch-site": "same-site",
    "sec-fetch-mode": "cors",
    "sec-fetch-dest": "empty",
  };
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function dkGet(path: string, ttl: number): Promise<DkPayload | null> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.v;

  const bases: string[] = [];
  if (workingBase) bases.push(workingBase);
  for (const host of HOSTS) {
    for (const region of REGIONS) {
      const b = `${host}/api/sportscontent/${region}/v1`;
      if (!bases.includes(b)) bases.push(b);
    }
  }

  let lastErr: unknown;
  for (const base of bases) {
    const url = `${base}${path}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await scraperFetch(url, {
          headers: headers(),
          signal: AbortSignal.timeout(20_000),
        });
        if (res.status === 403 || res.status === 429) {
          // Blocked from this host: give up fast instead of looping every region.
          console.error("DraftKings blocked", res.status);
          cache.set(path, { at: Date.now(), v: null });
          return null;
        }
        if (!res.ok) {
          lastErr = res.status;
          break;
        }
        const text = await res.text();
        if (!text.trim().startsWith("{")) {
          lastErr = "non-json";
          await sleep(300);
          continue;
        }
        const v = JSON.parse(text) as DkPayload;
        workingBase = base;
        cache.set(path, { at: Date.now(), v });
        return v;
      } catch (e) {
        lastErr = e;
        await sleep(300 * (attempt + 1));
      }
    }
  }
  console.error("DraftKings fetch failed", path, lastErr);
  cache.set(path, { at: Date.now(), v: null });
  return null;
}

function parseAmerican(raw?: string | number | null): number | undefined {
  if (raw == null) return undefined;
  const s = String(raw).replace("\u2212", "-").replace("+", "").trim();
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function abbr(n: string) {
  return n
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .toUpperCase()
    .slice(0, 4);
}

function eventName(ev: DkEvent): { home: string; away: string; name: string } | null {
  const parts = (ev.participants ?? []).map((p) => p.name).filter(Boolean) as string[];
  if (parts.length >= 2) {
    // DK lists away then home often; venueRole helps when present
    const homeP = ev.participants?.find((p) => /home/i.test(p.venueRole ?? ""));
    const awayP = ev.participants?.find((p) => /away/i.test(p.venueRole ?? ""));
    if (homeP?.name && awayP?.name) {
      return { away: awayP.name, home: homeP.name, name: `${awayP.name} @ ${homeP.name}` };
    }
    return { away: parts[0]!, home: parts[1]!, name: `${parts[0]} @ ${parts[1]}` };
  }
  const n = ev.name ?? "";
  const m = n.match(/^(.+?)\s+@\s+(.+)$/) || n.match(/^(.+?)\s+v(?:s\.?)?\s+(.+)$/i);
  if (m) return { away: m[1]!.trim(), home: m[2]!.trim(), name: n };
  return null;
}

function dayStartEnd(day: string) {
  const start = new Date(`${day}T00:00:00-05:00`).getTime();
  return { start, end: start + 36 * 3600_000 };
}

function buildLine(markets: DkMarket[], sels: DkSelection[], eventId: string): BookLine {
  const line: BookLine = { book: "draftkings" };
  const byMarket = new Map<string, DkSelection[]>();
  for (const s of sels) {
    if (!s.marketId) continue;
    const arr = byMarket.get(s.marketId) ?? [];
    arr.push(s);
    byMarket.set(s.marketId, arr);
  }
  for (const m of markets) {
    if (String(m.eventId) !== String(eventId)) continue;
    const name = (m.name ?? "").toLowerCase();
    const outcomes = byMarket.get(String(m.id)) ?? [];
    if (m.main && name === "moneyline") {
      if (outcomes.length >= 2) {
        const a = parseAmerican(outcomes[0]?.displayOdds?.american);
        const b = parseAmerican(outcomes[1]?.displayOdds?.american);
        // label order may match participants
        if (a != null && b != null) line.ml = { away: a, home: b };
      }
    } else if (m.main && (name === "spread" || name === "puck line" || name === "run line")) {
      if (outcomes.length >= 2) {
        const a = outcomes[0]!, b = outcomes[1]!;
        const ap = parseAmerican(a.displayOdds?.american);
        const bp = parseAmerican(b.displayOdds?.american);
        if (a.points != null && b.points != null && ap != null && bp != null) {
          line.spread = {
            away: { point: Number(a.points), price: ap },
            home: { point: Number(b.points), price: bp },
          };
        }
      }
    } else if (m.main && name === "total") {
      const over = outcomes.find((o) => /over/i.test(o.label ?? ""));
      const under = outcomes.find((o) => /under/i.test(o.label ?? ""));
      const op = parseAmerican(over?.displayOdds?.american);
      const up = parseAmerican(under?.displayOdds?.american);
      const pt = over?.points ?? under?.points;
      if (pt != null && op != null && up != null) {
        line.total = {
          over: { point: Number(pt), price: op },
          under: { point: Number(pt), price: up },
        };
      }
    }
  }
  return line;
}

const PROP_HINTS = /shots|points|assists|rebounds|yards|touchdown|goals|strikeouts|receptions|threes|anytime|scorer|blocks|steals|saves|pass|rush|receiving/i;

function keyFor(market: string) {
  const n = market.toLowerCase();
  if (/pass.*td|passing td/i.test(n)) return "player_pass_tds";
  if (/pass.*yard/i.test(n)) return "player_pass_yds";
  if (/rush.*yard/i.test(n)) return "player_rush_yds";
  if (/receiv.*yard/i.test(n)) return "player_reception_yds";
  if (/reception/i.test(n)) return "player_receptions";
  if (/three|3-?pt/i.test(n)) return "player_threes";
  if (/rebound/i.test(n)) return "player_rebounds";
  if (/assist/i.test(n)) return "player_assists";
  if (/steal/i.test(n)) return "player_steals";
  if (/block/i.test(n)) return "player_blocks";
  if (/shot/i.test(n)) return "player_shots_on_goal";
  if (/goal/i.test(n)) return "player_goals";
  if (/strikeout/i.test(n)) return "player_strikeouts";
  return "player_points";
}

async function leaguePayload(league: LeagueId, detail: boolean): Promise<DkPayload | null> {
  const id = LEAGUE_IDS[league];
  if (!id) return null;
  let data = await dkGet(`/leagues/${id}`, 2 * 60_000);
  if (!data) return null;
  if (detail) {
    const cats = (data.categories ?? [])
      .filter((c) => {
        const n = (c.name ?? "").toLowerCase();
        return PROP_HINTS.test(n) && n !== "game lines";
      })
      .slice(0, 8);
    for (const c of cats) {
      if (c.id == null) continue;
      try {
        const extra = await dkGet(`/leagues/${id}/categories/${c.id}`, 5 * 60_000);
        if (!extra) continue;
        data = {
          ...data,
          markets: [...(data.markets ?? []), ...(extra.markets ?? [])],
          selections: [...(data.selections ?? []), ...(extra.selections ?? [])],
          events: [...(data.events ?? []), ...(extra.events ?? [])],
        };
      } catch {
        /* skip category */
      }
    }
  }
  // de-dupe by id
  const dedupe = <T extends { id?: string }>(arr: T[]) => {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const x of arr) {
      const k = String(x.id ?? "");
      if (k && seen.has(k)) continue;
      if (k) seen.add(k);
      out.push(x);
    }
    return out;
  };
  return {
    ...data,
    events: dedupe(data.events ?? []),
    markets: dedupe(data.markets ?? []),
    selections: dedupe(data.selections ?? []),
  };
}

export async function draftkingsGames(league: LeagueId, day: string): Promise<Game[] | null> {
  const data = await leaguePayload(league, false);
  if (!data) return null;
  const { start, end } = dayStartEnd(day);
  const stats = { homeL10: 50, awayL10: 50, h2hHome: 50, overL10: 50 };
  const games: Game[] = [];
  for (const ev of data.events ?? []) {
    const teams = eventName(ev);
    if (!teams || !ev.id || !ev.startEventDate) continue;
    const t = Date.parse(ev.startEventDate);
    if (t < start || t >= end) continue;
    const line = buildLine(data.markets ?? [], data.selections ?? [], String(ev.id));
    games.push({
      id: `dk-${ev.id}`,
      league,
      commence: ev.startEventDate,
      lines: line.ml || line.spread || line.total ? [line] : [],
      betPctHome: 50,
      stats,
      home: { name: teams.home, abbr: abbr(teams.home), record: "" },
      away: { name: teams.away, abbr: abbr(teams.away), record: "" },
    });
  }
  return games;
}

export async function draftkingsProps(league: LeagueId, day: string): Promise<LiveProp[]> {
  const data = await leaguePayload(league, true);
  if (!data) return [];
  const { start, end } = dayStartEnd(day);
  const eventMap = new Map<string, DkEvent>();
  for (const e of data.events ?? []) {
    if (!e.id || !e.startEventDate) continue;
    const t = Date.parse(e.startEventDate);
    if (t >= start && t < end) eventMap.set(String(e.id), e);
  }
  const selsByMarket = new Map<string, DkSelection[]>();
  for (const s of data.selections ?? []) {
    if (!s.marketId) continue;
    const arr = selsByMarket.get(s.marketId) ?? [];
    arr.push(s);
    selsByMarket.set(s.marketId, arr);
  }
  const out: LiveProp[] = [];
  for (const m of data.markets ?? []) {
    const eid = String(m.eventId ?? "");
    const ev = eventMap.get(eid);
    if (!ev || m.main) continue;
    const teams = eventName(ev);
    if (!teams) continue;
    const mname = m.name ?? "";
    if (!PROP_HINTS.test(mname) && !/\d\+/.test(mname)) continue;
    const outcomes = selsByMarket.get(String(m.id)) ?? [];
    const over = outcomes.find((o) => /over/i.test(o.label ?? ""));
    const under = outcomes.find((o) => /under/i.test(o.label ?? ""));
    if (over || under) {
      // player name often in market name "X Points" or participant
      let player =
        over?.participants?.[0]?.name ||
        under?.participants?.[0]?.name ||
        mname.replace(/\s+(points|assists|rebounds|yards|shots.*|goals|strikeouts|receptions|threes).*$/i, "").trim();
      if (!player || player.length < 2) continue;
      const line = Number(over?.points ?? under?.points ?? 0);
      const op = parseAmerican(over?.displayOdds?.american);
      const up = parseAmerican(under?.displayOdds?.american);
      if (op == null && up == null) continue;
      const id = `dk-${player}-${mname}-${line}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
      out.push({
        id,
        league,
        home: teams.home,
        away: teams.away,
        player,
        market: mname,
        marketKey: keyFor(mname),
        line,
        ...(op != null ? { over: { price: op, book: "draftkings" } } : {}),
        ...(up != null ? { under: { price: up, book: "draftkings" } } : {}),
        matchup: `${abbr(teams.away)} @ ${abbr(teams.home)}`,
        commence: ev.startEventDate!,
        books: [
          {
            book: "draftkings",
            ...(op != null ? { over: op } : {}),
            ...(up != null ? { under: up } : {}),
          },
        ],
      });
      continue;
    }
    // milestone yes lines (1+ shots) — each selection is a player
    for (const o of outcomes) {
      const pr = parseAmerican(o.displayOdds?.american);
      const player = o.participants?.[0]?.name || o.label || "";
      if (!player || pr == null) continue;
      const lineMatch = /(\d+(?:\.\d+)?)\+/.exec(mname);
      const line = lineMatch ? Number(lineMatch[1]) : o.points != null ? Number(o.points) : 0.5;
      const id = `dk-${player}-${mname}-${line}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
      out.push({
        id,
        league,
        home: teams.home,
        away: teams.away,
        player: player.replace(/\s+\d+\+.*$/, "").trim(),
        market: mname,
        marketKey: keyFor(mname),
        line,
        over: { price: pr, book: "draftkings" },
        matchup: `${abbr(teams.away)} @ ${abbr(teams.home)}`,
        commence: ev.startEventDate!,
        books: [{ book: "draftkings", over: pr }],
      });
    }
  }
  return out.sort((a, b) => a.commence.localeCompare(b.commence) || a.player.localeCompare(b.player));
}

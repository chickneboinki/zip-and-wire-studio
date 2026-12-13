// Cached client for ESPN's public site API. All traffic goes through scraperFetch (proxy-aware).
import type { LeagueId } from "./sports";
import { scraperFetch } from "./scraper-proxy";

export const ESPN_PATH: Record<LeagueId, string> = {
  nba: "basketball/nba",
  nfl: "football/nfl",
  ncaaf: "football/college-football",
  ncaab: "basketball/mens-college-basketball",
  nhl: "hockey/nhl",
  mlb: "baseball/mlb",
  soccer: "soccer/eng.1",
};

const cache = new Map<string, { at: number; v: unknown }>();

export const forget = (url: string) => cache.delete(url);

const ESPN_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://www.espn.com/",
  Origin: "https://www.espn.com",
};

export async function getJson<T>(url: string, ttlMs: number): Promise<T | null> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  try {
    const res = await scraperFetch(url, {
      headers: ESPN_HEADERS,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.error("Stats fetch failed", res.status, url.replace(/apiKey=[^&]+/, "apiKey=***"));
      return null;
    }
    const v = (await res.json()) as T;
    cache.set(url, { at: Date.now(), v });
    return v;
  } catch (e) {
    console.error("Stats fetch error", e);
    return null;
  }
}

export const espn = <T,>(league: LeagueId, path: string, ttl = 10 * 60_000) =>
  getJson<T>(`https://site.api.espn.com/apis/site/v2/sports/${ESPN_PATH[league]}/${path}`, ttl);

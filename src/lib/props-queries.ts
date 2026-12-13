import { queryOptions } from "@tanstack/react-query";
import { getPlayerLogs, getProps, getTeamTable } from "./stats.functions";
import type { PlayerLog } from "./stats.server";
import type { LeagueId } from "./sports";

export const propsQuery = (league: LeagueId, day = "") => queryOptions({ queryKey: ["props", league, day], queryFn: () => getProps({ data: day ? { league, day } : { league } }), refetchInterval: 5 * 60_000, staleTime: 60_000 });
// Lookups made in the same moment are bundled (up to 20 per request, 3 requests at once).
type Pending = { player: string; marketKey: string; resolve: (v: PlayerLog | null) => void; reject: (e: unknown) => void };
const queues = new Map<LeagueId, Pending[]>();
let running = 0;
const flush = (league: LeagueId) => {
  const q = queues.get(league) ?? [];
  while (q.length > 0 && running < 3) {
    const batch = q.splice(0, 20);
    running++;
    getPlayerLogs({ data: { league, items: batch.map((b) => ({ player: b.player, marketKey: b.marketKey })) } })
      .then((r) => batch.forEach((b, i) => b.resolve(r[i] ?? null)))
      .catch((e) => batch.forEach((b) => b.reject(e)))
      .finally(() => { running--; for (const l of queues.keys()) flush(l); });
  }
};
const fetchLog = (league: LeagueId, player: string, marketKey: string) => new Promise<PlayerLog | null>((resolve, reject) => {
  const q = queues.get(league) ?? [];
  q.push({ player, marketKey, resolve, reject });
  queues.set(league, q);
  if (q.length === 1) setTimeout(() => flush(league), 20);
});

export const logQuery = (league: LeagueId, player: string, marketKey: string) => queryOptions({
  queryKey: ["playerlog", league, player, marketKey],
  queryFn: async () => {
    const r = await fetchLog(league, player, marketKey);
    if (!r || r.games.length === 0) throw new Error("No stats yet"); // lets the query retry a missed pull
    return r;
  },
  retry: 2,
  retryDelay: (n) => 1500 * (n + 1),
  staleTime: 30 * 60_000,
});

export const teamTableQuery = (league: LeagueId) => queryOptions({ queryKey: ["teamtable", league], queryFn: () => getTeamTable({ data: { league } }), staleTime: 30 * 60_000 });

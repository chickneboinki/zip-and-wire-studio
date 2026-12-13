import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { loadGames as loadGamesLive, espnGames } from "./odds.server";
import { cached } from "./snapshots.server";
import { todayISO } from "./dates";
import { matchingGame } from "./live-props";
const loadGames = async (l: LeagueId, day: string) => {
  const date = day || todayISO();
  const res = await cached("games", l, date, () => loadGamesLive(l, date));
  const board = await espnGames(l, date).catch(() => null);
  if (!board) return { ...res, games: res.games.map(({ status: _status, ...g }) => g) };
  const games = res.games.map(({ status: _status, ...g }) => {
    const current = matchingGame(board, { home: g.home.name, away: g.away.name });
    return current ? { ...g, ...(current.status ? { status: current.status } : {}), ...(current.espnId ? { espnId: current.espnId } : {}) } : g;
  });
  for (const g of board) if (!matchingGame(games, { home: g.home.name, away: g.away.name })) games.push(g);
  return { ...res, games };
};
import { findEvBets } from "./ev";
import { withModel } from "./stats.server";
import type { LeagueId } from "./sports";

const leagueSchema = z.enum(["nba", "nfl", "ncaaf", "ncaab", "nhl", "mlb", "soccer"]);

export const getGames = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema, day: z.string() }).parse(d))
  .handler(async ({ data }) => withModel(data.league, await loadGames(data.league, data.day)));

export const getGame = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema, id: z.string(), day: z.string() }).parse(d))
  .handler(async ({ data }) => {
    const res = await withModel(data.league, await loadGames(data.league, data.day));
    return { game: res.games.find((g) => g.id === data.id) ?? null, live: res.live };
  });

export const getEvBets = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ leagues: z.array(leagueSchema), day: z.string() }).parse(d))
  .handler(async ({ data }) => {
    const results = await Promise.all(data.leagues.map((l: LeagueId) => loadGames(l, data.day)));
    return { bets: findEvBets(results.flatMap((r) => r.games)), live: results.some((r) => r.live) };
  });

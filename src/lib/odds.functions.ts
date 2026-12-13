import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { loadGames as loadGamesLive } from "./odds.server";
import { cached } from "./snapshots.server";
const loadGames = (l: LeagueId, day: string) => cached("games", l, day, () => loadGamesLive(l, day));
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

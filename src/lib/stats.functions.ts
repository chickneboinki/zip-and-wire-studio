import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { loadInjuries, loadPlayerLog, loadTeamTable, loadProps, loadTeamForm, loadTrends } from "./stats.server";
import { loadGameLive } from "./live.server";
import { cached } from "./snapshots.server";
import { todayISO } from "./dates";
import { groupProps } from "./props-group";

const leagueSchema = z.enum(["nba", "nfl", "ncaaf", "ncaab", "nhl", "mlb", "soccer"]);

export const getProps = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema, day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(d))
  .handler(async ({ data }) => {
    const r = await cached("props", data.league, data.day ?? todayISO(), () => loadProps(data.league, data.day));
    return { ...r, props: groupProps(r.props) };
  });

export const getPlayerLog = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema, player: z.string().min(1).max(80), marketKey: z.string().max(40) }).parse(d))
  .handler(async ({ data }) => loadPlayerLog(data.league, data.player, data.marketKey));

// One request for a bundle of players, so a page of cards isn't 60 separate calls.
export const getPlayerLogs = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ league: leagueSchema, items: z.array(z.object({ player: z.string().min(1).max(80), marketKey: z.string().max(40) })).max(25) }).parse(d))
  .handler(async ({ data }) => Promise.all(data.items.map((x) => loadPlayerLog(data.league, x.player, x.marketKey).catch(() => null))));

export const getInjuries = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema }).parse(d))
  .handler(async ({ data }) => loadInjuries(data.league));

export const getTeamForm = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema, team: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ data }) => loadTeamForm(data.league, data.team));

export const getTrends = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema, day: z.string() }).parse(d))
  .handler(async ({ data }) => cached("trends", data.league, data.day, () => loadTrends(data.league, data.day)));

export const getGameLive = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema, id: z.string().min(1).max(50) }).parse(d))
  .handler(async ({ data }) => loadGameLive(data.league, data.id));

export const getTeamTable = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: leagueSchema }).parse(d))
  .handler(async ({ data }) => loadTeamTable(data.league));

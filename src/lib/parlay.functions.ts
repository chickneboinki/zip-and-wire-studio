import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { buildParlay } from "./parlay.server";

const leagueSchema = z.enum(["nba", "nfl", "ncaaf", "ncaab", "nhl", "mlb", "soccer"]);

export const makeParlay = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ leagues: z.array(leagueSchema).min(1).max(7), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ask: z.string().min(1).max(500), stake: z.number().min(1).max(10000), liveOnly: z.boolean().optional() }).parse(d))
  .handler(async ({ data }) => buildParlay(data.leagues, data.day, data.ask, data.stake, data.liveOnly ?? false));

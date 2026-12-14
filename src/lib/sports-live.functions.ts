import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getSportsLive = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ league: z.enum(["nba", "nfl", "ncaaf", "ncaab", "nhl", "mlb", "soccer"]), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(d))
  .handler(async ({ data }) => {
    const { espnGames } = await import("./odds.server");
    const { loadBoxValues } = await import("./live.server");
    const games = await espnGames(data.league, data.day).catch(() => null);
    const boxes: Record<string, Record<string, Record<string, number>>> = {};
    const live = (games ?? []).filter((g) => (g.status?.state === "in" || g.status?.state === "post") && g.espnId);
    // Bound requests; missing stats stay explicitly unknown.
    for (let i = 0; i < Math.min(live.length, 24); i += 3) {
      await Promise.all(live.slice(i, Math.min(i + 3, 24)).map(async (g) => {
        const values = await loadBoxValues(data.league, g.espnId!).catch(() => new Map<string, Record<string, number>>());
        boxes[g.id] = Object.fromEntries(values);
      }));
    }
    return { games: games ?? [], boxes, available: games !== null, updatedAt: new Date().toISOString() };
  });

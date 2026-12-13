import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const leagues = ["nba", "nfl", "ncaaf", "ncaab", "nhl", "mlb", "soccer"] as const;

function checkKey(key: string) {
  const real = process.env["ADMIN_PASSWORD"];
  if (!real || key !== real) throw new Error("Wrong admin password");
}

export const adminStatus = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ key: z.string().max(200), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(d))
  .handler(async ({ data }) => {
    checkKey(data.key);
    const { listSnapshots } = await import("./snapshots.server");
    return listSnapshots(data.day);
  });

export const adminSync = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ key: z.string().max(200), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), league: z.enum(leagues) }).parse(d))
  .handler(async ({ data }) => {
    checkKey(data.key);
    const { writeSnapshot } = await import("./snapshots.server");
    const { loadGames } = await import("./odds.server");
    const { loadProps, loadTrends } = await import("./stats.server");
    const [games, props, trends] = await Promise.allSettled([
      loadGames(data.league, data.day),
      loadProps(data.league, data.day),
      loadTrends(data.league, data.day),
    ]);
    const saved: string[] = [];
    if (games.status === "fulfilled") { await writeSnapshot("games", data.league, data.day, games.value); saved.push("games"); }
    if (props.status === "fulfilled") {
      // Save each player's recent games too, so L5/L10, score and EV show without live stat lookups.
      const { groupProps } = await import("./props-group");
      const { loadPlayerLog } = await import("./stats.server");
      const list = groupProps(props.value.props);
      let next = 0;
      await Promise.all(Array.from({ length: 8 }, async () => {
        while (next < list.length) {
          const p = list[next++]!;
          if (p.history || !p.marketKey) continue;
          const log = await loadPlayerLog(data.league, p.player, p.marketKey).catch(() => null);
          if (log?.games.length) { p.history = log.games; p.team = log.team; p.position = log.position; }
        }
      }));
      await writeSnapshot("props", data.league, data.day, { ...props.value, props: list });
      saved.push("props");
    }
    if (trends.status === "fulfilled") { await writeSnapshot("trends", data.league, data.day, trends.value); saved.push("trends"); }
    return { league: data.league, saved };
  });

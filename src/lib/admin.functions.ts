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
      const { groupProps } = await import("./props-group");
      const list = groupProps(props.value.props);
      await writeSnapshot("props", data.league, data.day, { ...props.value, props: list });
      saved.push("props");
    }
    if (trends.status === "fulfilled") { await writeSnapshot("trends", data.league, data.day, trends.value); saved.push("trends"); }
    return { league: data.league, saved };
  });

// Fills ESPN game logs into the saved props a few at a time, so each call stays under the server's outbound-request limit.
export const adminFillStats = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ key: z.string().max(200), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), league: z.enum(leagues), start: z.number().int().min(0) }).parse(d))
  .handler(async ({ data }) => {
    checkKey(data.key);
    const { readSnapshot, writeSnapshot } = await import("./snapshots.server");
    const { loadPlayerLog } = await import("./stats.server");
    type P = { player: string; marketKey: string; history?: unknown; team?: string; position?: string };
    const snap = await readSnapshot<{ props: P[] }>("props", data.league, data.day);
    const list = snap?.props ?? [];
    const end = Math.min(list.length, data.start + 10);
    let filled = 0;
    await Promise.all(list.slice(data.start, end).map(async (p) => {
      if (p.history || !p.marketKey) return;
      const log = await loadPlayerLog(data.league, p.player, p.marketKey).catch(() => null);
      if (log?.games.length) { p.history = log.games; p.team = log.team; p.position = log.position; filled++; }
    }));
    if (snap && filled) await writeSnapshot("props", data.league, data.day, snap);
    return { next: end, total: list.length, filled };
  });

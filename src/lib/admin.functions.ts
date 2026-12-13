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
    const { writeSnapshot, readSnapshot } = await import("./snapshots.server");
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
      const previous = await readSnapshot<{ props: typeof list }>("props", data.league, data.day);
      for (const p of list) {
        const old = previous?.props.find((x) => x.player === p.player && x.marketKey === p.marketKey && x.home === p.home && x.away === p.away);
        if (old?.history?.length && !p.history?.length) { p.history = old.history; if (old.team) p.team = old.team; if (old.position) p.position = old.position; }
      }
      await writeSnapshot("props", data.league, data.day, { ...props.value, props: list });
      saved.push("props");
    }
    if (trends.status === "fulfilled") { await writeSnapshot("trends", data.league, data.day, trends.value); saved.push("trends"); }
    return { league: data.league, saved, failed: [games.status === "rejected" ? "games" : "", props.status === "rejected" ? "props" : "", trends.status === "rejected" ? "trends" : ""].filter(Boolean) };
  });

// Fills ESPN game logs into the saved props a few at a time, so each call stays under the server's outbound-request limit.
export const adminFillStats = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ key: z.string().max(200), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), league: z.enum(leagues), start: z.number().int().min(0) }).parse(d))
  .handler(async ({ data }) => {
    checkKey(data.key);
    const { readSnapshot, writeSnapshot } = await import("./snapshots.server");
    const { historyComplete } = await import("./live-props");
    const { loadPlayerLog } = await import("./stats.server");
    type P = { player: string; marketKey: string; history?: unknown; team?: string; position?: string };
    const snap = await readSnapshot<{ props: P[] }>("props", data.league, data.day);
    const list = snap?.props ?? [];
    if (!snap) throw new Error("No saved props found; sync odds first.");
    const end = Math.min(list.length, data.start + 4);
    let filled = 0;
    for (const p of list.slice(data.start, end)) {
      if (historyComplete(p.history) || !p.marketKey) continue;
      const log = await loadPlayerLog(data.league, p.player, p.marketKey).catch(() => null);
      if (log?.games.length) { p.history = log.games; p.team = log.team; p.position = log.position; filled++; }
    }
    if (snap && filled) await writeSnapshot("props", data.league, data.day, snap);
    const missing = list.filter((p) => !historyComplete(p.history)).map((p) => `${p.player} · ${p.marketKey}`);
    return { next: end, total: list.length, filled, complete: list.length - missing.length, missing };
  });

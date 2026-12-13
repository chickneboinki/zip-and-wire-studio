import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { adminFillStats, adminStatus, adminSync } from "@/lib/admin.functions";
import { todayISO } from "@/lib/dates";

const LEAGUES = ["nba", "nfl", "ncaaf", "ncaab", "nhl", "mlb", "soccer"] as const;

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Admin — Edgeline" }, { name: "robots", content: "noindex" }] }),
  component: AdminPage,
});

function AdminPage() {
  const sync = useServerFn(adminSync);
  const status = useServerFn(adminStatus);
  const fill = useServerFn(adminFillStats);
  const [key, setKey] = useState("");
  const [day, setDay] = useState(todayISO());
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [rows, setRows] = useState<{ kind: string; league: string; updated_at: string }[]>([]);

  const refresh = async () => {
    try { setRows(await status({ data: { key, day } })); } catch (e) { setLog((l) => [...l, e instanceof Error ? e.message : "Failed"]); }
  };
  const run = async (leagues: readonly (typeof LEAGUES)[number][]) => {
    setBusy(true);
    for (const league of leagues) {
      try {
        const r = await sync({ data: { key, day, league } });
        setLog((l) => [...l, `${league.toUpperCase()}: saved ${r.saved.join(", ") || "nothing"}`]);
        if (r.saved.includes("props")) {
          let start = 0, total = 1, got = 0;
          while (start < total) {
            const f = await fill({ data: { key, day, league, start } });
            start = f.next; total = f.total; got += f.filled;
            if (f.next >= f.total) break;
          }
          setLog((l) => [...l, `${league.toUpperCase()}: player stats saved for ${got} of ${total} props`]);
        }
      } catch (e) {
        setLog((l) => [...l, `${league.toUpperCase()}: ${e instanceof Error ? e.message : "failed"}`]);
      }
    }
    setBusy(false);
    refresh();
  };

  return (
    <div className="mx-auto max-w-xl space-y-4 p-6">
      <h1 className="text-2xl font-bold">Admin — daily data sync</h1>
      <p className="text-sm text-muted-foreground">Pull live odds, props and trends once. Everyone then gets the saved copy for that day.</p>
      <input type="password" placeholder="Admin password" value={key} onChange={(e) => setKey(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2" />
      <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2" />
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || !key} onClick={() => run(LEAGUES)} className="rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50">
          {busy ? "Syncing…" : "Sync all sports"}
        </button>
        {LEAGUES.map((l) => (
          <button key={l} disabled={busy || !key} onClick={() => run([l])} className="rounded-md border px-3 py-2 text-sm disabled:opacity-50">{l.toUpperCase()}</button>
        ))}
        <button disabled={!key} onClick={refresh} className="rounded-md border px-3 py-2 text-sm disabled:opacity-50">Show saved</button>
      </div>
      {log.length > 0 && <ul className="space-y-1 rounded-md border p-3 text-sm">{log.map((m, i) => <li key={i}>{m}</li>)}</ul>}
      {rows.length > 0 && (
        <ul className="space-y-1 rounded-md border p-3 text-sm">
          {rows.map((r) => <li key={r.kind + r.league}>{r.league.toUpperCase()} {r.kind} — {new Date(r.updated_at).toLocaleTimeString()}</li>)}
        </ul>
      )}
    </div>
  );
}

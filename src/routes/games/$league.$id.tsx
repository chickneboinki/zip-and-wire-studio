import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";
import { DataNotice, OddsButton, Pills, TeamBadge } from "@/components/app/ui";
import { fmtDay, fmtTime } from "@/lib/dates";
import { getGame } from "@/lib/odds.functions";
import { bookName, LEAGUES, type LeagueId } from "@/lib/sports";
import { getGameLive, getInjuries, getTeamForm } from "@/lib/stats.functions";

const q = (league: LeagueId, id: string) => {
  const day = id.split("-").slice(1, 4).join("-");
  return queryOptions({ queryKey: ["game", league, id], queryFn: () => getGame({ data: { league, id, day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : new Date().toISOString().slice(0, 10) } }), refetchInterval: 60_000 });
};

export const Route = createFileRoute("/games/$league/$id")({
  loader: async ({ context, params }) => {
    const league = LEAGUES.find((l) => l.id === params.league)?.id;
    if (!league) throw notFound();
    const res = await context.queryClient.ensureQueryData(q(league, params.id));
    if (!res.game) throw notFound();
    return { league };
  },
  head: () => ({ meta: [{ title: "Matchup — Edgeline" }, { name: "description", content: "Odds from every sportsbook, recent form and insights." }, { property: "og:title", content: "Matchup — Edgeline" }, { property: "og:description", content: "Odds from every sportsbook, recent form and insights." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  notFoundComponent: () => <div className="p-10 text-center font-bold">This game isn't available anymore. <Link to="/" className="text-primary">Back to games</Link></div>,
  errorComponent: () => <div className="p-10 text-center font-bold">Couldn't load this game.</div>,
  component: GamePage,
});

function GamePage() {
  const params = Route.useParams();
  const { league } = Route.useLoaderData();
  const { data } = useSuspenseQuery(q(league, params.id));
  const g = data.game;
  const [range, setRange] = useState<"5" | "10" | "20">("10");
  const homeName = g?.home.name ?? "";
  const { data: fullForm = [] } = useQuery({ queryKey: ["form", league, homeName], queryFn: () => getTeamForm({ data: { league, team: homeName } }), enabled: !!homeName, staleTime: 10 * 60_000 });
  const { data: injuries = [] } = useQuery({ queryKey: ["injuries", league], queryFn: () => getInjuries({ data: { league } }), staleTime: 15 * 60_000 });
  if (!g) return null;
  const form = fullForm.slice(0, Number(range));
  const gameInjuries = injuries.filter((i) => i.team === g.home.name || i.team === g.away.name);
  const overs = form.filter((f) => f.a + f.b > (g.lines[0]?.total?.over.point ?? Infinity)).length;
  const wins = form.filter((f) => f.a > f.b).length;
  const match = `${g.away.abbr} @ ${g.home.abbr}`;
  return (
    <div>
      <div className="bg-hero">
        <div className="mx-auto max-w-4xl px-4 py-6 text-center">
          <div className="flex justify-between"><Link to="/" search={{ league }} aria-label="Close" className="grid size-9 place-items-center rounded-full bg-card/80"><X className="size-4" /></Link><DataNotice live={data.live} /></div>
          <div className="mt-2 flex justify-center gap-2"><TeamBadge abbr={g.away.abbr} /><TeamBadge abbr={g.home.abbr} /></div>
          <h1 className="mt-3 font-display text-2xl font-extrabold md:text-3xl">{g.away.name} vs {g.home.name}</h1>
          {g.status && g.status.state !== "pre" && <p className="mt-3 font-display text-3xl font-black">{g.away.abbr} {g.status.awayScore ?? "–"} <span className="text-muted-foreground">·</span> {g.status.homeScore ?? "–"} {g.home.abbr}</p>}
          <p className="text-sm text-muted-foreground">{g.status && g.status.state !== "pre" ? `${g.status.detail} · ` : ""}{fmtDay(g.commence)} · {fmtTime(g.commence)}</p>
        </div>
      </div>
      <div className="mx-auto grid max-w-4xl gap-6 px-4 py-6 md:grid-cols-[1fr_320px]">
        <section>
          <h2 className="mb-3 font-display text-lg font-bold">Odds by sportsbook</h2>
          <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="p-2 text-left">Book</th><th className="p-2">{g.away.abbr} ML</th><th className="p-2">{g.home.abbr} ML</th>{g.lines.some((l) => l.ml?.draw !== undefined) && <th className="p-2">Draw</th>}<th className="p-2">Over</th><th className="p-2">Under</th></tr></thead>
              <tbody>
                {g.lines.map((l) => (
                  <tr key={l.book} className="border-t">
                    <td className="p-2 font-bold">{bookName(l.book)}</td>
                    <td className="p-2 text-center">{l.ml && <OddsButton id={`${g.id}-${l.book}-mla`} label={`${g.away.abbr} ML`} detail={match} price={l.ml.away} book={l.book} />}</td>
                    <td className="p-2 text-center">{l.ml && <OddsButton id={`${g.id}-${l.book}-mlh`} label={`${g.home.abbr} ML`} detail={match} price={l.ml.home} book={l.book} />}</td>
                    {l.ml?.draw !== undefined && <td className="p-2 text-center"><OddsButton id={`${g.id}-${l.book}-d`} label="Draw" detail={match} price={l.ml.draw} book={l.book} /></td>}
                    <td className="p-2 text-center">{l.total && <OddsButton id={`${g.id}-${l.book}-o`} label={`Over ${l.total.over.point}`} detail={match} price={l.total.over.price} book={l.book} />}</td>
                    <td className="p-2 text-center">{l.total && <OddsButton id={`${g.id}-${l.book}-u`} label={`Under ${l.total.under.point}`} detail={match} price={l.total.under.price} book={l.book} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {g.status && g.status.state !== "pre" && <LivePlayerStats league={league} id={g.espnId ?? g.id} state={g.status.state} />}
          <h2 className="mt-6 mb-2 font-display text-lg font-bold">Insights</h2>
          <div className="space-y-2">
            {form.length > 0 ? <>
              <p className="rounded-xl border bg-card p-3 font-bold">{g.home.name} are {wins}-{form.length - wins} in their last {form.length} games.</p>
              {g.lines[0]?.total && <p className="rounded-xl border bg-card p-3 font-bold">The over {g.lines[0].total.over.point} hit in {overs} of {g.home.name}' last {form.length} games.</p>}
            </> : <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">No recent results found.</p>}
          </div>
          <h2 className="mt-6 mb-2 font-display text-lg font-bold">Injuries</h2>
          {gameInjuries.length === 0 ? <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">No reported injuries for these teams.</p> : (
            <ul className="divide-y rounded-2xl border bg-card text-sm shadow-card">{gameInjuries.map((i, k) => (
              <li key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 px-3 py-2"><div className="min-w-0"><p className="truncate font-bold">{i.player} <span className="text-muted-foreground">{i.position}</span></p><p className="truncate text-xs text-muted-foreground">{i.team}{i.detail ? ` · ${i.detail}` : ""}</p></div><span className={`font-bold ${i.status === "Out" ? "text-destructive" : "text-warning"}`}>{i.status}</span></li>
            ))}</ul>
          )}
        </section>
        <aside>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-lg font-bold">{g.home.abbr} form</h2><Pills items={[{ id: "5", label: "L5" }, { id: "10", label: "L10" }, { id: "20", label: "L20" }]} value={range} onChange={setRange} /></div>
          <ul className="divide-y rounded-2xl border bg-card text-sm shadow-card">
            {form.map((f, i) => (
              <li key={i} className="grid grid-cols-[48px_1fr_24px_40px] items-center gap-2 px-3 py-2">
                <span className="text-muted-foreground">{f.date.slice(5, 10).replace("-", "/")}</span><span className="font-bold">{f.home ? "vs" : "@"} {f.opp}</span>
                <span className={f.a > f.b ? "font-bold text-success" : f.a === f.b ? "font-bold text-warning" : "font-bold text-destructive"}>{f.a > f.b ? "W" : f.a === f.b ? "D" : "L"}</span>
                <span className="text-right font-bold tabular-nums">{f.a}:{f.b}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Results and injuries from ESPN.</p>
        </aside>
      </div>
    </div>
  );
}

function LivePlayerStats({ league, id, state }: { league: LeagueId; id: string; state: "in" | "post" }) {
  const { data, isPending } = useQuery({
    queryKey: ["live-box", league, id],
    queryFn: () => getGameLive({ data: { league, id } }),
    refetchInterval: state === "in" ? 30_000 : false,
    staleTime: state === "in" ? 20_000 : 10 * 60_000,
  });
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">{state === "in" ? "Live player stats" : "Player stats"}</h2>
        {state === "in" && <span className="inline-flex items-center gap-1.5 text-xs font-bold text-success"><span className="size-2 animate-pulse rounded-full bg-success" />Updating</span>}
      </div>
      {isPending ? <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Loading the box score…</p> : !data?.players.length ? <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Player stats will appear as the box score becomes available.</p> : (
        <ul className="divide-y rounded-2xl border bg-card shadow-card">
          {data.players.map((p, i) => (
            <li key={`${p.id}-${i}`} className="p-3">
              <div className="flex items-center justify-between gap-3"><p className="truncate text-sm font-extrabold">{p.name}</p><p className="shrink-0 text-xs font-bold text-muted-foreground">{p.team} · {p.position}</p></div>
              <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                {p.stats.map((s, j) => <div key={`${s.label}-${j}`} className="rounded-lg bg-muted px-1 py-1.5"><p className="text-[10px] font-bold text-muted-foreground">{s.label}</p><p className="text-sm font-extrabold tabular-nums">{s.value}</p></div>)}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Score and player box stats from ESPN.</p>
    </section>
  );
}

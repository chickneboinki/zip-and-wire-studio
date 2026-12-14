import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { insight } from "@/lib/prop-insight";
import { InsightBadges } from "@/components/app/insight-badges";
import { X } from "lucide-react";
import { useState } from "react";
import { OddsButton, Pills } from "@/components/app/ui";
import { hitRate, type Side } from "@/lib/props-math";
import { bookName, LEAGUES, type LeagueId } from "@/lib/sports";
import { sportsLiveQuery } from "@/lib/live-queries";
import { matchingGame, boxStat, propProgress } from "@/lib/live-props";
import { todayISO } from "@/lib/dates";
import { logQuery, propsQuery, teamTableQuery } from "@/lib/props-queries";

const isLeague = (v: unknown): v is LeagueId => LEAGUES.some((l) => l.id === v);

export const Route = createFileRoute("/props/$id")({
  validateSearch: (s: Record<string, unknown>): { league?: LeagueId; side?: Side; day?: string } => ({
    ...(typeof s["day"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s["day"]) ? { day: s["day"] } : {}),
    ...(isLeague(s["league"]) ? { league: s["league"] } : {}),
    ...(s["side"] === "Over" || s["side"] === "Under" ? { side: s["side"] } : {}),
  }),
  loaderDeps: ({ search }) => ({ league: search.league ?? "nba", day: search.day ?? "" }),
  loader: async ({ context, params, deps }) => {
    const res = await context.queryClient.ensureQueryData(propsQuery(deps.league, deps.day));
    const prop = res.props.find((p) => p.id === params.id);
    if (!prop) throw notFound();
    if (!prop.history?.length) await context.queryClient.ensureQueryData(logQuery(prop.league, prop.player, prop.marketKey)).catch(() => null);
    return { title: `${prop.player} ${prop.market}` };
  },
  head: ({ loaderData }) => ({ meta: [{ title: loaderData ? `${loaderData.title} — Edgeline` : "Player prop — Edgeline" }, { name: "description", content: "Real game log, hit rates and every book's price for this player prop." }, { property: "og:title", content: "Player prop — Edgeline" }, { property: "og:description", content: "Real game log, hit rates and every book's price for this player prop." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  notFoundComponent: () => <div className="p-10 text-center font-bold">This prop isn't available anymore. <Link to="/props" className="text-primary">Back to props</Link></div>,
  errorComponent: () => <div className="p-10 text-center font-bold">Couldn't load this prop.</div>,
  component: PropPage,
});

function PropPage() {
  const { id } = Route.useParams();
  const { league = "nba", side: initial = "Over", day = "" } = Route.useSearch();
  const { data } = useSuspenseQuery(propsQuery(league, day));
  const { data: liveData } = useQuery(sportsLiveQuery(league, day || todayISO()));
  const p = data.props.find((x) => x.id === id);
  const { data: remoteLog } = useQuery({ ...logQuery(league, p?.player ?? "", p?.marketKey ?? ""), enabled: !!p && !p.history?.length });
  const [n, setN] = useState<"5" | "10" | "20">("10");
  const [side, setSide] = useState<Side>(initial);
  const { data: table = [] } = useQuery(teamTableQuery(league));
  if (!p) return <p className="p-10">This prop is no longer available.</p>;
  const current = matchingGame(liveData?.games ?? [], p);
  if (current?.status?.state === "post") return <div className="p-10"><p>FINAL · This game has ended. Its props are no longer active.</p><Link to="/props" search={{ league }}>Back to props</Link></div>;
  const actual = boxStat(liveData?.boxes[current?.id ?? ""]?.[p.player], p.marketKey);
  const log = p.history?.length ? { team: p.team ?? "", position: p.position ?? "", games: p.history } : remoteLog;
  const ins = insight(p, side, log, table);
  const quote = side === "Over" ? p.over : p.under;
  const all = log?.games ?? [];
  const games = all.slice(0, Number(n)).reverse();
  const values = all.map((g) => g.value);
  const max = Math.max(p.line * 1.6, ...games.map((g) => g.value), 1);
  const hit = (v: number) => (side === "Over" ? v > p.line : v < p.line);
  const avg = games.length ? games.reduce((a, g) => a + g.value, 0) / games.length : 0;
  const rate = (k?: number) => hitRate(values, p.line, side, k);
  return (
    <div>
      <div className="bg-hero"><div className="mx-auto max-w-4xl px-4 py-6 text-center">
        <Link to="/props" search={{ league, ...(day ? { day } : {}) }} aria-label="Close" className="grid size-9 place-items-center rounded-full bg-card/80"><X className="size-4" /></Link>
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-card font-display text-xl font-black">{p.player.split(" ").map((x) => x[0]).join("").slice(0, 3)}</span>
        <h1 className="mt-3 font-display text-2xl font-extrabold md:text-3xl">{p.player} <span className="text-base text-muted-foreground">{log?.position}</span></h1>
        <p className="text-sm text-muted-foreground">{log?.team ? `${log.team} · ` : ""}{p.matchup} · {p.market}</p>
      </div></div>
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-6">
        <p className="text-sm font-bold">{current?.status?.state === "in" ? `LIVE · ${current.status.detail} · ${propProgress(actual, p.line, side)}` : current?.status?.state === "pre" ? "Scheduled" : "Live status unavailable"}</p>
        {current?.status?.state === "in" && <p className="text-xs text-muted-foreground">Historical hit rates and saved odds are not a verified live offer or live win probability.</p>}
        <Pills items={[{ id: "Over", label: `Over ${p.line}` }, { id: "Under", label: `Under ${p.line}` }]} value={side} onChange={setSide} />
        {quote ? <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-ink p-4 text-ink-foreground">
          <div><p className="font-display text-xl font-extrabold">{p.market} {side} {p.line}</p><p className="text-sm opacity-70">Best price at {bookName(quote.book)}</p></div>
          <OddsButton id={`prop-${p.id}-${side}`} label={`${p.player} ${side} ${p.line} ${p.market}`} detail={p.matchup} price={quote.price} book={quote.book} className="text-foreground" />
        </div> : p.projection && <div className="rounded-2xl border bg-card p-4"><p className="font-display text-xl font-extrabold">{p.market} projection: {p.line}</p><p className="mt-1 text-sm text-muted-foreground">Based on {p.seasonAvg === undefined ? "sample data" : `a season average of ${p.seasonAvg.toFixed(1)}`}. Not a sportsbook price.</p></div>}
        <div className="grid grid-cols-4 gap-2 text-center">
          {([["L5", rate(5)], ["L10", rate(10)], ["L20", rate(20)], ["All", rate()]] as const).map(([k, v]) => (
            <div key={k} className="rounded-xl border bg-card p-2"><p className="text-xs font-bold text-muted-foreground">{k}</p><p className={`font-display text-lg font-extrabold ${(v ?? 0) >= 60 ? "text-success" : ""}`}>{v === null ? "—" : `${v}%`}</p></div>
          ))}
        </div>
        <section className="rounded-2xl border bg-card p-4 shadow-card">
          <h2 className="font-display text-lg font-bold">Matchup & Edgeline score</h2>
          <div className="mt-2"><InsightBadges i={ins} /></div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-muted p-2"><p className="text-xs font-bold text-muted-foreground">Score</p><p className="font-display text-lg font-extrabold">{ins.model ? ins.model.score : "—"}</p></div>
            <div className="rounded-xl bg-muted p-2"><p className="text-xs font-bold text-muted-foreground">EV</p><p className={`font-display text-lg font-extrabold ${(ins.model?.ev ?? 0) > 0 ? "text-success" : ""}`}>{ins.model?.ev == null ? "—" : `${ins.model.ev > 0 ? "+" : ""}${(ins.model.ev * 100).toFixed(1)}%`}</p></div>
            <div className="rounded-xl bg-muted p-2"><p className="text-xs font-bold text-muted-foreground">vs {ins.opp?.abbr ?? "opp"}</p><p className="font-display text-lg font-extrabold">{ins.rates.vsOpp === null ? "—" : `${ins.rates.vsOpp}%`}</p><p className="text-[10px] text-muted-foreground">{ins.vsOppN} games</p></div>
          </div>
          {ins.opp && <p className="mt-3 text-xs text-muted-foreground">{ins.opp.name} defense ranks #{ins.opp.defRank} of {ins.teams}, allowing {ins.opp.papg.toFixed(1)} pts over its last 10 ({ins.opp.record}).</p>}
        </section>
        <section className="rounded-2xl border bg-card p-4 shadow-card">
          <div className="mb-4 flex items-center justify-between"><div><h2 className="font-display text-lg font-bold">Game log</h2><p className="text-xs text-muted-foreground">Avg {avg.toFixed(1)}</p></div><Pills items={[{ id: "5", label: "L5" }, { id: "10", label: "L10" }, { id: "20", label: "L20" }]} value={n} onChange={setN} /></div>
          {games.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No recent games found for this player.</p> : <>
            <div className="relative flex h-56 items-end gap-1 border-b">
              <div className="absolute inset-x-0 border-t-2 border-dashed border-foreground/40" style={{ bottom: `${(p.line / max) * 100}%` }}><span className="absolute -top-5 left-0 text-xs font-bold">{p.line}</span></div>
              {games.map((g, i) => (
                <div key={i} className="flex h-full flex-1 flex-col justify-end text-center">
                  <span className="text-xs font-bold">{g.value}</span>
                  <div className={`rounded-t-md ${hit(g.value) ? "bg-success" : "bg-destructive/70"}`} style={{ height: `${(g.value / max) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-1">{games.map((g, i) => <div key={i} className="flex-1 text-center text-[10px] text-muted-foreground">{g.date.slice(5, 10).replace("-", "/")}<br />{g.opp}</div>)}</div>
          </>}
        </section>
        {p.books.length > 0 && <section className="rounded-2xl border bg-card shadow-card">
          <h2 className="p-4 pb-2 font-display text-lg font-bold">{p.projection ? "Edgeline odds" : "Every book"}</h2>
          <ul className="divide-y text-sm">{p.books.map((b) => <li key={b.book} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-2"><span className="font-bold">{bookName(b.book)}</span>
            {b.over !== undefined ? <OddsButton id={`prop-${p.id}-Over-${b.book}`} label={`${p.player} Over ${p.line} ${p.market}`} detail={p.matchup} price={b.over} book={b.book} /> : <span />}
            {b.under !== undefined ? <OddsButton id={`prop-${p.id}-Under-${b.book}`} label={`${p.player} Under ${p.line} ${p.market}`} detail={p.matchup} price={b.under} book={b.book} /> : <span />}</li>)}</ul>
        </section>}
        <p className="text-xs text-muted-foreground">{p.projection ? "Edgeline odds come from our own projection model, not a sportsbook. Game logs and season averages come from ESPN." : "Game logs from ESPN. Lines from The Odds API."}</p>
      </div>
    </div>
  );
}

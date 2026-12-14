import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueries, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { RefreshCw, SlidersHorizontal, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { DataNotice, Empty, LeagueTabs, BookTabs, OddsButton, PageHeader, Pills, DayPicker, ResultBadge } from "@/components/app/ui";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { fmtDay, fmtTime, todayISO } from "@/lib/dates";
import { milestoneRate, suggestedMilestone, type Side } from "@/lib/props-math";
import { insight, type Insight } from "@/lib/prop-insight";
import { InsightBadges } from "@/components/app/insight-badges";
import { formatAmerican } from "@/lib/odds-math";
import { logQuery, propsQuery, teamTableQuery } from "@/lib/props-queries";
import { bookName, LEAGUES, type BookId, type LeagueId } from "@/lib/sports";
import { sportsLiveQuery } from "@/lib/live-queries";
import { activeProp, matchingGame, boxStat, propProgress, gradeProp } from "@/lib/live-props";
import type { GameStatus } from "@/lib/sports";
import type { LiveProp } from "@/lib/stats.server";

const isLeague = (v: unknown): v is LeagueId => LEAGUES.some((l) => l.id === v);
type Range = "5" | "10" | "20";
type Sort = "score" | "hit" | "odds" | "time";
const rangeKey = { "5": "l5", "10": "l10", "20": "l20" } as const;

export const Route = createFileRoute("/props/")({
  validateSearch: (s: Record<string, unknown>): { league?: LeagueId; day?: string; liveOnly?: boolean; milestones?: boolean } => ({
    ...(s["liveOnly"] === true ? { liveOnly: true } : {}),
    ...(s["milestones"] === true ? { milestones: true } : {}),
    ...(isLeague(s["league"]) ? { league: s["league"] } : {}),
    ...(typeof s["day"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s["day"]) ? { day: s["day"] } : {}),
  }),
  loaderDeps: ({ search }) => ({ league: search.league ?? "nba", day: search.day ?? "" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(propsQuery(deps.league, deps.day)),
  head: () => ({ meta: [{ title: "Player props — Edgeline" }, { name: "description", content: "Live player prop lines with real hit rates from recent games." }, { property: "og:title", content: "Player props — Edgeline" }, { property: "og:description", content: "Live player prop lines with real hit rates from recent games." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  errorComponent: () => <div className="p-10 text-center font-bold">Couldn't load props.</div>,
  notFoundComponent: () => <div className="p-10 text-center font-bold">Not found.</div>,
  component: PropsPage,
});

function PropsPage() {
  const { league = "nba", day = "", liveOnly = false, milestones = false } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data } = useSuspenseQuery(propsQuery(league, day));
  const { data: liveData } = useQuery(sportsLiveQuery(league, day || todayISO()));
  const pastDay = !!day && day < todayISO();
  const [game, setGame] = useState("all");
  const matchups = [...new Set(data.props.map((p) => p.matchup))];
  const { data: table = [] } = useQuery(teamTableQuery(league));
  const [q, setQ] = useState("");
  const [range, setRange] = useState<Range>("10");
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<Side | "All">("All");
  const [plusOnly, setPlusOnly] = useState(false);
  const [hotOnly, setHotOnly] = useState(false);
  const [favOnly, setFavOnly] = useState(false);
  const [plusEv, setPlusEv] = useState(false);
  const [minHit, setMinHit] = useState("0");
  const [sort, setSort] = useState<Sort>("score");
  const [markets, setMarkets] = useState<string[]>([]);
  const [book, setBook] = useState<BookId>("fanduel");
  const books = [book]; // single sportsbook — never mix FD + DK prices
  const allMarkets = [...new Set(data.props.map((p) => p.market))];
    const [shown, setShown] = useState(60);
  const visible = useMemo(() => new Set(data.props.filter((p) => (game === "all" || p.matchup === game) && `${p.player} ${p.market}`.toLowerCase().includes(q.toLowerCase())).slice(0, minHit === "0" ? shown : Math.max(shown, 200)).map((p) => p.id)), [data.props, game, q, shown, minHit]);
  const logs = useQueries({ queries: data.props.map((p) => ({ ...logQuery(p.league, p.player, p.marketKey), enabled: !p.history?.length && !!p.marketKey && visible.has(p.id) })) });
  const rows = data.props.map((p, i) => {
    const log = p.history?.length ? { team: p.team ?? "", position: p.position ?? "", games: p.history } : logs[i]?.data;
    // "All" shows each prop on its suggested side: whichever of Over/Under rates better.
    const pick = (): { s: Side; i: Insight } => {
      if (side !== "All") return { s: side, i: insight(p, side, log, table, books) };
      const o = insight(p, "Over", log, table, books), u = insight(p, "Under", log, table, books);
      const sc = (x: Insight) => (x.quote || p.projection ? (x.model?.score ?? x.rates[rangeKey[range]] ?? -1) : -2);
      return sc(u) > sc(o) ? { s: "Under", i: u } : { s: "Over", i: o };
    };
    const { s: rowSide, i: ins } = pick();
    const currentGame = matchingGame(liveData?.games ?? [], p);
    const actual = boxStat(liveData?.boxes[currentGame?.id ?? ""]?.[p.player], p.marketKey);
    const graded = p.result ?? (currentGame?.status?.state === "post" ? gradeProp(actual, p.line) ?? undefined : undefined);
    return { p: graded ? { ...p, result: graded } : p, status: currentGame?.status, actual, side: rowSide, values: (log?.games ?? []).map((g) => g.value), loading: !p.history?.length && visible.has(p.id) && (logs[i]?.isFetching ?? false), i: ins };
  });
  const hitOf = (r: (typeof rows)[number]) => milestones ? milestoneRate(r.values, suggestedMilestone(r.p.line, r.p.alts).line, Number(range)) : r.i.rates[rangeKey[range]];
  const list = rows
    .filter(({ p, status }) => (pastDay ? !liveOnly && (!!p.result || status?.state === "post") : !p.result && activeProp(status?.state, liveOnly)) && (!milestones || (book === "fanduel" && !!p.alts?.length)))
    .filter(({ p }) => game === "all" || p.matchup === game)
    .filter(({ p }) => `${p.player} ${p.market}`.toLowerCase().includes(q.toLowerCase()))
    .filter(({ p, i }) => (milestones || p.projection || (i.quote && i.quote.book === book)) && (!plusOnly || (i.quote?.price ?? -Infinity) > 0) && (markets.length === 0 || markets.includes(p.market)))
    .filter((r) => (!hotOnly || r.i.heat === "hot") && (!favOnly || r.i.grade === "favorable") && (!plusEv || (r.i.model?.ev ?? -1) > 0) && (minHit === "0" || (hitOf(r) ?? 0) >= Number(minHit)))
    .sort((a, b) => sort === "score" ? (b.i.model?.score ?? -1) - (a.i.model?.score ?? -1)
      : sort === "hit" ? (hitOf(b) ?? -1) - (hitOf(a) ?? -1)
      : sort === "odds" ? (b.i.quote?.price ?? -9999) - (a.i.quote?.price ?? -9999)
      : a.p.commence.localeCompare(b.p.commence));
  const active = [plusOnly, hotOnly, favOnly, plusEv, minHit !== "0"].filter(Boolean).length + markets.length + 1;
  const loadingCount = logs.filter((l) => l.isFetching).length;
  const qc = useQueryClient();
  const [pulling, setPulling] = useState(false);
  const pull = async () => {
    setPulling(true);
    try {
      await qc.invalidateQueries({ queryKey: ["props", league, day] });
      await qc.refetchQueries({ queryKey: ["playerlog", league], predicate: (q) => q.state.status === "error" || !q.state.data });
    } finally { setPulling(false); }
  };
  const reset = () => { navigate({ to: ".", search: (prev) => ({ ...prev, liveOnly: false, milestones: false }) }); setPlusOnly(false); setHotOnly(false); setFavOnly(false); setPlusEv(false); setMinHit("0"); setMarkets([]); setBook("fanduel"); };
  const leagueLabel = LEAGUES.find((l) => l.id === league)?.label;
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-sm font-bold ${on ? "border-primary bg-primary text-primary-foreground" : ""}`;
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, v: string) => set((x) => (x.includes(v) ? x.filter((y) => y !== v) : [...x, v]));
  return (
    <>
      <PageHeader title="Props" right={<DataNotice live={data.live} error={data.error} />}>
        <LeagueTabs value={league} onChange={(l) => navigate({ to: ".", search: (prev) => ({ ...prev, league: l }) })} />
        <div className="mt-2">
          <BookTabs value={book} onChange={setBook} />
        </div>
      </PageHeader>
      <div className="mx-auto max-w-6xl px-4">
        <div className="sticky top-0 z-30 -mx-4 space-y-3 border-b bg-background/90 px-4 py-3 backdrop-blur md:top-14">
          <DayPicker value={day || todayISO()} onChange={(d) => { setGame("all"); navigate({ to: ".", search: (prev) => ({ ...prev, day: d }) }); }} />
          {matchups.length > 1 && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto">
              {["all", ...matchups].map((m) => <button key={m} onClick={() => setGame(m)} className={`shrink-0 ${chip(game === m)}`}>{m === "all" ? "All games" : m}</button>)}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex min-w-48 flex-1 items-center gap-2 rounded-full border bg-card px-4 py-2"><Search className="size-4 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players…" className="w-full bg-transparent text-sm outline-hidden" /></label>
            <button onClick={pull} disabled={pulling} className="flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm font-bold disabled:opacity-60"><RefreshCw className={`size-4 ${pulling || loadingCount > 0 ? "animate-spin" : ""}`} />{pulling ? "Pulling…" : "Pull stats"}</button>
            <button onClick={() => setOpen(true)} className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"><SlidersHorizontal className="size-4" />Filters{active > 0 && ` · ${active}`}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Pills items={[{ id: "All", label: "All" }, { id: "Over", label: "Over" }, { id: "Under", label: "Under" }]} value={side} onChange={setSide} />
            <Pills items={[{ id: "5", label: "L5" }, { id: "10", label: "L10" }, { id: "20", label: "L20" }]} value={range} onChange={setRange} />
            <button onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, liveOnly: !liveOnly }) })} className={chip(liveOnly)}>Live games only</button>
            <button onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, milestones: !milestones }) })} className={chip(milestones)}>Milestones only</button>
            <button onClick={() => setHotOnly((v) => !v)} className={chip(hotOnly)}>🔥 Hot</button>
            <button onClick={() => setFavOnly((v) => !v)} className={chip(favOnly)}>Favorable matchup</button>
            <button onClick={() => setPlusEv((v) => !v)} className={chip(plusEv)}>+EV</button>
            <button onClick={() => { const on = !(minHit === "100" && range === "5"); setRange("5"); setMinHit(on ? "100" : "0"); }} className={chip(minHit === "100" && range === "5")}>💯 L5</button>
            <button onClick={() => { const on = !(minHit === "100" && range === "10"); setRange("10"); setMinHit(on ? "100" : "0"); }} className={chip(minHit === "100" && range === "10")}>💯 L10</button>
          </div>
        </div>
        <p className="pt-3 text-xs text-muted-foreground">{liveData?.available ? "Live status and stats refresh every minute. Ended-game props are hidden." : "Live status unavailable — completed games cannot be verified yet."} Live-game prices below may be saved pregame lines, not confirmed in-play offers. L5/L10 describe past games, not a live win chance.</p>
        {loadingCount > 0 && <p className="pt-3 text-xs font-bold text-muted-foreground">Crunching game logs… {loadingCount} left</p>}
        {list.length === 0 ? <Empty title={`There are currently no active player props for ${leagueLabel} matching your filters`} /> : (
          <div className="grid gap-3 py-4 lg:grid-cols-2">{list.slice(0, shown).map(({ p, i, loading, values, status, actual, side: s }) => <PropCard key={p.id} p={p} side={s} range={range} i={i} loading={loading} day={day} values={values} status={status} actual={actual} milestones={milestones} />)}</div>
        )}
        {list.length > shown && <button onClick={() => setShown((n) => n + 60)} className="mb-4 w-full rounded-xl border py-2.5 text-sm font-bold">Show more ({list.length - shown} left)</button>}
        <p className="pb-6 text-xs text-muted-foreground">{data.live ? "Lines from The Odds API. Hit rates, streaks and defense ranks from real games (ESPN). Edgeline score blends recent hit rate with the books' no-vig price, adjusted for matchup." : "Season-average projections use current ESPN rosters and stats; sample lines are clearly labeled and are not sportsbook prices."}</p>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="overflow-y-auto">
          <SheetHeader><SheetTitle>Current filters</SheetTitle></SheetHeader>
          <div className="space-y-6 px-4 pb-6">
            <label className="flex items-center justify-between text-sm font-bold">Live games only<Switch checked={liveOnly} onCheckedChange={(v) => navigate({ to: ".", search: (prev) => ({ ...prev, liveOnly: v }) })} /></label>
            <label className="flex items-center justify-between text-sm font-bold">Milestones only<Switch checked={milestones} onCheckedChange={(v) => navigate({ to: ".", search: (prev) => ({ ...prev, milestones: v }) })} /></label>
            <div><p className="mb-2 text-sm font-bold">Sort by</p><div className="flex flex-wrap gap-2">{([["score", "Edgeline score"], ["hit", "Hit rate"], ["odds", "Best odds"], ["time", "Start time"]] as const).map(([k, l]) => <button key={k} onClick={() => setSort(k)} className={chip(sort === k)}>{l}</button>)}</div></div>
            <div><p className="mb-2 text-sm font-bold">Minimum hit rate (L{range})</p><div className="flex flex-wrap gap-2">{["0", "60", "70", "80", "100"].map((v) => <button key={v} onClick={() => setMinHit(v)} className={chip(minHit === v)}>{v === "0" ? "Any" : v === "100" ? "100%" : `${v}%+`}</button>)}</div></div>
            <div><p className="mb-2 text-sm font-bold">Markets</p><div className="flex flex-wrap gap-2">{allMarkets.map((m) => <button key={m} onClick={() => toggle(setMarkets, m)} className={chip(markets.includes(m))}>{m}</button>)}</div></div>
            <div><p className="mb-2 text-sm font-bold">Sportsbook</p><p className="text-xs text-muted-foreground">Use the FanDuel / DraftKings tabs above. Odds stay on one book only.</p></div>
            <label className="flex items-center justify-between text-sm font-bold">Hot streaks only<Switch checked={hotOnly} onCheckedChange={setHotOnly} /></label>
            <label className="flex items-center justify-between text-sm font-bold">Favorable matchups only<Switch checked={favOnly} onCheckedChange={setFavOnly} /></label>
            <label className="flex items-center justify-between text-sm font-bold">Positive EV only<Switch checked={plusEv} onCheckedChange={setPlusEv} /></label>
            <label className="flex items-center justify-between text-sm font-bold">Plus-money only<Switch checked={plusOnly} onCheckedChange={setPlusOnly} /></label>
            <div className="flex gap-2"><button onClick={reset} className="flex-1 rounded-xl border py-2.5 text-sm font-bold">Reset</button><button onClick={() => setOpen(false)} className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-bold text-primary-foreground">Show {list.length} results</button></div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function PropCard({ p, side, range, i, loading, day, values, status, actual, milestones }: { status: GameStatus | undefined; actual: number | null; milestones: boolean; p: LiveProp; side: Side; range: Range; i: Insight; loading: boolean; day: string; values: number[] }) {
  const quote = i.quote;
  if (!milestones && !quote && !p.projection) return null;
  const pct = i.rates[rangeKey[range]];
  const ev = i.model?.ev;
  return (
    <Link to="/props/$id" params={{ id: p.id }} search={{ league: p.league, side, ...(day ? { day } : {}) }} className={`rounded-2xl border bg-card p-3 shadow-card transition-colors hover:border-primary ${!milestones && p.line > 0.5 ? "grid grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)] gap-3" : "block"}`}>
      <div className="min-w-0">
      <p className="mb-2 text-xs font-bold">{status?.state === "in" ? `LIVE · ${status.detail}` : status?.state === "pre" ? "Scheduled" : status?.state === "post" || p.result ? "FINAL" : "Status unavailable"}</p>
      {status?.state === "in" && <p className="mb-2 text-sm font-bold text-primary">{propProgress(actual, milestones ? suggestedMilestone(p.line, p.alts).line : p.line, milestones ? "Milestone" : side)}</p>}
      {!milestones && <><div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <span className="grid size-11 place-items-center rounded-full bg-hero font-display font-black">{p.player.split(" ").map((x) => x[0]).join("").slice(0, 3)}</span>
        <div className="min-w-0"><p className="truncate font-extrabold">{p.player} – {p.market}</p><p className="text-sm text-muted-foreground">{side} {p.line} · {p.matchup}</p></div>
        {quote ? <OddsButton id={`prop-${p.id}-${side}`} label={`${p.player} ${side} ${p.line} ${p.market}`} detail={p.matchup} price={quote.price} book={quote.book} /> : <span className="rounded-md border px-2 py-1 text-xs font-extrabold text-muted-foreground">Projection</span>}
      </div>
      {p.result && <ResultBadge r={p.result} side={side} market={p.market} />}
      <div className="mt-2"><InsightBadges i={i} /></div>
      <div className="mt-2 grid grid-cols-4 gap-1 border-t pt-2 text-center text-[11px] font-bold text-muted-foreground">
        <span>{fmtDay(p.commence)} {fmtTime(p.commence)}</span>
        <span>L{range} {loading ? "…" : pct === null ? "—" : <span className={pct >= 60 ? "text-success" : "text-foreground"}>{pct}%</span>}</span>
        <span>Score {i.model ? <span className={i.model.score >= 60 ? "text-success" : "text-foreground"}>{i.model.score}</span> : "—"}</span>
        <span>EV {ev === null || ev === undefined ? "—" : <span className={ev > 0 ? "text-success" : "text-foreground"}>{ev > 0 ? "+" : ""}{(ev * 100).toFixed(1)}%</span>}</span>
      </div></>}
      {milestones && <p className="font-extrabold">{p.player} · {p.market} · {p.matchup}</p>}
      </div>
      {(milestones || p.line > 0.5) && <AltSide p={p} range={range} values={values} loading={loading} />}
      {!milestones && quote && <p className="sr-only">Best price {formatAmerican(quote.price)} at {bookName(quote.book)}</p>}
    </Link>
  );
}

function AltSide({ p, range, values, loading }: { p: LiveProp; range: Range; values: number[]; loading: boolean }) {
  const suggested = suggestedMilestone(p.line, p.alts);
  const [pick, setPick] = useState<{ line: number; price?: number } | null>(null);
  const m = pick ?? suggested;
  const pct = milestoneRate(values, m.line, Number(range));
  const rungs = p.alts ?? [];
  const label = `${p.player} ${m.line}+ ${p.market}`;
  return (
    <div className="flex min-w-0 flex-col justify-center gap-1.5 border-l-2 border-dashed pl-3" onClick={(e) => e.preventDefault()}>
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase text-muted-foreground">{pick ? "Your milestone" : "Suggested milestone"}</p>
        <p className="truncate text-sm font-extrabold">{m.line}+ {p.market}</p>
        <p className="text-[11px] font-bold text-muted-foreground">L{range} {loading ? "…" : pct === null ? "—" : <span className={pct >= 60 ? "text-success" : "text-foreground"}>{pct}%</span>}</p>
      </div>
      {m.price !== undefined ? <OddsButton id={`prop-${p.id}-alt-${m.line}`} label={label} detail={p.matchup} price={m.price} book="fanduel" /> : <span className="rounded-md border px-2 py-1 text-xs font-extrabold text-muted-foreground">No odds</span>}
      {rungs.length > 1 && <div className="no-scrollbar col-span-2 flex gap-1 overflow-x-auto">{rungs.map((r) => (
        <button key={r.line} type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPick(r); }} className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${r.line === m.line ? "border-primary bg-primary text-primary-foreground" : ""}`}>{r.line}+</button>
      ))}</div>}
    </div>
  );
}

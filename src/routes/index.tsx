import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { ChevronRight, Search } from "lucide-react";
import { useState } from "react";
import { DataNotice, HitBar, LeagueTabs, BookTabs, OddsButton, PageHeader, TeamBadge, DayPicker } from "@/components/app/ui";
import { fmtTime, todayISO } from "@/lib/dates";
import { getGames } from "@/lib/odds.functions";
import { best, isBookId, LEAGUES, type BookId, type Game, type LeagueId } from "@/lib/sports";
import { coverRate, marketWinProb, overRate } from "@/lib/model";

const isLeague = (v: unknown): v is LeagueId => LEAGUES.some((l) => l.id === v);
export const gamesQuery = (league: LeagueId, day: string) =>
  queryOptions({ queryKey: ["games", league, day], queryFn: () => getGames({ data: { league, day } }), refetchInterval: 60_000 });

export const Route = createFileRoute("/")({
  validateSearch: (s: Record<string, unknown>): { league?: LeagueId; day?: string; book?: BookId; status?: string } => ({
    ...(typeof s["status"] === "string" ? { status: s["status"] } : {}),
    ...(isLeague(s["league"]) ? { league: s["league"] } : {}),
    ...(typeof s["day"] === "string" ? { day: s["day"] } : {}),
    ...(isBookId(s["book"]) ? { book: s["book"] } : {}),
  }),
  loaderDeps: ({ search }) => ({ league: search.league ?? "nba", day: search.day ?? "" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(gamesQuery(deps.league, deps.day || todayISO())),
  head: () => ({
    meta: [
      { title: "Games & live odds — Edgeline" },
      { name: "description", content: "Today's games with the best money line, spread and total across sportsbooks." },
      { property: "og:title", content: "Games & live odds — Edgeline" },
      { property: "og:description", content: "Today's games with the best money line, spread and total across sportsbooks." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: () => <p className="p-10">Could not load games.</p>,
  notFoundComponent: () => <p className="p-10">Game not found.</p>,
  component: GamesPage,
});

function GamesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const league = search.league ?? "nba";
  const day = search.day ?? todayISO();
  const book: BookId = search.book ?? "fanduel";
  const { data } = useSuspenseQuery(gamesQuery(league, day));
  const [q, setQ] = useState("");
  const games = data.games.filter((g) => `${g.home.name} ${g.away.name}`.toLowerCase().includes(q.toLowerCase()) && (!search.status || search.status === "all" || g.status?.state === search.status));
  return (
    <>
      <PageHeader title="Games" right={<DataNotice live={data.live} error={data.error} />}>
        <LeagueTabs value={league} onChange={(l) => navigate({ to: ".", search: (p) => ({ ...p, league: l }) })} />
        <div className="mt-2">
          <BookTabs value={book} onChange={(b) => navigate({ to: ".", search: (p) => ({ ...p, book: b }) })} />
        </div>
      </PageHeader>
      <div className="mx-auto max-w-6xl px-4">
        <div className="sticky top-0 z-30 -mx-4 space-y-3 border-b bg-background/90 px-4 py-3 backdrop-blur md:top-14">
          <DayPicker value={day} onChange={(d) => navigate({ to: ".", search: (p) => ({ ...p, day: d }) })} />
          <div className="flex flex-wrap gap-2">{[["all", "All games"], ["pre", "Scheduled"], ["in", "Live"], ["post", "Final"]].map(([id, label]) => <button key={id} onClick={() => navigate({ to: ".", search: (p) => ({ ...p, status: id ?? "all" }) })} className={`rounded-full border px-3 py-1 text-sm font-bold ${(search.status ?? "all") === id ? "bg-primary text-primary-foreground" : ""}`}>{label}</button>)}</div>
          <label className="flex items-center gap-2 rounded-full border bg-card px-4 py-2">
            <Search className="size-4 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search teams…" className="w-full bg-transparent text-sm outline-hidden" />
          </label>
        </div>
        {games.length === 0 ? (
          <p className="py-20 text-center font-bold text-muted-foreground">No games for {LEAGUES.find((l) => l.id === league)?.label ?? "this sport"} on this day.</p>
        ) : (
          <div className="grid gap-4 py-4 lg:grid-cols-2">{games.map((g) => <GameCard key={g.id} g={g} book={book} />)}</div>
        )}
      </div>
    </>
  );
}

function GameCard({ g, book }: { g: Game; book: BookId }) {
  const ml = { h: best(g.lines, (l) => l.ml?.home, (v) => v, book), a: best(g.lines, (l) => l.ml?.away, (v) => v, book) };
  const sp = { h: best(g.lines, (l) => l.spread?.home, (v) => v.price, book), a: best(g.lines, (l) => l.spread?.away, (v) => v.price, book) };
  const ov = best(g.lines, (l) => l.total?.over, (v) => v.price, book);
  const un = best(g.lines, (l) => l.total?.under, (v) => v.price, book);
  const match = `${g.away.abbr} @ ${g.home.abbr}`;
  const pt = (n?: number) => (n === undefined ? "" : n > 0 ? `+${n}` : `${n}`);
  const win = g.model ?? marketWinProb(g.lines);
  const f = g.form;
  const l10 = (t?: { l10W: number; l10N: number }) => (t && t.l10N ? { pct: Math.round((t.l10W / t.l10N) * 100), note: `L10 ${t.l10W}-${t.l10N - t.l10W}` } : null);
  const cover = (t: { margins: number[] } | undefined, point?: number) => { const c = t && point !== undefined ? coverRate(t.margins, point) : null; return c === null ? null : { pct: c, note: `Covered ${c}% L${t?.margins.length}` }; };
  const totalRate = (over: boolean, line?: number) => { if (!f || line === undefined) return null; const o = overRate([...f.home.totals, ...f.away.totals], line); if (o === null) return null; const v = over ? o : 100 - o; return { pct: v, note: `${over ? "Over" : "Under"} hit ${v}% L10` }; };
  return (
    <article className="overflow-hidden rounded-2xl border bg-card shadow-card">
      <p className="px-4 pt-3 text-xs font-black text-primary">{g.status?.state === "in" ? "LIVE" : g.status?.state === "post" ? `FINAL · ${(g.status.homeScore ?? 0) === (g.status.awayScore ?? 0) ? "Tie" : `${(g.status.homeScore ?? 0) > (g.status.awayScore ?? 0) ? g.home.name : g.away.name} won`}` : g.status?.state === "pre" ? "Scheduled" : "Status unavailable"}</p>
      {g.status?.state === "in" && <p className="px-4 text-xs text-muted-foreground">Scores are live; listed prices and win estimates may be pregame, not confirmed live offers.</p>}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 p-4">
        <div className="flex min-w-0 items-center gap-2"><TeamBadge abbr={g.away.abbr} /><div className="min-w-0"><p className="truncate font-extrabold">{g.away.name}</p><p className="text-xs text-muted-foreground">{g.away.record}</p></div></div>
        <div className="text-center">
          <p className="font-extrabold">{g.status && g.status.state !== "pre" ? `${g.status.awayScore ?? "–"} - ${g.status.homeScore ?? "–"}` : fmtTime(g.commence)}</p>
          <p className="text-xs text-muted-foreground">{g.status && g.status.state !== "pre" ? g.status.detail : `${g.lines.length} books`}</p>
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2 text-right"><div className="min-w-0"><p className="truncate font-extrabold">{g.home.name}</p><p className="text-xs text-muted-foreground">{g.home.record}</p></div><TeamBadge abbr={g.home.abbr} /></div>
      </div>
      {win && g.status?.state !== "in" && g.status?.state !== "post" && (
        <div className="bg-muted px-4 py-2 text-xs font-bold">
          <div className="flex items-center justify-between"><span>{g.away.abbr} {pctOf(win.away)}%</span><span className="text-muted-foreground">Edgeline win chance{win.draw !== undefined ? ` · Draw ${pctOf(win.draw)}%` : ""}</span><span>{pctOf(win.home)}% {g.home.abbr}</span></div>
          <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-background"><div className="bg-foreground/70" style={{ width: `${win.away * 100}%` }} />{win.draw !== undefined && <div className="bg-muted-foreground/40" style={{ width: `${win.draw * 100}%` }} />}<div className="bg-primary" style={{ width: `${win.home * 100}%` }} /></div>
        </div>
      )}
      {g.status?.state !== "post" && <div className="space-y-3 p-4">
        <Market title="Money Line">
          {ml.a && <Row label={g.away.abbr} odds={<OddsButton id={`${g.id}-ml-a`} label={`${g.away.abbr} ML`} detail={match} price={ml.a.value} book={ml.a.book} />} pct={l10(f?.away)} />}
          {ml.h && <Row label={g.home.abbr} odds={<OddsButton id={`${g.id}-ml-h`} label={`${g.home.abbr} ML`} detail={match} price={ml.h.value} book={ml.h.book} />} pct={l10(f?.home)} />}
        </Market>
        {sp.a && sp.h && (
          <Market title="Spread">
            <Row label={`${g.away.abbr} ${pt(sp.a.value.point)}`} odds={<OddsButton id={`${g.id}-sp-a`} label={`${g.away.abbr} ${pt(sp.a.value.point)}`} detail={match} price={sp.a.value.price} book={sp.a.book} />} pct={cover(f?.away, sp.a.value.point)} />
            <Row label={`${g.home.abbr} ${pt(sp.h.value.point)}`} odds={<OddsButton id={`${g.id}-sp-h`} label={`${g.home.abbr} ${pt(sp.h.value.point)}`} detail={match} price={sp.h.value.price} book={sp.h.book} />} pct={cover(f?.home, sp.h.value.point)} />
          </Market>
        )}
        {ov && un && (
          <Market title="Total O/U">
            <Row label={`Over ${ov.value.point}`} odds={<OddsButton id={`${g.id}-o`} label={`Over ${ov.value.point}`} detail={match} price={ov.value.price} book={ov.book} />} pct={totalRate(true, ov.value.point)} />
            <Row label={`Under ${un.value.point}`} odds={<OddsButton id={`${g.id}-u`} label={`Under ${un.value.point}`} detail={match} price={un.value.price} book={un.book} />} pct={totalRate(false, un.value.point)} />
          </Market>
        )}
      </div>}
      <Link to="/games/$league/$id" params={{ league: g.league, id: g.id }} className="flex items-center justify-between border-t px-4 py-3 text-xs font-extrabold tracking-wide text-muted-foreground uppercase hover:bg-muted">
        Matchup & more wagers <ChevronRight className="size-4" />
      </Link>
    </article>
  );
}

function Market({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><p className="mb-1.5 text-center text-xs font-bold text-muted-foreground">{title}</p><div className="grid grid-cols-2 gap-2">{children}</div></div>;
}
function Row({ label, odds, pct }: { label: string; odds: React.ReactNode; pct: { pct: number; note: string } | null }) {
  return (
    <div className="rounded-xl border p-2">
      <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-extrabold">{label}</span>{odds}</div>
      {pct && <><div className="mt-2"><HitBar pct={pct.pct} /></div><p className="mt-1 text-[11px] font-bold text-muted-foreground">{pct.note}</p></>}
    </div>
  );
}
const pctOf = (p: number) => Math.round(p * 100);

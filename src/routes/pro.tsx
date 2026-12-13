import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { DataNotice, Empty, OddsButton, PageHeader, Pills } from "@/components/app/ui";
import { fmtDay, fmtTime, todayISO } from "@/lib/dates";
import { formatAmerican } from "@/lib/odds-math";
import { getEvBets } from "@/lib/odds.functions";
import { bookName, type LeagueId } from "@/lib/sports";

const LEAGUE_SET: LeagueId[] = ["nba", "nfl", "ncaab", "nhl", "soccer"];
const evQuery = () => queryOptions({ queryKey: ["ev", todayISO()], queryFn: () => getEvBets({ data: { leagues: LEAGUE_SET, day: todayISO() } }), refetchInterval: 60_000 });

export const Route = createFileRoute("/pro")({
  loader: ({ context }) => context.queryClient.ensureQueryData(evQuery()),
  head: () => ({ meta: [{ title: "EV+ bets — Edgeline Pro" }, { name: "description", content: "Positive expected value bets found by comparing every sportsbook to the no-vig fair line." }, { property: "og:title", content: "EV+ bets — Edgeline Pro" }, { property: "og:description", content: "Positive expected value bets found by comparing every sportsbook to the no-vig fair line." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  errorComponent: () => <div className="p-10 text-center font-bold">Couldn't load EV+ bets.</div>,
  notFoundComponent: () => null,
  component: ProPage,
});

type Tab = "ev" | "arb" | "learn";

function ProPage() {
  const { data } = useSuspenseQuery(evQuery());
  const [tab, setTab] = useState<Tab>("ev");
  const [minEv, setMinEv] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const bets = data.bets.filter((b) => b.ev * 100 >= minEv);
  return (
    <>
      <PageHeader title="Edgeline Pro" right={<DataNotice live={data.live} />}>
        <Pills items={[{ id: "ev", label: "EV+" }, { id: "arb", label: "Arbitrage" }, { id: "learn", label: "Learn" }]} value={tab} onChange={setTab} />
      </PageHeader>
      <div className="mx-auto max-w-4xl px-4 py-4">
        {tab === "ev" && (
          <>
            <div className="mb-4 flex items-center gap-3 text-sm font-bold">Min EV
              <Pills items={[{ id: "0", label: "0%" }, { id: "1", label: "1%" }, { id: "2", label: "2%" }, { id: "5", label: "5%" }]} value={String(minEv) as "0"} onChange={(v) => setMinEv(Number(v))} />
              <span className="ml-auto text-muted-foreground">{bets.length} bets</span>
            </div>
            {bets.length === 0 ? <Empty title="There are currently no EV+ bets matching your filters." /> : (
              <div className="space-y-3">
                {bets.map((b) => (
                  <article key={b.id} className="rounded-2xl border bg-card shadow-card">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3">
                      <div className="min-w-0"><p className="truncate font-extrabold">{b.market} {b.selection}</p><p className="text-xs text-muted-foreground">{b.matchup} · {fmtDay(b.commence)} {fmtTime(b.commence)}</p></div>
                      <OddsButton id={`ev-${b.id}`} label={`${b.market} ${b.selection}`} detail={b.matchup} price={b.price} book={b.book} />
                    </div>
                    <p className="border-t px-3 py-2 text-sm"><span className="font-extrabold">{bookName(b.book)} {formatAmerican(b.price)}</span> <span className="text-muted-foreground">· FV {formatAmerican(b.fairPrice)} (Vig {(b.vig * 100).toFixed(2)}%)</span></p>
                    <div className="grid grid-cols-3 border-t text-center">
                      <div className="p-2"><p className="font-extrabold text-success">{(b.ev * 100).toFixed(2)}%</p><p className="text-xs text-muted-foreground">EV</p></div>
                      <div className="p-2"><p className="font-extrabold">{(b.kelly * 25).toFixed(2)}%</p><p className="text-xs text-muted-foreground">¼ Kelly</p></div>
                      <div className="p-2"><p className="font-extrabold">{b.books}</p><p className="text-xs text-muted-foreground">Books</p></div>
                    </div>
                    <button onClick={() => setOpen(open === b.id ? null : b.id)} className="flex w-full items-center justify-center gap-1 border-t py-2 text-xs font-extrabold text-muted-foreground uppercase">Odds <ChevronDown className="size-4" /></button>
                    {open === b.id && <div className="grid grid-cols-2 gap-2 border-t p-3 text-sm sm:grid-cols-3">{b.allPrices.map((x) => <div key={x.book} className="flex justify-between rounded-lg bg-muted px-2 py-1"><span>{bookName(x.book)}</span><span className="font-bold">{formatAmerican(x.price)}</span></div>)}</div>}
                  </article>
                ))}
              </div>
            )}
          </>
        )}
        {tab === "arb" && <Empty title="There are currently no arbitrage opportunities available." />}
        {tab === "learn" && (
          <div className="space-y-3 rounded-2xl border bg-card p-5 leading-relaxed shadow-card">
            <h2 className="font-display text-xl font-bold">How EV+ works</h2>
            <p>For every market we take each sportsbook's prices, remove the bookmaker's margin (the vig) to get a fair probability, and average those across books.</p>
            <p>When one book pays more than that fair line, the bet has positive expected value. <b>EV</b> is the average return per dollar; <b>Kelly</b> suggests a stake size as a share of your bankroll (we show a safer quarter Kelly).</p>
          </div>
        )}
      </div>
    </>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { Empty, PageHeader } from "@/components/app/ui";
import { americanToDecimal, formatAmerican } from "@/lib/odds-math";
import { usePicks } from "@/lib/picks";
import { bookName } from "@/lib/sports";

export const Route = createFileRoute("/picks")({
  head: () => ({ meta: [{ title: "My picks — Edgeline" }, { name: "description", content: "Your saved bets and parlay payout." }, { property: "og:title", content: "My picks — Edgeline" }, { property: "og:description", content: "Your saved bets and parlay payout." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: PicksPage,
});

function PicksPage() {
  const { picks, remove, clear } = usePicks();
  const parlay = picks.reduce((a, p) => a * americanToDecimal(p.price), 1);
  return (
    <>
      <PageHeader title="My picks" />
      <div className="mx-auto max-w-3xl px-4 py-4">
        {picks.length === 0 ? (
          <Empty title="There are currently no picks available."><Link to="/" className="mt-4 rounded-full bg-primary px-5 py-2 text-sm font-bold text-primary-foreground">Browse games</Link></Empty>
        ) : (
          <>
            <ul className="space-y-2">
              {picks.map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-2xl border bg-card p-3 shadow-card">
                  <div className="min-w-0"><p className="truncate font-extrabold">{p.label}</p><p className="truncate text-xs text-muted-foreground">{p.detail} · {bookName(p.book)}</p></div>
                  <span className="font-extrabold tabular-nums">{formatAmerican(p.price)}</span>
                  <button onClick={() => remove(p.id)} aria-label="Remove pick" className="text-muted-foreground hover:text-destructive"><Trash2 className="size-4" /></button>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center justify-between rounded-2xl bg-ink p-4 text-ink-foreground">
              <div><p className="text-sm opacity-70">{picks.length}-leg parlay · $10 pays</p><p className="font-display text-2xl font-extrabold">${(parlay * 10).toFixed(2)}</p></div>
              <button onClick={clear} className="rounded-full border border-ink-foreground/30 px-4 py-2 text-sm font-bold">Clear all</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

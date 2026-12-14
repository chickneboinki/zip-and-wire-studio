import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { decodeParlay } from "@/lib/parlay-share";
import type { ParlayResult } from "@/lib/parlay.server";
import { formatAmerican } from "@/lib/odds-math";
import { ParlayShareActions } from "@/components/app/parlay-share-actions";

export const Route = createFileRoute("/parlay")({
  head: () => ({ meta: [
    { title: "Shared parlay — Edgeline" },
    { name: "description", content: "View a shared Edgeline parlay snapshot, its legs, odds and estimated payout." },
    { property: "og:title", content: "Shared parlay — Edgeline" },
    { property: "og:description", content: "View the legs and odds of a shared Edgeline parlay." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: SharedParlay,
});
function SharedParlay() {
  const [result, setResult] = useState<ParlayResult | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { const read = () => { setResult(decodeParlay(window.location.hash.slice(1))); setReady(true); }; read(); window.addEventListener("hashchange", read); return () => window.removeEventListener("hashchange", read); }, []);
  return <main className="mx-auto max-w-2xl px-4 py-10">
    <h1 className="font-display text-3xl font-black">Shared parlay</h1>
    <p className="mt-2 text-sm text-muted-foreground">A shared snapshot, not a placed wager. Odds can change; estimates are not guarantees.</p>
    {!ready ? <p className="mt-6">Opening parlay…</p> : !result ? <p role="alert" className="mt-6">This parlay link is missing or invalid. Ask the sender to copy it again.</p> : <section className="mt-6 rounded-2xl border bg-card p-5">
      <p className="mb-4 text-sm">{result.note}</p>
      <ol className="space-y-4">{result.legs.map((l, i) => <li key={`${l.id}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b pb-3"><div className="min-w-0"><p className="font-bold">{i + 1}. {l.label}</p><p className="text-xs text-muted-foreground">{l.league.toUpperCase()} · {l.detail}</p>{(l.kind === "prop" || l.kind === "milestone") && <p className="text-xs text-muted-foreground">L5 {l.l5 ?? "N/A"}% · L10 {l.l10 ?? "N/A"}%</p>}</div><strong>{formatAmerican(l.price)}</strong></li>)}</ol>
      <div className="mt-5 grid grid-cols-3 gap-2 text-center text-sm"><div>{result.legs.length} legs<strong className="block">{formatAmerican(result.odds)}</strong></div><div>Baseline chance<strong className="block">{(result.chance * 100).toFixed(1)}%</strong></div><div>${result.stake} pays<strong className="block text-primary">${result.payout.toFixed(2)}</strong></div></div>
      <ParlayShareActions result={result} />
      <p className="mt-3 text-xs text-muted-foreground">Shared content is supplied by the sender, not a verified sportsbook ticket. Chance assumes independent legs.</p>
    </section>}
  </main>;
}

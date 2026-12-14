import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles, X, Send } from "lucide-react";
import { useState } from "react";
import { makeParlay } from "@/lib/parlay.functions";
import type { ParlayResult } from "@/lib/parlay.server";
import { formatAmerican } from "@/lib/odds-math";
import { todayISO } from "@/lib/dates";
import { LEAGUES, type LeagueId } from "@/lib/sports";
import { DayPicker } from "./ui";
import { ParlayShareActions } from "./parlay-share-actions";

const IDEAS = ["NFL milestones only, 85%+ hit last 5", "6 moneylines with a high chance of winning", "10-leg mix, props that hit 100% last 10"];

export function ParlayChat() {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(todayISO());
  const [leagues, setLeagues] = useState<LeagueId[]>(["nba", "nfl"]);
  const [ask, setAsk] = useState("");
  const [liveOnly, setLiveOnly] = useState(false);
  const [stake, setStake] = useState(10);
  const [chat, setChat] = useState<{ ask: string; res: ParlayResult }[]>([]);
  const fn = useServerFn(makeParlay);
  const m = useMutation({ mutationFn: (v: { ask: string; leagues: LeagueId[]; day: string; stake: number; liveOnly: boolean }) => fn({ data: v }), onSuccess: (res, v) => setChat((c) => [...c, { ask: v.ask, res }]) });
  const send = (text: string) => { const t = text.trim(); if (!t || m.isPending || leagues.length === 0) return; setAsk(""); m.mutate({ leagues, day, ask: t, stake, liveOnly }); };
  const toggle = (l: LeagueId) => setLeagues((x) => (x.includes(l) ? x.filter((y) => y !== l) : [...x, l]));
  const chip = (on: boolean) => `shrink-0 rounded-full border px-3 py-1 text-xs font-bold ${on ? "border-primary bg-primary text-primary-foreground" : ""}`;
  return (
    <>
      {!open && <button onClick={() => setOpen(true)} aria-label="Open parlay builder" className="fixed bottom-24 right-4 z-50 flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-black text-primary-foreground shadow-lg md:bottom-6"><Sparkles className="size-4" />Parlay AI</button>}
      {open && (
        <div className="fixed inset-x-2 bottom-20 z-50 flex max-h-[80vh] flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl sm:inset-x-auto sm:right-4 sm:w-[26rem] md:bottom-6">
          <div className="flex items-center justify-between border-b px-4 py-3"><p className="flex items-center gap-2 font-display font-black"><Sparkles className="size-4 text-primary" />Parlay AI</p><button onClick={() => setOpen(false)} aria-label="Close parlay builder"><X className="size-4" /></button></div>
          <div className="space-y-2 border-b px-4 py-3">
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={liveOnly} onChange={(e) => setLiveOnly(e.target.checked)} />Live games only</label>
            {liveOnly && <p className="text-xs text-muted-foreground">Only verified in-play prices qualify. If the feed cannot confirm them, no slip is generated.</p>}
            <DayPicker value={day} onChange={setDay} />
            <div className="no-scrollbar flex gap-2 overflow-x-auto">{LEAGUES.map((l) => <button key={l.id} onClick={() => toggle(l.id)} className={chip(leagues.includes(l.id))}>{l.label}</button>)}</div>
            <label className="flex items-center gap-2 text-xs font-bold">Bet $<input type="number" min={1} value={stake} onChange={(e) => setStake(Math.max(1, Number(e.target.value) || 1))} className="w-20 rounded-md border bg-card px-2 py-1" /></label>
          </div>
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
            {chat.length === 0 && <div className="space-y-2"><p className="text-sm text-muted-foreground">Pick sports and a day, then tell me what parlay you want (up to 25 legs). I weigh available stats, injuries, opponent strength and game-time weather.</p>{IDEAS.map((i) => <button key={i} onClick={() => send(i)} className="block w-full rounded-lg border px-3 py-2 text-left text-sm">{i}</button>)}</div>}
            {chat.map(({ ask: a, res }, k) => (
              <div key={k} className="space-y-2">
                <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-primary px-3 py-2 text-sm text-primary-foreground">{a}</p>
                {res.error ? <p className="text-sm text-destructive">{res.error}</p> : (
                  <div className="rounded-xl border bg-card p-3">
                    {res.note && <p className="mb-2 text-sm">{res.note}</p>}
                    {res.legs.length > 0 && <>
                      <ul className="space-y-1.5">{res.legs.map((l) => <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-sm"><span className="min-w-0"><span className="block truncate font-bold">{l.label}</span><span className="text-xs text-muted-foreground">{l.league.toUpperCase()} · {l.detail}{l.kind === "prop" || l.kind === "milestone" ? ` · L5 ${l.l5 ?? "–"}% · L10 ${l.l10 ?? "–"}%` : ""}</span></span><span className="font-bold">{formatAmerican(l.price)}</span></li>)}</ul>
                      <div className="mt-3 grid grid-cols-3 gap-2 border-t pt-2 text-center text-xs"><div><p className="text-muted-foreground">{res.legs.length} legs</p><p className="font-black">{formatAmerican(res.odds)}</p></div><div><p className="text-muted-foreground">Baseline chance</p><p className="font-black">{(res.chance * 100).toFixed(res.chance < 0.1 ? 1 : 0)}%</p></div><div><p className="text-muted-foreground">${res.stake} pays</p><p className="font-black text-primary">${res.payout.toFixed(2)}</p></div></div>
                      <ParlayShareActions result={res} />
                      <p className="mt-2 text-xs text-muted-foreground">Chance is an odds/stats estimate assuming independent legs, not a guarantee or a weather-adjusted forecast.</p>
                    </>}
                  </div>
                )}
              </div>
            ))}
            {m.isPending && <p className="text-sm font-bold text-muted-foreground">Building your parlay…</p>}
            {m.isError && <p className="text-sm text-destructive">Couldn't build that parlay. Try again.</p>}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(ask); }} className="flex gap-2 border-t p-3">
            <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder={leagues.length ? "Make me a parlay…" : "Pick at least one sport"} className="min-w-0 flex-1 rounded-full border bg-card px-4 py-2 text-sm outline-hidden" />
            <button type="submit" disabled={m.isPending || !ask.trim() || leagues.length === 0} aria-label="Send" className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-50"><Send className="size-4" /></button>
          </form>
        </div>
      )}
    </>
  );
}

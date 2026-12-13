import { Link } from "@tanstack/react-router";
import { CalendarDays, Check, Plus } from "lucide-react";
import { dayRange } from "@/lib/dates";
import type { ReactNode } from "react";
import { formatAmerican } from "@/lib/odds-math";
import { LEAGUES, LIVE_BOOKS, bookName, type BookId, type LeagueId } from "@/lib/sports";
import { usePicks } from "@/lib/picks";
import { cn } from "@/lib/utils";

export function PageHeader({ title, children, right }: { title: string; children?: ReactNode; right?: ReactNode }) {
  return (
    <div className="bg-hero">
      <div className="mx-auto max-w-6xl px-4 pt-6 pb-3 md:pt-10">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink md:text-4xl">{title}</h1>
          {right}
        </div>
        {children && <div className="mt-4">{children}</div>}
      </div>
    </div>
  );
}

export function BookTabs({ value, onChange }: { value: BookId; onChange: (b: BookId) => void }) {
  return (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
      {LIVE_BOOKS.map((b) => (
        <button
          key={b.id}
          onClick={() => onChange(b.id)}
          className={cn(
            "shrink-0 rounded-full border px-4 py-1.5 text-sm font-bold transition-colors",
            value === b.id ? "border-ink bg-ink text-ink-foreground" : "border-transparent bg-card/70 text-foreground hover:bg-card",
          )}
        >
          {b.name}
        </button>
      ))}
    </div>
  );
}

export function LeagueTabs({ value, onChange, only }: { value: LeagueId; onChange: (l: LeagueId) => void; only?: LeagueId[] }) {
  return (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
      {LEAGUES.filter((l) => !only || only.includes(l.id)).map((l) => (
        <button key={l.id} onClick={() => onChange(l.id)}
          className={cn("shrink-0 rounded-full border px-4 py-1.5 text-sm font-bold transition-colors",
            value === l.id ? "border-ink bg-ink text-ink-foreground" : "border-transparent bg-card/70 text-foreground hover:bg-card")}>
          {l.label}
        </button>
      ))}
    </div>
  );
}

export function Pills<T extends string>({ items, value, onChange }: { items: { id: T; label: string; sub?: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="no-scrollbar flex gap-1 overflow-x-auto">
      {items.map((i) => (
        <button key={i.id} onClick={() => onChange(i.id)}
          className={cn("shrink-0 rounded-lg px-3 py-1.5 text-center text-sm font-bold transition-colors",
            value === i.id ? "bg-ink text-ink-foreground" : "text-muted-foreground hover:bg-muted")}>
          {i.label}
          {i.sub && <span className="block text-[11px] font-medium opacity-70">{i.sub}</span>}
        </button>
      ))}
    </div>
  );
}

export function OddsButton({ id, label, detail, price, book, className }: { id: string; label: string; detail: string; price: number; book: string; className?: string }) {
  const { has, toggle } = usePicks();
  const on = has(id);
  return (
    <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle({ id, label, detail, price, book }); }}
      title={`${bookName(book)} — ${on ? "remove from" : "add to"} My Picks`}
      className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-1 text-sm font-extrabold tabular-nums transition-colors",
        on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary", className)}>
      {formatAmerican(price)}
      {on ? <Check className="size-3.5" /> : <Plus className="size-3.5 text-primary" />}
    </button>
  );
}

export function HitBar({ pct }: { pct: number }) {
  return (
    <div className="flex h-1 w-full gap-px overflow-hidden rounded-full">
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className={cn("flex-1", i < Math.round(pct / 10) ? "bg-success" : "bg-destructive/70")} />
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center py-20 text-center">
      <div className="mb-4 size-16 rotate-12 rounded-2xl bg-hero shadow-card" />
      <p className="max-w-xs font-display text-lg font-bold">{title}</p>
      {children}
    </div>
  );
}

/** Date strip (3 days back, 5 ahead) plus a calendar to jump to any day. */
export function DayPicker({ value, onChange }: { value: string; onChange: (d: string) => void }) {
  const items = dayRange(3, 5);
  const list = items.some((i) => i.id === value) ? items : [{ id: value, label: new Date(`${value}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }), sub: "Picked" }, ...items];
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1"><Pills items={list} value={value} onChange={onChange} /></div>
      <label className="relative grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg border bg-card" aria-label="Pick a date">
        <CalendarDays className="size-4" />
        <input type="date" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

/** Graded result for a finished game's prop, from the final box score. */
export function ResultBadge({ r, side, market }: { r: { actual: number; outcome: "over" | "under" | "push" }; side: "Over" | "Under"; market: string }) {
  const hit = r.outcome === side.toLowerCase();
  const label = r.outcome === "push" ? "PUSH" : hit ? "HIT" : "MISSED";
  return (
    <p className={cn("mt-2 rounded-lg px-2 py-1 text-xs font-extrabold", r.outcome === "push" ? "bg-muted text-muted-foreground" : hit ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive")}>
      {label} · Final {r.actual} {market}
    </p>
  );
}

export function DataNotice({ live, error }: { live: boolean; error?: string | undefined }) {
  return <span title={error} className="inline-flex items-center gap-1.5 rounded-full bg-card/80 px-3 py-1 text-xs font-bold"><span className="size-2 animate-pulse rounded-full bg-success" />Live odds</span>;
}

export function TeamBadge({ abbr }: { abbr: string }) {
  return <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-[10px] font-extrabold text-ink-foreground">{abbr.slice(0, 3)}</span>;
}

export { Link };

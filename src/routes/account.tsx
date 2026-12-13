import { createFileRoute } from "@tanstack/react-router";
import { ChevronRight, Crown, Gift, HelpCircle, LifeBuoy, Palette, Settings, SlidersHorizontal, User } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/app/ui";
import { BOOKS } from "@/lib/sports";

export const Route = createFileRoute("/account")({
  head: () => ({ meta: [{ title: "Account — Edgeline" }, { name: "description", content: "Your Edgeline settings and sportsbooks." }, { property: "og:title", content: "Account — Edgeline" }, { property: "og:description", content: "Your Edgeline settings and sportsbooks." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: AccountPage,
});

const ROWS = [
  { icon: Crown, t: "Edgeline Pro", s: "Manage subscription" },
  { icon: Gift, t: "Refer Friends", s: "Invite friends and earn rewards" },
  { icon: Settings, t: "Profile Settings" },
  { icon: Palette, t: "Appearance" },
  { icon: LifeBuoy, t: "Get Support" },
  { icon: HelpCircle, t: "Help Center" },
];

function AccountPage() {
  const [books, setBooks] = useState<string[]>(["fanduel"]);
  return (
    <>
      <PageHeader title="Account"><div className="flex items-center gap-3"><span className="grid size-14 place-items-center rounded-full bg-card"><User className="size-6" /></span><p className="font-bold">Guest</p></div></PageHeader>
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
        <section>
          <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold"><SlidersHorizontal className="size-4" />Betting preferences — my sportsbooks</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {BOOKS.map((b) => {
              const on = books.includes(b.key);
              return <button key={b.key} onClick={() => setBooks((x) => (on ? x.filter((y) => y !== b.key) : [...x, b.key]))} className={`rounded-xl border p-3 text-left text-sm font-bold ${on ? "border-primary bg-primary/10" : "bg-card"}`}>{b.name}</button>;
            })}
          </div>
        </section>
        <ul className="divide-y rounded-2xl border bg-card shadow-card">
          {ROWS.map((r) => (
            <li key={r.t} className="flex items-center gap-3 p-4"><r.icon className="size-5 text-primary" /><div className="flex-1"><p className="font-bold">{r.t}</p>{r.s && <p className="text-xs text-muted-foreground">{r.s}</p>}</div><ChevronRight className="size-4 text-muted-foreground" /></li>
          ))}
        </ul>
      </div>
    </>
  );
}

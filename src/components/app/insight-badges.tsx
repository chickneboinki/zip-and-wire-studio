import { Flame, Shield, ShieldAlert, Snowflake } from "lucide-react";
import type { Insight } from "@/lib/prop-insight";

export function InsightBadges({ i }: { i: Insight }) {
  return (
    <div className="flex flex-wrap gap-1.5 text-[11px] font-extrabold">
      {i.heat === "hot" && <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-destructive"><Flame className="size-3" />Hot{i.streak >= 3 ? ` · ${i.streak} straight` : ""}</span>}
      {i.heat === "cold" && <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-primary"><Snowflake className="size-3" />Cold</span>}
      {i.opp && i.grade === "favorable" && <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-success"><Shield className="size-3" />Favorable vs {i.opp.abbr} (#{i.opp.defRank} D)</span>}
      {i.opp && i.grade === "tough" && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground"><ShieldAlert className="size-3" />Tough vs {i.opp.abbr} (#{i.opp.defRank} D)</span>}
    </div>
  );
}

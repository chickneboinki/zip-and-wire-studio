import { z } from "zod";
import type { ParlayResult } from "./parlay.server";
import { formatAmerican } from "./odds-math";

const snapshotSchema = z.object({
  legs: z.array(z.object({ id: z.string().max(200), league: z.string().max(20), label: z.string().max(250), detail: z.string().max(250), price: z.number().finite(), prob: z.number().min(0).max(1), kind: z.enum(["prop", "milestone", "moneyline", "spread", "total"]), l5: z.number().min(0).max(100).nullable().optional(), l10: z.number().min(0).max(100).nullable().optional() })).min(1).max(25),
  note: z.string().max(4000), stake: z.number().min(1).max(10000), payout: z.number().finite().min(0), odds: z.number().finite(), chance: z.number().min(0).max(1),
});
export function encodeParlay(res: ParlayResult): string {
  const safe = snapshotSchema.parse(res);
  return btoa(Array.from(new TextEncoder().encode(JSON.stringify(safe)), (n) => String.fromCharCode(n)).join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
export function decodeParlay(encoded: string): ParlayResult | null {
  if (encoded.length > 32000) return null;
  try {
    const bytes = Uint8Array.from(atob(encoded.replaceAll("-", "+").replaceAll("_", "/")), (s) => s.charCodeAt(0));
    const parsed = snapshotSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return parsed.success ? parsed.data as ParlayResult : null;
  } catch { return null; }
}
export function parlayLink(res: ParlayResult, origin: string): string {
  return `${origin}/parlay#${encodeParlay(res)}`;
}
// Browser canvas export: no AI/image generation, external assets or added packages.
export async function downloadParlay(res: ParlayResult): Promise<void> {
  const canvas = document.createElement("canvas");
  canvas.width = 1000; canvas.height = 340 + res.legs.length * 112;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Image download unavailable");
  c.fillStyle = "#0b141b"; c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = "#9bef45"; c.font = "bold 42px sans-serif"; c.fillText("EDGELINE / PARLAY", 44, 66);
  c.fillStyle = "#ffffff"; c.font = "24px sans-serif"; c.fillText(`${res.legs.length} legs  •  ${formatAmerican(res.odds)}  •  $${res.stake} pays $${res.payout.toFixed(2)}`, 44, 113);
  c.fillStyle = "#b8c5cf"; c.font = "20px sans-serif"; c.fillText(`Baseline estimate ${(res.chance * 100).toFixed(1)}% · not a guarantee`, 44, 150);
  res.legs.forEach((l, i) => {
    const y = 202 + i * 112;
    c.fillStyle = "#ffffff"; c.font = "bold 25px sans-serif"; c.fillText(`${i + 1}. ${l.label}`, 44, y, 775);
    c.fillStyle = "#9bef45"; c.fillText(formatAmerican(l.price), 835, y);
    c.fillStyle = "#b8c5cf"; c.font = "20px sans-serif"; c.fillText(`${l.league.toUpperCase()} · ${l.detail}`, 44, y + 32, 900);
    if (l.kind === "prop" || l.kind === "milestone") c.fillText(`L5: ${l.l5 ?? "N/A"}%  ·  L10: ${l.l10 ?? "N/A"}%`, 44, y + 61);
  });
  c.fillStyle = "#b8c5cf"; c.font = "18px sans-serif"; c.fillText("Shared snapshot · odds may change · not a placed wager", 44, canvas.height - 35);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("Image download failed")), "image/png"));
  const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "edgeline-parlay.png"; a.click(); URL.revokeObjectURL(url);
}

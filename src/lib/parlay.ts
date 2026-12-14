// Pure parlay math: combined odds, payout and hit chance for a list of legs.
import { americanToDecimal, probToAmerican } from "./odds-math";

export type ParlayLeg = { id: string; league: string; label: string; detail: string; price: number; prob: number; kind: "prop" | "milestone" | "moneyline" | "spread" | "total"; l5?: number | null; l10?: number | null };

/** Total payout (stake included) for a parlay at the given American prices. */
export function parlayPayout(stake: number, prices: number[]): number {
  const dec = prices.reduce((a, p) => a * americanToDecimal(p), 1);
  return Math.round(stake * dec * 100) / 100;
}

/** Chance every leg hits, treating legs as independent (0–1). */
export function parlayChance(probs: number[]): number {
  return probs.reduce((a, p) => a * p, 1);
}

export function parlayAmerican(prices: number[]): number {
  const dec = prices.reduce((a, p) => a * americanToDecimal(p), 1);
  return probToAmerican(1 / dec);
}

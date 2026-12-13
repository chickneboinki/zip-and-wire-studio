// Edgeline's own prop pricing: P(over) from season average vs line (normal approx, sd ~ 35% of avg + 0.5),
// converted to American odds with a 4.5% hold. Pure, so it is testable.
import { probToAmerican } from "./odds-math";

function cdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

export function overProb(avg: number, line: number) {
  const sd = 0.35 * avg + 0.5;
  return Math.min(0.85, Math.max(0.15, 1 - cdf((line - avg) / sd)));
}

export function edgelinePrice(avg: number, line: number) {
  const o = overProb(avg, line), hold = 1.045;
  return { book: "edgeline", over: Math.round(probToAmerican(o * hold)), under: Math.round(probToAmerican((1 - o) * hold)) };
}

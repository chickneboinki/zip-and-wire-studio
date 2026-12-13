// Pure betting math shared by server and client.

export function americanToDecimal(american: number): number {
  return american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);
}

export function impliedProb(american: number): number {
  return american > 0 ? 100 / (american + 100) : Math.abs(american) / (Math.abs(american) + 100);
}

export function probToAmerican(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  return p >= 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p);
}

/** Removes the bookmaker margin from a set of outcome prices (multiplicative method). */
export function noVig(prices: number[]): { fair: number[]; vig: number } {
  const raw = prices.map(impliedProb);
  const total = raw.reduce((a, b) => a + b, 0);
  return { fair: raw.map((p) => p / total), vig: total - 1 };
}

/** Expected value per 1 unit staked. */
export function expectedValue(fairProb: number, american: number): number {
  return fairProb * americanToDecimal(american) - 1;
}

/** Full Kelly fraction, never negative. */
export function kelly(fairProb: number, american: number): number {
  const b = americanToDecimal(american) - 1;
  const f = (b * fairProb - (1 - fairProb)) / b;
  return Math.max(0, f);
}

export function formatAmerican(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

import { describe, expect, it } from "vitest";
import { expectedValue, impliedProb, kelly, noVig, probToAmerican } from "@/lib/odds-math";

describe("odds math", () => {
  it("implied probability of -110 is about 52.4%", () => {
    expect(impliedProb(-110)).toBeCloseTo(0.5238, 3);
  });
  it("removes the vig from a -110/-110 market to 50/50", () => {
    const { fair, vig } = noVig([-110, -110]);
    expect(fair[0]).toBeCloseTo(0.5, 5);
    expect(vig).toBeCloseTo(0.0476, 3);
  });
  it("a +110 bet on a true 50% outcome has +5% EV", () => {
    expect(expectedValue(0.5, 110)).toBeCloseTo(0.05, 5);
  });
  it("kelly is zero for a negative EV bet", () => {
    expect(kelly(0.4, -110)).toBe(0);
  });
  it("converts 60% to -150", () => {
    expect(probToAmerican(0.6)).toBe(-150);
  });
});

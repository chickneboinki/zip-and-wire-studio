import { describe, expect, it } from "vitest";
import { edgelinePrice, overProb } from "../lib/projection-odds";

describe("edgeline projection odds", () => {
  it("prices a line at the average near even with juice", () => {
    const p = edgelinePrice(20, 20);
    expect(p.over).toBeLessThan(-100);
    expect(p.under).toBeLessThan(-100);
  });
  it("favors the over when the average beats the line", () => {
    expect(overProb(25, 20)).toBeGreaterThan(0.5);
  });
});

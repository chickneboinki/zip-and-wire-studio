import { describe, expect, it } from "vitest";
import { parlayChance, parlayPayout } from "@/lib/parlay";

describe("parlay math", () => {
  it("$10 on two -110 legs pays about $36.45", () => {
    expect(parlayPayout(10, [-110, -110])).toBeCloseTo(36.45, 1);
  });
  it("$10 on one +200 leg pays $30", () => {
    expect(parlayPayout(10, [200])).toBe(30);
  });
  it("hit chance multiplies leg chances", () => {
    expect(parlayChance([0.5, 0.5])).toBe(0.25);
  });
});

import { targetOdds } from "@/lib/parlay.server";
describe("targetOdds", () => {
  it("reads 'bet 10 win +of 100' as +1000", () => expect(targetOdds("bet 10 win +of 100", 10)).toBe(1000));
  it("reads explicit +1500", () => expect(targetOdds("8 legs at +1500", 10)).toBe(1500));
  it("is null without a target", () => expect(targetOdds("safe 6 leg parlay", 10)).toBeNull());
});

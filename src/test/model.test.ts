import { describe, expect, it } from "vitest";
import { coverRate, heat, hitStreak, marketWinProb, matchupGrade, modelWinProb, overRate, propModel } from "@/lib/model";

describe("game win chance", () => {
  it("a -300 / +240 favourite is not 50/50", () => {
    const p = marketWinProb([{ book: "a", ml: { home: -300, away: 240 } }]);
    expect(p?.home).toBeGreaterThan(0.7);
    expect((p?.home ?? 0) + (p?.away ?? 0)).toBeCloseTo(1);
  });
  it("blends 70% market with 30% form", () => {
    expect(modelWinProb(0.8, 0.5)).toBeCloseTo(0.71);
  });
  it("cover and over rates", () => {
    expect(coverRate([10, -2, 4, -8], -3.5)).toBe(50);
    expect(overRate([230, 210, 225, 219], 220.5)).toBe(50);
  });
});

describe("player prop model", () => {
  const hotLog = [30, 28, 31, 27, 26, 18, 20, 25, 19, 22];
  it("4 straight overs is hot, 0 of 5 is cold", () => {
    expect(hitStreak(hotLog, 24.5, "Over")).toBe(5);
    expect(heat(hotLog, 24.5, "Over")).toBe("hot");
    expect(heat(hotLog, 24.5, "Under")).toBe("cold");
  });
  it("a bottom-third defense is favorable for overs and tough for unders", () => {
    expect(matchupGrade(28, 30, "Over")).toBe("favorable");
    expect(matchupGrade(28, 30, "Under")).toBe("tough");
    expect(matchupGrade(3, 30, "Over")).toBe("tough");
    expect(matchupGrade(15, 30, "Over")).toBe("neutral");
  });
  it("favorable matchup raises the model chance", () => {
    const base = { values: hotLog, line: 24.5, side: "Over" as const, price: -110, other: -110 };
    const fav = propModel({ ...base, grade: "favorable" })?.prob ?? 0;
    const neu = propModel({ ...base, grade: "neutral" })?.prob ?? 0;
    expect(fav - neu).toBeCloseTo(0.04);
  });
});

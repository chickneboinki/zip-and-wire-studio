import { describe, expect, it } from "vitest";
import { playerKey, unavailablePlayer, weatherSummary } from "@/lib/parlay-context";
import { decodeParlay, encodeParlay } from "@/lib/parlay-share";
import type { ParlayResult } from "@/lib/parlay.server";

describe("parlay context and sharing", () => {
  it("matches injury reports to names with sportsbook team tags", () => { expect(playerKey("Baker Mayfield (TB)")).toBe(playerKey("Baker Mayfield")); });
  it("excludes unavailable players but keeps questionable players for contextual review", () => { expect(unavailablePlayer("Out")).toBe(true); expect(unavailablePlayer("Injured Reserve")).toBe(true); expect(unavailablePlayer("Questionable")).toBe(false); });
  it("does not apply outdoor rain and wind to indoor games", () => { expect(weatherSummary(true, { rain: 90, wind: 30, temp: 40 })).not.toContain("90"); expect(weatherSummary(false, { rain: 90, wind: 30, temp: 40 })).toContain("wind 30 mph"); });
  it("labels missing forecasts rather than assuming clear weather", () => { expect(weatherSummary(false)).toContain("weather unavailable"); });
  it("preserves the same parlay in a share link without rebuilding it", () => {
    const ticket: ParlayResult = { legs: [{ id: "ms:1", league: "nfl", label: "Player 20+ Rushing Yards", detail: "A @ B", price: -200, prob: 0.8, kind: "milestone", l5: 100, l10: 90 }], note: "Wind favors short plays — estimate only", stake: 10, payout: 15, odds: -200, chance: 0.8 };
    expect(decodeParlay(encodeParlay(ticket))).toEqual(ticket);
  });
  it("rejects broken or oversized snapshots", () => { expect(decodeParlay("not-a-ticket")).toBeNull(); expect(decodeParlay("a".repeat(32001))).toBeNull(); });
});

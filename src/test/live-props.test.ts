import { describe, expect, it } from "vitest";
import { activeProp, boxStat, historyComplete, matchingGame, propProgress } from "../lib/live-props";
import type { Game } from "../lib/sports";
describe("live props", () => {
  it("hides ended props and only includes confirmed live games in live mode", () => {
    expect(activeProp("post")).toBe(false);
    expect(activeProp("in", true)).toBe(true);
    expect(activeProp("pre", true)).toBe(false);
    expect(activeProp(undefined, true)).toBe(false);
  });
  it("requires both teams to match", () => {
    const g = { home: { name: "Chicago Bulls" }, away: { name: "Houston Rockets" } } as Game;
    expect(matchingGame([g], { home: "Chicago Bulls", away: "Houston Rockets" })).toBe(g);
    expect(matchingGame([g], { home: "Chicago Bulls", away: "LA Lakers" })).toBeUndefined();
  });
  it("reports actual progress without settling an unfinished bet", () => {
    expect(propProgress(10, 10, "Milestone")).toContain("Target reached (not settled)");
    expect(propProgress(10, 10, "Over")).not.toContain("Target reached");
    expect(propProgress(9, 10, "Under")).toContain("Under so far (not settled)");
    expect(propProgress(null, 10, "Over")).toBe("Live stat unavailable");
  });
  it("uses real box stats and never substitutes full-game stats for a period", () => {
    expect(boxStat({ "3PT": 2 }, "player_threes")).toBe(2);
    expect(boxStat({ "passing:YDS": 180, "rushing:YDS": 30 }, "player_rush_yds")).toBe(30);
    expect(boxStat({ SOG: 3 }, "player_shots_on_goal_1st_period")).toBeNull();
    expect(boxStat(undefined, "player_points")).toBeNull();
  });
  it("counts only nonempty histories as synced", () => {
    expect(historyComplete([])).toBe(false);
    expect(historyComplete(undefined)).toBe(false);
    expect(historyComplete([{ value: 12 }])).toBe(true);
  });
});

import { gradeProp } from "../lib/live-props";
describe("gradeProp", () => {
  it("grades over, under, push and unknown", () => {
    expect(gradeProp(25, 20.5)?.outcome).toBe("over");
    expect(gradeProp(18, 20.5)?.outcome).toBe("under");
    expect(gradeProp(20, 20)?.outcome).toBe("push");
    expect(gradeProp(null, 20)).toBeNull();
  });
});

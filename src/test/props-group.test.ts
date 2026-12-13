import { describe, expect, it } from "vitest";
import { groupProps } from "@/lib/props-group";

const mk = (line: number, over: number, under?: number) => ({ player: "A Mara", marketKey: "player_points", home: "OKC", line, books: [{ over, ...(under !== undefined ? { under } : {}) }], alts: [] as { line: number; price: number }[] });

describe("groupProps", () => {
  it("shows one card per player and stat, using the two-sided main line", () => {
    const out = groupProps([mk(20, 470), mk(11.5, -115, -111), mk(10, -210), mk(5, -2200)]);
    expect(out).toHaveLength(1);
    expect(out[0]!.line).toBe(11.5);
    expect(out[0]!.alts!.map((a) => a.line)).toEqual([5, 10, 20]);
  });
  it("picks the line closest to even odds when none are two-sided", () => {
    expect(groupProps([mk(20, 470), mk(10, -125), mk(5, -2200)])[0]!.line).toBe(10);
  });
});

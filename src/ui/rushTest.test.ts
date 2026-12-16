import { describe, expect, it } from "vitest";
import { frameReport } from "./rushTest.ts";

describe("market rush frame intervals", () => {
  it("uses the nearest rank and counts only pauses longer than 100 ms", () => {
    const samples = [140, 100, ...Array(18).fill(16.6)];
    expect(frameReport(samples)).toEqual({ p95:100, worst:140, pauses:1 });
    expect(samples[0]).toBe(140);
    expect(frameReport([16.6, 100.1])).toEqual({ p95:100, worst:100, pauses:1 });
  });
  it("discards missing intervals", () => {
    expect(frameReport([NaN, 0, -1, Infinity])).toBeNull();
  });
});

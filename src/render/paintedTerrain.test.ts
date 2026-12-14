import { describe, expect, it } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import { bakePaintedTerrain } from "./paintedTerrain.ts";

describe("Style A organic painted terrain baker", () => {
  it("bakes a deterministic continuous island heightfield with sea, beach, and sunlit meadow", () => {
    const state = createInitialState(1492);
    const a = bakePaintedTerrain(state, 0.25);
    const b = bakePaintedTerrain(state, 0.25);

    expect(a.width).toBeGreaterThan(200);
    expect(a.height).toBeGreaterThan(150);
    expect(a.rgba.length).toBe(a.width * a.height * 4);
    expect(a.rgba).toEqual(b.rgba);

    // Verify we have deep blue water, warm sandy beach, and lush green meadow pixels
    let waterPixels = 0;
    let sandPixels = 0;
    let grassPixels = 0;
    for (let i = 0; i < a.rgba.length; i += 4) {
      const r = a.rgba[i]!;
      const g = a.rgba[i + 1]!;
      const bl = a.rgba[i + 2]!;
      if (bl > r + 25 && bl > g) waterPixels++;
      else if (r > 190 && g > 165 && bl < 170) sandPixels++;
      else if (g > r + 10 && g > bl + 20) grassPixels++;
    }

    expect(waterPixels).toBeGreaterThan(1000);
    expect(sandPixels).toBeGreaterThan(200);
    expect(grassPixels).toBeGreaterThan(1000);
  });
});

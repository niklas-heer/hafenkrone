import { describe, expect, it } from "vitest";
import { encodeFrontierSeed, type FrontierSettings } from "../engine/frontiers.ts";
import { generateIsland } from "../engine/mapgen.ts";
import { FRONTIER_DE, FRONTIER_SHAPES, FRONTIER_SIZES, type FrontierShape, type FrontierSize } from "../i18n/frontier.ts";
import { getIslandChartMetrics, renderIslandChart } from "./atlasChart.ts";
import { renderFrontier } from "./frontier.ts";

const ALL_SHAPES: readonly FrontierShape[] = ["fjord", "delta", "lagoon", "lake", "cape"];
const ALL_SIZES: readonly FrontierSize[] = [72, 96, 128, 160];

describe("frontier i18n copy", () => {
  it("provides German names, taglines, and scenic descriptions for every shape and size", () => {
    for (const shape of ALL_SHAPES) {
      const copy = FRONTIER_SHAPES[shape];
      expect(copy.name.length).toBeGreaterThan(3);
      expect(copy.tagline.length).toBeGreaterThan(8);
      expect(copy.description.length).toBeGreaterThan(30);
      expect(copy.character.length).toBeGreaterThan(5);
    }

    for (const size of ALL_SIZES) {
      const copy = FRONTIER_SIZES[size];
      expect(copy.label.length).toBeGreaterThan(3);
      expect(copy.dimensions).toContain(String(size));
      expect(copy.areaBadge.length).toBeGreaterThan(3);
      expect(copy.description.length).toBeGreaterThan(20);
      expect(copy.span).toMatch(/Atlas-Insel/);
    }
    expect(new Set(ALL_SIZES.map((size) => FRONTIER_SIZES[size].label)).size).toBe(ALL_SIZES.length);
    expect(FRONTIER_DE.sizeHint).toContain("48 × 48");

    // Slot notice makes both rules unmistakable: one free slot + named atlas islands stay safe.
    expect(FRONTIER_DE.slotNoticeBody).toMatch(/genau einen Speicherplatz/i);
    expect(FRONTIER_DE.slotNoticeBody).toMatch(/benannten Inseln im Seeatlas/i);
    expect(FRONTIER_DE.slotNoticeBody).toMatch(/sicher/i);
  });
});

describe("renderFrontier modal", () => {
  const sample: FrontierSettings = { size: 72, shape: "fjord", number: 4219 };

  it("renders the standard modal shell and every required action and input contract", () => {
    const html = renderFrontier(sample);

    // Standard modal shell contract
    expect(html).toContain('class="modal-backdrop" data-action="close-modal-bg"');
    expect(html).toContain('class="modal modal-frontier"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-action="open-modal" data-modal=""');
    expect(html).toContain('data-scroll-key="modal-frontier"');
    expect(html).toContain('class="modal-paused"');

    // All shape controls
    for (const shape of ALL_SHAPES) {
      expect(html).toContain('data-action="frontier-shape"');
      expect(html).toContain(`data-shape="${shape}"`);
    }

    // All size controls
    for (const size of ALL_SIZES) {
      expect(html).toContain('data-action="frontier-size"');
      expect(html).toContain(`data-size="${size}"`);
    }

    // Number input, apply, reroll, proceed, and back to menu
    expect(html).toContain('id="frontier-number"');
    expect(html).toContain('type="number"');
    expect(html).toContain('min="1"');
    expect(html).toContain('max="999999"');
    expect(html).toContain('value="4219"');
    expect(html).toContain('data-action="frontier-apply"');
    expect(html).toContain('data-action="frontier-reroll"');
    expect(html).toContain('data-action="new-island"');
    expect(html).toContain('data-action="open-modal" data-modal="menu"');

    // Clear save-slot notice
    expect(html).toContain(FRONTIER_DE.slotNoticeTitle);
    expect(html).toContain(FRONTIER_DE.slotNoticeBody);
  });

  it("marks only the chosen shape and size as active with matching scenic copy", () => {
    const settings: FrontierSettings = { size: 96, shape: "lagoon", number: 77777 };
    const html = renderFrontier(settings);

    expect(html).toMatch(/class="frontier-shape-card is-active"[\s\S]*?data-shape="lagoon"[\s\S]*?aria-pressed="true"/);
    expect(html).toMatch(/class="frontier-shape-card "[\s\S]*?data-shape="fjord"[\s\S]*?aria-pressed="false"/);
    expect(html).toMatch(/class="frontier-size-card is-active"[\s\S]*?data-size="96"[\s\S]*?aria-pressed="true"/);
    expect(html).toMatch(/class="frontier-size-card "[\s\S]*?data-size="72"[\s\S]*?aria-pressed="false"/);

    expect(html).toContain(FRONTIER_SHAPES.lagoon.description);
    expect(html).toContain("Nr. 77777");
    expect(html).toContain("96 × 96");
  });

  it("offers the large sizes and the Kapland style with true-to-scale size emblems", () => {
    const html = renderFrontier({ size: 160, shape: "cape", number: 2026 });
    expect(html).toMatch(/class="frontier-size-card is-active"[\s\S]*?data-size="160"[\s\S]*?aria-pressed="true"/);
    expect(html).toMatch(/class="frontier-shape-card is-active"[\s\S]*?data-shape="cape"/);
    expect(html).toContain("160 × 160");
    expect(html).toContain(FRONTIER_SHAPES.cape.description);
    expect(html).toContain(FRONTIER_DE.sizeHint);
    // Each emblem's solid square grows with the map edge; the dashed atlas square stays fixed.
    const spans = [...html.matchAll(/class="frontier-size-svg"[\s\S]*?<rect x="[\d.]+" y="[\d.]+" width="([\d.]+)"/g)].map((m) =>
      Number(m[1]),
    );
    expect(spans).toHaveLength(ALL_SIZES.length);
    ALL_SIZES.forEach((size, i) => expect(spans[i]! / spans[0]!).toBeCloseTo(size / ALL_SIZES[0]!, 5));
  });

  it("draws a chart scale bar that grows with the island it measures", () => {
    const bar = (size: FrontierSize): number => {
      const svg = renderIslandChart(encodeFrontierSeed({ size, shape: "cape", number: 5 }), {
        lit: false,
        locked: false,
        current: true,
        alt: "Vorschau",
      });
      return Number(/>(\d+) sm</.exec(svg)?.[1]);
    };
    const miles = ALL_SIZES.map(bar);
    for (const m of miles) expect(m).toBeGreaterThanOrEqual(1);
    expect(miles[3]!).toBeGreaterThan(miles[0]!);
  });

  it("clamps out-of-range numbers into 1..999999 cleanly", () => {
    const lowHtml = renderFrontier({ size: 72, shape: "delta", number: 0 });
    expect(lowHtml).toContain('value="1"');
    expect(lowHtml).toContain("Nr. 1");

    const highHtml = renderFrontier({ size: 96, shape: "lake", number: 5_000_000 });
    expect(highHtml).toContain('value="999999"');
    expect(highHtml).toContain("Nr. 999999");
  });

  it("renders a real nautical chart preview and survey metrics derived from encodeFrontierSeed", () => {
    const htmls = ALL_SHAPES.map((shape) =>
      renderFrontier({ size: 72, shape, number: 12345 }),
    );

    for (const html of htmls) {
      expect(html).toContain('class="atlas-chart-svg frontier-chart-svg"');
      expect(html).toContain('viewBox="0 0 260 166"');
      expect(html).toContain("Q"); // quadratic Bézier coastline curves
      expect(html).toContain("</svg>");
    }
    expect(new Set(htmls).size).toBe(ALL_SHAPES.length);

    // Metrics match the real generated island for the encoded seed
    const seed = encodeFrontierSeed(sample);
    const island = generateIsland(seed);
    const metrics = getIslandChartMetrics(seed);
    expect(metrics.width).toBe(island.width);
    expect(metrics.height).toBe(island.height);
    const actualLand = island.tiles.filter(
      (t) => t.terrain === "sand" || t.terrain === "grass" || t.terrain === "forest",
    ).length;
    expect(metrics.landTiles).toBe(actualLand);
    expect(metrics.coastTiles).toBeGreaterThan(0);
    expect(metrics.forestPct).toBeGreaterThanOrEqual(0);
    expect(metrics.forestPct).toBeLessThanOrEqual(100);
  });

  it("caches chart generation deterministically and handles many distinct previews safely", () => {
    const settings: FrontierSettings = { size: 72, shape: "lake", number: 31415 };
    const first = renderFrontier(settings);
    const second = renderFrontier(settings);
    expect(second).toBe(first);

    // Exercise LRU eviction cleanly across more than MAX_CHART_CACHE (64) distinct seeds.
    for (let i = 1; i <= 70; i++) {
      const svg = renderIslandChart(encodeFrontierSeed({ size: 72, shape: "fjord", number: i }), {
        lit: false,
        locked: false,
        current: true,
        alt: `Vorschau ${i}`,
      });
      expect(svg).toContain("<svg");
    }
    // Re-rendering the original seed after eviction still reproduces the exact same output.
    expect(renderFrontier(settings)).toBe(first);
  });
});

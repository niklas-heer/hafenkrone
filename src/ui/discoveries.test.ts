import { describe, expect, it } from "vitest";
import { DISCOVERIES, MILESTONES } from "../engine/discoveries.ts";
import { createInitialState } from "../engine/simulation.ts";
import { DISC } from "../i18n/discoveries.ts";
import { renderDiscoveries } from "./discoveries.ts";

function buttonFor(html: string, id: string): string {
  const card = html.slice(html.indexOf(`data-discovery="${id}"`));
  return card.slice(card.indexOf("<button"), card.indexOf("</button>"));
}

describe("discoveries modal", () => {
  it("shows every branch, node, effect and milestone", () => {
    const html = renderDiscoveries(createInitialState(5));
    expect(html).toContain('class="modal modal-discoveries"');
    expect(html).toContain(DISC.points(0));
    for (const branch of Object.values(DISC.branches)) expect(html).toContain(branch.name);
    for (const def of DISCOVERIES) {
      expect(html).toContain(`data-discovery="${def.id}"`);
      expect(html).toContain(DISC.nodes[def.id].name);
    }
    for (const m of MILESTONES) expect(html).toContain(DISC.milestone[m.kind](m.target));
    for (const art of ["school", "library", "observatory"]) expect(html).toContain(`/sprites/${art}.webp`);
    expect(html.indexOf('data-discovery="tutors"')).toBeLessThan(html.indexOf('data-discovery="depots"'));
    expect(html.indexOf('data-discovery="depots"')).toBeLessThan(html.indexOf('data-discovery="forestry"'));
  });

  it("enables research only when a point and the gold are there", () => {
    const state = createInitialState(5);
    expect(buttonFor(renderDiscoveries(state), "tutors")).toContain("disabled");
    expect(buttonFor(renderDiscoveries(state), "tutors")).toContain(DISC.block.points);
    state.stats.peakPopulation = 20;
    const html = renderDiscoveries(state);
    expect(html).toContain(DISC.points(1));
    const ready = buttonFor(html, "tutors");
    expect(ready).toContain('data-action="research" data-id="tutors"');
    expect(ready).not.toContain("disabled");
    expect(buttonFor(html, "archives")).toContain(DISC.block.previous(DISC.nodes.tutors.name));
  });

  it("offers to build an unlocked building through the shared build tool", () => {
    const state = createInitialState(5);
    state.discoveries = ["tutors"];
    const html = renderDiscoveries(state);
    expect(buttonFor(html, "tutors")).toContain('data-action="select-tool" data-tool="school" data-keep="1"');
    expect(buttonFor(html, "archives")).toContain(DISC.block.building("Schule"));
  });
});

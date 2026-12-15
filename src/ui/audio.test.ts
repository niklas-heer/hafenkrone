import { describe, expect, it } from "vitest";
import { createInitialState, computeEconomySummary } from "../engine/simulation.ts";
import { AUDIO } from "../i18n/audio.ts";
import { renderTopBar } from "./panels.ts";
import { renderModal } from "./modals.ts";

describe("music and harbor controls", () => {
  const town = createInitialState(1492);
  const economy = computeEconomySummary(town);

  it("announces the audible channels and keeps access to the mixer when muted", () => {
    for (const music of [0, 40]) {
      for (const effects of [0, 70]) {
        const bar = renderTopBar(town, economy, { music, effects });
        expect(bar).toContain('data-modal="audio" aria-haspopup="dialog"');
        expect(bar).toContain(AUDIO.status(!!music, !!effects));
      }
    }
  });

  it("exposes two labelled native faders, toggles, previews and one master control", () => {
    const modal = renderModal(town, economy, "audio", { bookTab: "goals", confirmNewIsland: false });
    expect(modal.match(/type="range"/g)).toHaveLength(2);
    for (const id of ["music", "effects"] as const) {
      expect(modal).toContain(`data-id="${id}" aria-label="${AUDIO[id]}"`);
      expect(modal).toContain(`data-volume="${id}"`);
      expect(modal).toContain(`aria-label="${AUDIO.volume(AUDIO[id])}"`);
    }
    for (const id of ["next", "sample", "master"]) {
      expect(modal).toContain(`data-action="mix" data-id="${id}"`);
    }
  });
});

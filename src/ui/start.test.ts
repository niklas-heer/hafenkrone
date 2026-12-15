import { describe, expect, it } from "vitest";
import { createInitialState, placeBuilding, stepSimulation } from "../engine/simulation.ts";
import { neighbors, replyToNeighbor } from "../engine/neighbors.ts";
import { renderNeighbors } from "./neighbors.ts";
import { surveySites } from "../engine/sites.ts";
import { encodeFrontierSeed } from "../engine/frontiers.ts";
import { START } from "../i18n/start.ts";
import { renderLibrary, renderSaveActions, renderTutorial, tutorialStep } from "./start.ts";

describe("guided start", () => {
  it.each([
    [1492, "classic"],
    [encodeFrontierSeed({ size: 128, shape: "cape", number: 1492 }), "classic"],
    [1340000042, "classic"],
    [1492, "cozy"],
    [1492, "challenge"],
  ] as const)(
    "can finish the suggested builds and answer Jette on %i in %s mode",
    (seed, mode) => {
      const state = createInitialState(seed, undefined, mode);
      for (const type of ["woodcutter", "fishery", "house", "rose_garden"] as const) {
        expect(tutorialStep(state)?.type).toBe(type);
        const site = surveySites(state, type).best!;
        expect(renderTutorial(state)).toContain(START.suggest);
        expect(placeBuilding(state, type, site.x, site.y).ok).toBe(true);
        if (tutorialStep(state)?.site) {
          state.speed = 0;
          expect(renderTutorial(state)).toContain(START.resume);
          state.speed = 1;
        }
        for (let i = 0; i < 200 && tutorialStep(state)?.site; i++) stepSimulation(state);
      }
      expect(tutorialStep(state)).toBeNull();
      expect(renderTutorial(state)).toContain(START.tour);
      expect(state.buildings).toHaveLength(9);
      expect(renderTutorial(state)).toContain(START.firstLetter);
      expect(renderTutorial(state)).toContain('data-id="meet"');
      const home = neighbors(state)[0]!.home!;
      expect(surveySites(state, "linden", null, home).best).toBeDefined();
      const house = state.buildings.find(b => b.id === home)!;
      house.onFire = true;
      expect(renderTutorial(state)).not.toContain('data-id="meet"');
      house.onFire = false;
      const before = { gold: state.gold, goods: { ...state.goods } };
      expect(replyToNeighbor(state, 0, home, 0)).toBe(true);
      expect(renderNeighbors(state, 0)).toContain('data-choice="open"');
      expect(replyToNeighbor(state, 0, home, "open")).toBe(true);
      expect(renderTutorial(state)).not.toContain('data-id="meet"');
      expect({ gold: state.gold, goods: state.goods }).toEqual(before);
    },
  );

  it("escapes player names and only shows the destructive action after a prompt", () => {
    const state = createInitialState();
    const entry = {
      name: '"><b>Emma',
      id: "123",
      seed: 1492,
      savedAt: Date.now(),
      tick: 0,
      towns: 1,
      population: 0,
      backup: false,
    };
    const view = { entries: [entry], name: entry.name };
    const list = renderLibrary(state, view, false);
    expect(list).not.toContain(entry.name);
    expect(list).not.toContain('data-id="confirm"');
    for (const action of ["remove", "load", "restartCopy"] as const) {
      const prompt = { action, entry };
      const modal = renderLibrary(state, { ...view, prompt }, false);
      expect(modal).not.toContain(entry.name);
      expect(modal).toContain(action === "remove" ? START.confirmDelete : START.keep);
      expect(renderSaveActions(prompt)).toContain('data-id="confirm"');
    }
  });
});

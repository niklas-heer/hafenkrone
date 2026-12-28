import { describe, expect, it, vi } from "vitest";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { encodeFrontierSeed } from "../engine/frontiers.ts";
import { createInitialState } from "../engine/simulation.ts";
import type { Building, GameState } from "../engine/types.ts";
import { TITLE } from "../i18n/title.ts";
import { languageOffer } from "./language.ts";
import { renderTitle } from "./title.ts";

function buttonMatches(html: string): Array<{ attrs: string; id: string; text: string }> {
  const buttons: Array<{ attrs: string; id: string; text: string }> = [];
  const pattern = /<button\b([^>]*)>([\s\S]*?)<\/button>/g;
  for (const match of html.matchAll(pattern)) {
    const attrs = match[1] ?? "";
    if (attrs.includes('data-modal="releases"')) continue;
    const id = attrs.match(/data-id="([^"]+)"/)?.[1] ?? "";
    const text = (match[2] ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    buttons.push({ attrs, id, text });
  }
  return buttons;
}

function withHouses(state: GameState, counts: Array<{ residents: number; buildProgress?: number; onFire?: boolean }>): GameState {
  const houses: Building[] = counts.map((entry, idx) => ({
    id: 900 + idx,
    type: "house",
    x: 2 + idx * 2,
    y: 2,
    buildProgress: entry.buildProgress ?? 100,
    inputBuffer: 0,
    outputBuffer: 0,
    productionProgress: 0,
    efficiency: 1,
    tier: 1,
    residents: entry.residents,
    satisfaction: 80,
    upgradeProgress: 0,
    onFire: entry.onFire ?? false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
  }));
  return { ...state, buildings: [...state.buildings, ...houses] };
}

describe("title screen", () => {
  const baseTown = createInitialState(1492);

  it("renders a dialog layer without modal-backdrop and includes original SVG artwork", () => {
    const html = renderTitle(baseTown, false, null, false);
    expect(html.startsWith('<div class="modal title-screen" role="dialog" aria-modal="true" aria-labelledby="title-screen-heading">')).toBe(true);
    expect(html).not.toContain("modal-backdrop");
    expect(html).toContain(`<h1 id="title-screen-heading" class="title-wordmark">${TITLE.heading}</h1>`);
    expect(html).toContain('class="title-crest"');
    expect(html).toContain('class="title-rule"');
    expect(html).not.toContain("<script");
  });

  it("asks the optional question below the menu with five answers and a way out", () => {
    const html = renderTitle(baseTown, false, null, false, true, 0, "open");
    const card = html.slice(html.indexOf('class="title-question"'));
    expect([...card.matchAll(/data-action="question" data-id="([^"]+)"/g)].map((m) => m[1])).toEqual(["skip", "time", "lost", "goal", "slow", "steps"]);
    expect(html.indexOf('data-id="continue"')).toBeLessThan(html.indexOf('class="title-question"'));
    expect(renderTitle(baseTown, false, null, false, true, 0, "thanks")).toContain('role="status"');
    expect(renderTitle(baseTown, false, null, false)).not.toContain("title-question");
  });

  it("shows returning island name, resident count, and Weiterbauen as the primary action", () => {
    const populated = withHouses(baseTown, [
      { residents: 18 },
      { residents: 24 },
      { residents: 10, buildProgress: 40 },
      { residents: 12, onFire: true },
    ]);
    const html = renderTitle(populated, false, null, false);
    const buttons = buttonMatches(html);

    expect(html).toContain('class="title-island"');
    expect(html).toContain("Heimatküste");
    expect(html).toContain("42 Bewohner");

    expect(buttons.map((b) => b.id)).toEqual(["continue", "new", "saves", "tutorial", "account", "audio"]);
    for (const button of buttons) {
      expect(button.attrs).toContain('data-action="title"');
    }
    expect(buttons[0]!.attrs).toContain("is-primary");
    expect(buttons[0]!.text).toBe("Weiterbauen");
    expect(buttons.filter((b) => b.attrs.includes("is-primary"))).toHaveLength(1);
    expect(buttons.find((b) => b.id === "new")?.text).toBe("Neues Spiel");
    expect(buttons.find((b) => b.id === "saves")?.text).toBe("Spielstände");
    expect(buttons.find((b) => b.id === "tutorial")?.text).toBe("Einführung");
    expect(buttons.find((b) => b.id === "account")?.text).toBe("Gast");
    expect(buttons.find((b) => b.id === "audio")?.text).toBe("Musik &amp; Ton");

    expect(html).toContain('data-modal="releases"');
    const actions = [...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]);
    expect(actions).toEqual(["title", "title", "title", "title", "title", "title", "open-modal"]);
  });

  it("promotes Einführung to primary on a fresh start, labels continue as Freies Spiel, and omits the island plaque", () => {
    const html = renderTitle(baseTown, true, null, false);
    const buttons = buttonMatches(html);

    expect(html).not.toContain('class="title-island"');
    expect(buttons.map((b) => b.id)).toEqual(["tutorial", "continue", "new", "saves", "account", "audio"]);
    expect(buttons[0]!.attrs).toContain("is-primary");
    expect(buttons[0]!.text).toBe("Einführung");
    expect(buttons[1]!.attrs).not.toContain("is-primary");
    expect(buttons[1]!.text).toBe("Freies Spiel");
    expect(buttons.filter((b) => b.attrs.includes("is-primary"))).toHaveLength(1);
  });

  it("tells only newcomers what the game is and offers the language their browser asks for", () => {
    const line = `<p class="title-tagline">${TITLE.tagline}</p>`;
    expect(TITLE.tagline).toMatch(/Aufbauspiel.*Kostenlos.*ohne Konto/);
    expect(renderTitle(baseTown, true, null, false)).toContain(line);
    const returning = renderTitle(baseTown, false, null, false);
    expect(returning).not.toContain("title-tagline");
    expect(returning).not.toContain("title-offer");

    expect(languageOffer("de")).toBe("");
    vi.stubGlobal("location", new URL("https://hafenkrone.example/?engine=webgl&lang=de"));
    expect(languageOffer("en")).toBe(
      '<a class="title-offer" href="/en/?engine=webgl&amp;lang=en" lang="en" hreflang="en">Play in English</a>');
    vi.unstubAllGlobals();
  });

  it("shows Einführung fortsetzen and hides the tutorial button when already in the tutorial", () => {
    const returningTutorial = renderTitle(withHouses(baseTown, [{ residents: 8 }]), false, "Hein", true);
    const returningButtons = buttonMatches(returningTutorial);

    expect(returningButtons.map((b) => b.id)).toEqual(["continue", "new", "saves", "account", "audio"]);
    expect(returningButtons[0]!.attrs).toContain("is-primary");
    expect(returningButtons[0]!.text).toBe("Einführung fortsetzen");
    expect(returningTutorial).not.toContain('data-id="tutorial"');
    expect(returningTutorial).toContain("Heimatküste");
    expect(returningTutorial).toContain("8 Bewohner");

    const freshTutorial = renderTitle(baseTown, true, null, true);
    const freshButtons = buttonMatches(freshTutorial);
    expect(freshButtons.map((b) => b.id)).toEqual(["continue", "new", "saves", "account", "audio"]);
    expect(freshButtons[0]!.attrs).toContain("is-primary");
    expect(freshButtons[0]!.text).toBe("Einführung fortsetzen");
    expect(freshTutorial).not.toContain('class="title-island"');
  });

  it("resolves campaign, frontier, and custom free island names for returning towns", () => {
    const campaignTown = { ...baseTown, seed: CAMPAIGN_BASE };
    expect(renderTitle(campaignTown, false, null, false)).toContain("Lindenwerder");

    const frontierTown = {
      ...baseTown,
      seed: encodeFrontierSeed({ shape: "fjord", size: 72, number: 7 }),
    };
    expect(renderTitle(frontierTown, false, null, false)).toContain("Fjordküste");

    const customTown = { ...baseTown, seed: 424242 };
    expect(renderTitle(customTown, false, null, false)).toContain("Freie Insel");
  });

  it("escapes account names and falls back to Gast when null or blank", () => {
    const escaped = renderTitle(baseTown, false, 'Opa <Hein> & "Crew"', false);
    const accountBtn = buttonMatches(escaped).find((b) => b.id === "account");
    expect(accountBtn?.text).toBe("Opa &lt;Hein&gt; &amp; &quot;Crew&quot;");
    expect(escaped).not.toContain("<Hein>");

    const blank = renderTitle(baseTown, false, "   ", false);
    expect(buttonMatches(blank).find((b) => b.id === "account")?.text).toBe("Gast");
  });
});

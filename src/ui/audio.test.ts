import { describe, expect, it } from "vitest";
import { createInitialState, computeEconomySummary } from "../engine/simulation.ts";
import { AUDIO } from "../i18n/audio.ts";
import { syncMixer } from "./audio.ts";
import { icon } from "./icons.ts";
import { renderTopBar } from "./panels.ts";
import { renderModal } from "./modals.ts";

function fakeMixerRoot() {
  const makeNode = () => {
    const attrs = new Map<string, string>();
    const vars = new Map<string, string>();
    let html = "";
    const node = {
      valueAsNumber: NaN,
      textContent: "",
      disabled: false,
      htmlWrites: 0,
      get innerHTML() {
        return html;
      },
      set innerHTML(v: string) {
        html = v;
        node.htmlWrites++;
        node.textContent = v.replace(/<[^>]*>/g, "");
      },
      style: { setProperty: (k: string, v: string) => vars.set(k, v), get: (k: string) => vars.get(k) },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k),
    };
    return node;
  };
  const strips = Object.fromEntries(
    (["music", "effects", "voice"] as const).map((ch) => {
      const slider = makeNode();
      const percent = makeNode();
      const toggle = makeNode();
      const previewBtn = makeNode();
      const previewSpan = makeNode();
      return [
        ch,
        {
          slider,
          percent,
          toggle,
          previewBtn,
          previewSpan,
          querySelector(sel: string) {
            if (sel === "input") return slider;
            if (sel === ".mix-percent") return percent;
            if (sel === ".mix-switch") return toggle;
            if (sel === ".mix-preview button") return previewBtn;
            return null;
          },
        },
      ];
    }),
  );
  const master = makeNode();
  const root = {
    querySelector(sel: string) {
      const m = sel.match(/^\[data-strip="(music|effects|voice)"\]$/);
      if (m) return strips[m[1] as "music" | "effects" | "voice"];
      if (sel === '[data-strip="music"] .mix-preview span') return strips.music!.previewSpan;
      if (sel === ".mix-master") return master;
      return null;
    },
  } as unknown as HTMLElement;
  return { root, strips, master };
}

describe("music and harbor controls", () => {
  const town = createInitialState(1492);
  const economy = computeEconomySummary(town);

  it("announces all audible channel combinations and shows the voice icon when only the narrator is on", () => {
    for (const music of [0, 40]) {
      for (const effects of [0, 70]) {
        for (const voice of [0, 80]) {
          const bar = renderTopBar(town, economy, { music, effects, voice });
          expect(bar).toContain('data-modal="audio" aria-haspopup="dialog"');
          expect(bar).toContain(AUDIO.status(!!music, !!effects, !!voice));
          const expectedIcon = music ? "music" : effects ? "soundOn" : voice ? "voice" : "musicOff";
          const audioButton = bar.match(/<button[^>]*data-modal="audio"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? "";
          expect(audioButton).toContain(icon(expectedIcon));
        }
      }
    }
    expect(AUDIO.status(false, false, false)).toBe("Stumm");
    expect(AUDIO.status(false, false, true)).toBe("Nur Hafenmeister");
    expect(AUDIO.status(true, true, true)).toBe("Musik, Geräusche und Hafenmeister an");
  });

  it("exposes three labelled native faders, toggles, previews with AI voice disclosure and one master control", () => {
    const modal = renderModal(town, economy, "audio", { bookTab: "goals", confirmNewIsland: false });
    expect(modal.match(/type="range"/g)).toHaveLength(3);
    for (const id of ["music", "effects", "voice"] as const) {
      expect(modal).toContain(`data-strip="${id}"`);
      expect(modal).toContain(`data-id="${id}" aria-label="${AUDIO[id]}"`);
      expect(modal).toContain(`data-volume="${id}"`);
      expect(modal).toContain(`aria-label="${AUDIO.volume(AUDIO[id])}"`);
    }
    for (const id of ["next", "sample", "preview", "master"]) {
      expect(modal).toContain(`data-action="mix" data-id="${id}"`);
    }
    expect(modal).toContain(AUDIO.voice);
    expect(modal).toContain(AUDIO.narrator);
    expect(modal).toContain("KI-Stimme");
    expect(modal).toContain(AUDIO.preview);
    expect(modal).toContain(icon("voice"));
  });

  it("syncs the narrator strip independently and keeps master mute active when only voice is audible", () => {
    const { root, strips, master } = fakeMixerRoot();

    syncMixer(root, { music: 0, effects: 0, voice: 85, theme: null });
    expect(strips.voice!.slider.valueAsNumber).toBe(85);
    expect(strips.voice!.percent.textContent).toBe("85 %");
    expect(strips.voice!.slider.getAttribute("aria-valuetext")).toBe("85 %");
    expect(strips.voice!.slider.style.get("--volume")).toBe("85%");
    expect(strips.voice!.toggle.getAttribute("aria-pressed")).toBe("true");
    expect(strips.voice!.toggle.textContent).toBe(AUDIO.on);
    expect(strips.voice!.previewBtn.disabled).toBe(false);
    expect(strips.music!.previewBtn.disabled).toBe(true);
    expect(strips.effects!.previewBtn.disabled).toBe(true);
    expect(master.innerHTML).toContain(AUDIO.mute);
    expect(master.innerHTML).toContain(icon("soundOff"));
    expect(master.htmlWrites).toBe(1);

    // Repeating the same state leaves the master button untouched (preserves focus/pointer capture).
    syncMixer(root, { music: 0, effects: 0, voice: 85, theme: null });
    expect(master.htmlWrites).toBe(1);

    syncMixer(root, { music: 0, effects: 0, voice: 0, theme: null });
    expect(strips.voice!.toggle.getAttribute("aria-pressed")).toBe("false");
    expect(strips.voice!.toggle.textContent).toBe(AUDIO.off);
    expect(strips.voice!.previewBtn.disabled).toBe(true);
    expect(master.innerHTML).toContain(AUDIO.restore);
    expect(master.innerHTML).toContain(icon("soundOn"));
    expect(master.htmlWrites).toBe(2);
  });
});

import { readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NARRATION, type NarrationEvent } from "../i18n/narration.ts";
import { shouldPrecacheAsset } from "../pwa/swTemplate.ts";
import { clipPath } from "./harborVoice.ts";

describe("German harbor master recordings", () => {
  it("ships one offline clip for each line and no unused recordings", () => {
    const expected: string[] = [];
    for (const event of Object.keys(NARRATION) as NarrationEvent[]) {
      NARRATION[event].forEach((line, index) => {
        expect(line.trim()).not.toBe("");
        const path = clipPath({ event, index });
        expect(shouldPrecacheAsset(path)).toBe(true);
        const file = new URL("../../public/" + path, import.meta.url);
        expect(statSync(file).size, path).toBeGreaterThan(5000);
        expected.push(path);
      });
    }
    const clips = readdirSync(new URL("../../public/voice/de/", import.meta.url))
      .filter((name) => name.endsWith(".mp3"))
      .map((name) => "voice/de/" + name);
    expect(clips.sort()).toEqual(expected.sort());
  });
});

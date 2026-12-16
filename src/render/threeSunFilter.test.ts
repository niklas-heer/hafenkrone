import { ShaderChunk } from "three";
import { expect, it } from "vitest";
import { stableSunFilter } from "./threeSunFilter.ts";

it("keeps the sun's PCF taps fixed when the camera moves", () => {
  const source = ShaderChunk.shadowmap_pars_fragment;
  const filtered = stableSunFilter(source);
  const sun = filtered.slice(filtered.indexOf("float getShadow( sampler2DShadow"), filtered.indexOf("return mix( 1.0, shadow, shadowIntensity );"));
  expect(sun).toContain("vogelDiskSample");
  expect(sun).not.toContain("gl_FragCoord");
  expect(stableSunFilter(filtered)).toBe(filtered);
  expect(filtered.slice(filtered.indexOf("float getPointShadow"))).toBe(source.slice(source.indexOf("float getPointShadow")));
});

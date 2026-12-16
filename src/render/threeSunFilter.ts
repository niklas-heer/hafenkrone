import { ShaderChunk } from "three";

// Three rotates its five PCF taps using the screen pixel as a seed. Moving the
// camera then changes the brightness at a stationary point on the quay. Hold
// the rotation fixed in the sun's shadow map. Keep hardware PCF and all five
// taps, including on iPad. Leave the separate point-light filter alone.
const screenRotation = "float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;";

export function stableSunFilter(source: string): string {
  const start = source.indexOf("float getShadow( sampler2DShadow");
  const end = source.indexOf("return mix( 1.0, shadow, shadowIntensity );", start);
  if (start < 0 || end < 0) return source;
  return source.slice(0, start) + source.slice(start, end).replace(screenRotation, "const float phi = 0.0;")
    + source.slice(end);
}

// Install before compiling the first material. All island materials, including
// the terrain and instanced crowds, share this shader chunk.
export function installSunFilter() {
  ShaderChunk.shadowmap_pars_fragment = stableSunFilter(ShaderChunk.shadowmap_pars_fragment);
}

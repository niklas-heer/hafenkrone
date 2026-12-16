import { renderReverbImpulse } from "./instruments.ts";

/** Five seconds of warm pink noise (Paul Kellet's filter) with a click-free loop seam. */
function renderSurf(sampleRate: number): Float32Array {
  const length = sampleRate * 5;
  const fade = Math.floor(sampleRate * 0.35);
  const raw = new Float32Array(length + fade);
  let [b0, b1, b2, b3, b4, b5, b6] = [0, 0, 0, 0, 0, 0, 0];
  let peak = 0.001;
  for (let i = 0; i < raw.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
    b6 = white * 0.115926;
    peak = Math.max(peak, Math.abs(raw[i]!));
  }

  const channel = new Float32Array(length);
  const norm = 0.65 / peak;
  for (let i = 0; i < length; i++) {
    // Crossfade the head with the overflow tail so the loop point is inaudible.
    const alpha = i < fade ? 0.5 - 0.5 * Math.cos((Math.PI * i) / fade) : 1;
    const tail = i < fade ? raw[length + i]! : 0;
    channel[i] = (raw[i]! * alpha + tail * (1 - alpha)) * norm;
  }
  return channel;
}

/** The first gesture only has to unlock the device. Synthesize at its actual sample rate. */
export function renderCoast(sampleRate: number) {
  const [left, right] = renderReverbImpulse(sampleRate, 1.9, 7);
  return { left, right, surf: renderSurf(sampleRate) };
}

export type Coast = ReturnType<typeof renderCoast>;

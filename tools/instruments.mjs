/**
 * Builds the orchestra: public-domain single-note recordings become one small file per
 * instrument, plus the table that says where each note sits, how it is tuned and where it
 * loops. Run it only to change the instruments: `node tools/instruments.mjs`.
 *
 * The recordings come from two CC0 libraries by Versilian Studios:
 * VSCO 2 Community Edition and the Versilian Community Sample Library.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";

const LIBRARIES = {
  vsco: "sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e",
  vcsl: "sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e",
};
const RAW = ".lab/music/raw";
const OUT = "public/music";
const RATE = 32000;
/** A short click opens every file. Its position tells the player how far a decoder shifts the sound. */
const MARK = 0.05;
const FIRST_NOTE = 0.25;
const GAP = 0.12;

/** Most of these libraries write notes an octave below the sounding pitch; `octave` says otherwise.
 * Sustained instruments loop a steady stretch; struck and plucked ones ring out for `ring` seconds. */
const SOURCES = {
  flute: { library: "vsco", notes: {
    C3: "Woodwinds/Flute/susvib/LDFlute_susvib_C3_v1_1.wav",
    E3: "Woodwinds/Flute/susvib/LDFlute_susvib_E3_v1_1.wav",
    A3: "Woodwinds/Flute/susvib/LDFlute_susvib_A3_v1_1.wav",
    C4: "Woodwinds/Flute/susvib/LDFlute_susvib_C4_v1_1.wav",
    E4: "Woodwinds/Flute/susvib/LDFlute_susvib_E4_v1_1.wav",
    A4: "Woodwinds/Flute/susvib/LDFlute_susvib_A4_v1_1.wav",
    C5: "Woodwinds/Flute/susvib/LDFlute_susvib_C5_v1_1.wav",
  } },
  recorder: { library: "vcsl", notes: {
    F3: "Aerophones/Edge-blown Aerophones/Baroque Alto Recorder/SusVib/AltRecorder_SusVib_F3_rr1_Main.wav",
    "G#3": "Aerophones/Edge-blown Aerophones/Baroque Alto Recorder/SusVib/AltRecorder_SusVib_G#3_rr1_Main.wav",
    C4: "Aerophones/Edge-blown Aerophones/Baroque Alto Recorder/SusVib/AltRecorder_SusVib_C4_rr1_Main.wav",
    E4: "Aerophones/Edge-blown Aerophones/Baroque Alto Recorder/SusVib/AltRecorder_SusVib_E4_rr1_Main.wav",
    "G#4": "Aerophones/Edge-blown Aerophones/Baroque Alto Recorder/SusVib/AltRecorder_SusVib_G#4_rr1_Main.wav",
    C5: "Aerophones/Edge-blown Aerophones/Baroque Alto Recorder/SusVib/AltRecorder_SusVib_C5_rr1_Main.wav",
  } },
  oboe: { library: "vsco", notes: {
    "A#2": "Woodwinds/Oboe/Vib/Oboe_Vib_A#2_v1_Main.wav",
    D3: "Woodwinds/Oboe/Vib/Oboe_Vib_D3_v1_Main.wav",
    F3: "Woodwinds/Oboe/Vib/Oboe_Vib_F3_v1_Main.wav",
    "A#3": "Woodwinds/Oboe/Vib/Oboe_Vib_A#3_v1_Main.wav",
    D4: "Woodwinds/Oboe/Vib/Oboe_Vib_D4_v1_Main.wav",
    F4: "Woodwinds/Oboe/Vib/Oboe_Vib_F4_v1_Main.wav",
    "A#4": "Woodwinds/Oboe/Vib/Oboe_Vib_A#4_v1_Main.wav",
  } },
  clarinet: { library: "vsco", notes: {
    D2: "Woodwinds/Clarinet/susLong/DCClar_susLong_D2_v1_rr1_sum.wav",
    F2: "Woodwinds/Clarinet/susLong/DCClar_susLong_F2_v1_rr1_sum.wav",
    "A#2": "Woodwinds/Clarinet/susLong/DCClar_susLong_A#2_v1_rr1_sum.wav",
    D3: "Woodwinds/Clarinet/susLong/DCClar_susLong_D3_v1_rr1_sum.wav",
    F3: "Woodwinds/Clarinet/susLong/DCClar_susLong_F3_v1_rr1_sum.wav",
    "A#3": "Woodwinds/Clarinet/susLong/DCClar_susLong_A#3_v1_rr1_sum.wav",
    D4: "Woodwinds/Clarinet/susLong/DCClar_susLong_D4_v1_rr1_sum.wav",
    F4: "Woodwinds/Clarinet/susLong/DCClar_susLong_F4_v1_rr1_sum.wav",
  } },
  horn: { library: "vsco", notes: {
    G1: "Brass/F Horn/sus/MOHorn_sus_G1_v1_1.wav",
    "A#1": "Brass/F Horn/sus/MOHorn_sus_A#1_v1_1.wav",
    D2: "Brass/F Horn/sus/MOHorn_sus_D2_v1_1.wav",
    F2: "Brass/F Horn/sus/MOHorn_sus_F2_v1_1.wav",
    A2: "Brass/F Horn/sus/MOHorn_sus_A2_v1_1.wav",
    C3: "Brass/F Horn/sus/MOHorn_sus_C3_v1_1.wav",
    D4: "Brass/F Horn/sus/MOHorn_sus_D4_v1_1.wav",
  } },
  fiddle: { library: "vsco", octave: 0, notes: {
    G3: "Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_G3_p.wav",
    C4: "Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_C4_p.wav",
    E4: "Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_E4_p.wav",
    G4: "Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_G4_p.wav",
    C5: "Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_C5_p.wav",
    E5: "Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_E5_p.wav",
    A5: "Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_A5_p.wav",
    C6: "Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_C6_p.wav",
  } },
  violins: { library: "vsco", hold: 3.8, blend: 0.45, least: 1.6, notes: {
    G2: "Strings/Violin Section/susVib/VlnEns_susVib_G2_v1.wav",
    B2: "Strings/Violin Section/susVib/VlnEns_susVib_B2_v1.wav",
    D3: "Strings/Violin Section/susVib/VlnEns_susVib_D3_v1.wav",
    "F#3": "Strings/Violin Section/susVib/VlnEns_susVib_F#3_v1.wav",
    A3: "Strings/Violin Section/susVib/VlnEns_susVib_A3_v1.wav",
    C4: "Strings/Violin Section/susVib/VlnEns_susVib_C4_v1.wav",
    E4: "Strings/Violin Section/susVib/VlnEns_susVib_E4_v1.wav",
    G4: "Strings/Violin Section/susVib/VlnEns_susVib_G4_v1.wav",
    B4: "Strings/Violin Section/susVib/VlnEns_susVib_B4_v1.wav",
  } },
  violas: { library: "vsco", hold: 3.8, blend: 0.45, least: 1.6, notes: {
    C2: "Strings/Viola Section/susvib/ViolaEns_susvib_C2_v1_1.wav",
    E2: "Strings/Viola Section/susvib/ViolaEns_susvib_E2_v1_1.wav",
    G2: "Strings/Viola Section/susvib/ViolaEns_susvib_G2_v1_1.wav",
    B2: "Strings/Viola Section/susvib/ViolaEns_susvib_B2_v1_1.wav",
    D3: "Strings/Viola Section/susvib/ViolaEns_susvib_D3_v1_1.wav",
    F3: "Strings/Viola Section/susvib/ViolaEns_susvib_F3_v1_1.wav",
    A3: "Strings/Viola Section/susvib/ViolaEns_susvib_A3_v1_1.wav",
    C4: "Strings/Viola Section/susvib/ViolaEns_susvib_C4_v1_1.wav",
  } },
  cello: { library: "vsco", hold: 3.8, blend: 0.45, least: 1.6, notes: {
    C1: "Strings/Cello Section/susvib/susvib_C1_v1_1.wav",
    E1: "Strings/Cello Section/susvib/susvib_E1_v1_1.wav",
    G1: "Strings/Cello Section/susvib/susvib_G1_v1_1.wav",
    B1: "Strings/Cello Section/susvib/susvib_B1_v1_1.wav",
    D2: "Strings/Cello Section/susvib/susvib_D2_v1_1.wav",
    F2: "Strings/Cello Section/susvib/susvib_F2_v1_1.wav",
    A2: "Strings/Cello Section/susvib/susvib_A2_v1_1.wav",
    C3: "Strings/Cello Section/susvib/susvib_C3_v1_1.wav",
    E3: "Strings/Cello Section/susvib/susvib_E3_v1_1.wav",
    G3: "Strings/Cello Section/susvib/susvib_G3_v1_1.wav",
    B3: "Strings/Cello Section/susvib/susvib_B3_v1_1.wav",
  } },
  bass: { library: "vsco", ring: 2.4, notes: {
    E0: "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_E0_v1_rr1.wav",
    G0: "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_G0_v1_rr1.wav",
    "A#0": "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_A#0_v1_rr1.wav",
    D1: "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_D1_v1_rr1.wav",
    "F#1": "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_F#1_v1_rr1.wav",
    A1: "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_A1_v1_rr1.wav",
    "C#2": "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_C#2_v1_rr1.wav",
    E2: "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_E2_v1_rr1.wav",
  } },
  harp: { library: "vcsl", octave: 0, ring: 3.2, notes: {
    D2: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_D2_mf1.wav",
    F2: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_F2_mf1.wav",
    A2: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_A2_mf1.wav",
    C3: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_C3_mf3.wav",
    E3: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_E3_mf1.wav",
    G3: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_G3_mf1.wav",
    B3: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_B3_mf1.wav",
    D4: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_D4_mf1.wav",
    F4: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_F4_mf1.wav",
    A4: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_A4_mf1.wav",
    C5: "Chordophones/Composite Chordophones/Concert Harp/KSHarp_C5_mf1.wav",
  } },
  lute: { library: "vcsl", ring: 2.6, notes: {
    D2: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str1_Main_D2_vl2_rr1.wav",
    G2: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str1_Main_G2_vl2_rr1.wav",
    A2: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str2_Main_A2_vl2_rr1.wav",
    B2: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str2_Main_B2_vl2_rr1.wav",
    D3: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str2_Main_D3_vl2_rr1.wav",
    E3: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str3_Main_E3_vl2_rr1.wav",
    G3: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str3_Main_G3_vl2_rr1.wav",
    A3: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str3_Main_A3_vl2_rr1.wav",
    B3: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str3_Main_B3_vl2_rr1.wav",
    D4: "Chordophones/Composite Chordophones/Strumstick/Finger/Strumstick_Finger_Str3_Main_D4_vl2_rr1.wav",
  } },
  glock: { library: "vcsl", ring: 2.6, notes: {
    G4: "Idiophones/Struck Idiophones/Glockenspiel/glock_soft_G4_01.wav",
    C5: "Idiophones/Struck Idiophones/Glockenspiel/glock_soft_C5_02.wav",
    G5: "Idiophones/Struck Idiophones/Glockenspiel/glock_soft_G5_01.wav",
    C6: "Idiophones/Struck Idiophones/Glockenspiel/glock_soft_C6_01.wav",
  } },
  chimes: { library: "vcsl", ring: 3, notes: {
    D3: "Idiophones/Struck Idiophones/Hand Chimes/sus_D3_r01_main.wav",
    "F#3": "Idiophones/Struck Idiophones/Hand Chimes/sus_F#3_r01_main.wav",
    "A#3": "Idiophones/Struck Idiophones/Hand Chimes/sus_A#3_r01_main.wav",
    D4: "Idiophones/Struck Idiophones/Hand Chimes/sus_D4_r01_main.wav",
    "F#4": "Idiophones/Struck Idiophones/Hand Chimes/sus_F#4_r01_main.wav",
    A4: "Idiophones/Struck Idiophones/Hand Chimes/sus_A4_r01_main.wav",
    D5: "Idiophones/Struck Idiophones/Hand Chimes/sus_D5_r01_main.wav",
  } },
  drum: { library: "vcsl", ring: 1.4, pitched: false, notes: {
    "Hit_v2_rr1": "Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr1_Sum.wav",
    "Hit_v2_rr2": "Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr2_Sum.wav",
    "HitMuted_v2_rr1": "Membranophones/Struck Membranophones/Frame Drum/HDrumL_HitMuted_v2_rr1_Sum.wav",
    "HitMuted_v2_rr2": "Membranophones/Struck Membranophones/Frame Drum/HDrumL_HitMuted_v2_rr2_Sum.wav",
  } },
  tap: { library: "vcsl", ring: 0.7, pitched: false, notes: {
    "Hit_v2_rr1": "Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_v2_rr1_Sum.wav",
    "Hit_v2_rr2": "Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_v2_rr2_Sum.wav",
    "HitMuted_v2_rr1": "Membranophones/Struck Membranophones/Frame Drum/HDrumS_HitMuted_v2_rr1_Sum.wav",
    "HitMuted_v2_rr2": "Membranophones/Struck Membranophones/Frame Drum/HDrumS_HitMuted_v2_rr2_Sum.wav",
  } },
  jingle: { library: "vcsl", ring: 0.9, pitched: false, notes: {
    "Shake_rr1": "Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr1_Mid.wav",
    "Shake_rr2": "Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr2_Mid.wav",
  } },
};

const read = (path) => {
  const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-ac", "2", "-ar", String(RATE), "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  const both = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
  const left = both.filter((_, i) => i % 2 === 0), right = both.filter((_, i) => i % 2 === 1);
  let ll = 0, rr = 0, lr = 0;
  for (let i = 0; i < left.length; i++) { ll += left[i] ** 2; rr += right[i] ** 2; lr += left[i] * right[i]; }
  // Widely spaced microphones would cancel in a sum. Those notes keep their stronger side.
  if (lr / Math.sqrt(ll * rr) < 0.35) return ll > rr ? left : right;
  return left.map((v, i) => (v + right[i]) / 2);
};

const rms = (x, from, to) => {
  let sum = 0;
  from = Math.max(0, from | 0); to = Math.min(x.length, to | 0);
  for (let i = from; i < to; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / Math.max(1, to - from));
};
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const hertz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const midiOf = (hz) => 69 + 12 * Math.log2(hz / 440);

/** The played pitch, searched within a tritone around the written note in any octave (YIN). */
function pitch(x, from, to, low, high) {
  const found = [];
  const size = Math.round(Math.max(0.05, 4 / low) * RATE);
  const shortest = Math.floor(RATE / high), longest = Math.ceil(RATE / low);
  for (let at = from; at + size + longest < to; at += Math.max(size, (to - from) / 24)) {
    at |= 0;
    const d = new Float64Array(longest + 2);
    for (let lag = 1; lag <= longest + 1; lag++) for (let i = 0; i < size; i++) d[lag] += (x[at + i] - x[at + i + lag]) ** 2;
    let sum = 0, best = 0, least = Infinity;
    const n = d.map((v, lag) => (lag ? (sum += v, (v * lag) / (sum || 1)) : 1));
    for (let lag = shortest; lag <= longest; lag++) if (n[lag] < 0.12 && n[lag] <= n[lag + 1]) { best = lag; least = n[lag]; break; }
    if (!best) for (let lag = shortest; lag <= longest; lag++) if (n[lag] < least) { least = n[lag]; best = lag; }
    if (least > 0.4) continue;
    const a = d[best - 1], b = d[best], c = d[best + 1];
    found.push(midiOf(RATE / (best + (a - c) / (2 * (a - 2 * b + c) || 1))));
  }
  return found.length ? median(found) : NaN;
}

/** Evens out the slow fading and leaning of a held note, so its loop has no step in loudness. */
function level(x, from, to) {
  const step = RATE / 50, frames = [];
  for (let i = 0; i < x.length; i += step) frames.push(rms(x, i - RATE * 0.15, i + RATE * 0.15));
  const target = median(frames.slice(from / step, to / step));
  return x.map((v, i) => {
    const f = Math.min(frames.length - 1.001, i / step), k = f | 0;
    const now = frames[k] * (1 - f + k) + frames[k + 1] * (f - k);
    const amount = Math.min(1, Math.max(0, (i - from * 0.5) / (from * 0.5)));
    return v * (1 + amount * (Math.min(4, Math.max(0.3, target / now)) - 1));
  });
}

/** Finds two moments that sound alike and blends them, then repeats the opening of the loop behind it. */
function loop(x, { from, to, blend, least }) {
  const window = Math.round(0.12 * RATE), end = to - blend;
  let best = -Infinity, start = from;
  const energy = (at) => rms(x, at, at + window) * Math.sqrt(window);
  const ee = energy(end - window);
  for (let pass = 0, step = 3, a = from, b = end - least; pass < 2; pass++) {
    for (let s = a; s < b; s += step) {
      let dot = 0;
      for (let i = 0; i < window; i += pass ? 1 : 2) dot += x[s - window + i] * x[end - window + i];
      const score = (dot * (pass ? 1 : 2)) / (ee * energy(s - window));
      if (score > best) { best = score; start = s; }
    }
    a = Math.max(from, start - 4); b = start + 5; step = 1; best = -Infinity;
  }
  const alike = (() => { let dot = 0; for (let i = 0; i < window; i++) dot += x[start - window + i] * x[end - window + i]; return dot / (ee * energy(start - window)); })();
  const spare = Math.round(0.1 * RATE);
  const out = new Float32Array(end + spare);
  out.set(x.subarray(0, end));
  // Similar waves add up straight; unrelated ones need more of both to stay equally loud.
  for (let i = 0; i < blend; i++) {
    const t = i / blend, s = 0.5 - 0.5 * Math.cos(Math.PI * t), k = Math.max(0, alike);
    const norm = Math.sqrt(s * s + (1 - s) ** 2 + 2 * k * s * (1 - s));
    out[end - blend + i] = (x[end - blend + i] * (1 - s) + x[start - blend + i] * s) / norm;
  }
  for (let i = 0; i < spare; i++) out[end + i] = x[start + i];
  // The player loops slightly later than the seam. Small decoder shifts then stay harmless.
  return { data: out, loopStart: start + spare / 2, loopEnd: end + spare / 2, alike };
}

const table = {};
let total = 0;
mkdirSync(RAW, { recursive: true });
mkdirSync(OUT, { recursive: true });
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
for (const [name, spec] of Object.entries(SOURCES)) {
  const notes = [], parts = [];
  let at = Math.round(FIRST_NOTE * RATE);
  for (const [written, path] of Object.entries(spec.notes)) {
    const raw = `${RAW}/${name}__${written.replace("#", "s")}.wav`;
    if (!existsSync(raw)) {
      const url = "https://raw.githubusercontent.com/" + LIBRARIES[spec.library] + "/" + path.split("/").map(encodeURIComponent).join("/");
      const response = await fetch(url);
      if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
      writeFileSync(raw, Buffer.from(await response.arrayBuffer()));
    }
    let x = read(raw);
    const steady = spec.ring ? 0 : median(Array.from({ length: 40 }, (_, i) => rms(x, (x.length * (i + 8)) / 60, (x.length * (i + 9)) / 60)));
    let peak = 0;
    for (const v of x) peak = Math.max(peak, Math.abs(v));
    // Struck notes begin just before the hit, held ones once the tone has begun to speak.
    let start = 0;
    if (spec.ring) { while (Math.abs(x[start]) < peak * 0.04) start++; start -= RATE * 0.002; }
    else { while (rms(x, start, start + RATE * 0.02) < steady * (spec.speak ?? 0.2)) start += 32; start -= RATE * 0.005; }
    x = x.slice(Math.max(0, start | 0));
    const note = { at: 0, root: 0 };
    if (spec.pitched !== false) {
      const wanted = NAMES[written[0]] + (written.includes("#") ? 1 : 0) + 12 * (Number(written.at(-1)) + 1 + (spec.octave ?? 1));
      const window = spec.ring ? [0.08, Math.min(1.2, x.length / RATE)] : [0.5, Math.min(4, x.length / RATE - 0.4)];
      const heard = pitch(x, window[0] * RATE, window[1] * RATE, hertz(wanted - 4), hertz(wanted + 4));
      note.root = Number(heard.toFixed(2));
      note.cents = Math.round((heard - wanted) * 100);
    }
    if (spec.ring) {
      const length = Math.min(x.length, Math.round(spec.ring * RATE));
      x = x.slice(0, length);
      const fade = Math.min(length, RATE * (spec.fade ?? 0.6));
      for (let i = 0; i < fade; i++) x[length - 1 - i] *= (i / fade) ** 1.5;
      const loud = rms(x, 0, RATE * (spec.pitched === false ? 0.12 : 0.5));
      const gain = Math.min((spec.pitched === false ? 0.22 : 0.16) / loud, 0.9 / peak);
      x = x.map((v) => v * gain);
    } else {
      const seconds = spec.hold ?? 3.2;
      const from = Math.round(0.6 * RATE), to = Math.min(x.length - RATE * 0.5, Math.round(seconds * RATE)) | 0;
      x = level(x, from, to);
      const looped = loop(x, { from: from + RATE * 0.4, to, blend: Math.round((spec.blend ?? 0.2) * RATE), least: Math.round((spec.least ?? 0.9) * RATE) });
      const loud = rms(looped.data, from, to);
      x = looped.data.map((v) => (v * 0.16) / loud);
      note.loop = [looped.loopStart, looped.loopEnd];
      note.alike = looped.alike;
    }
    for (let i = 0; i < 48; i++) x[i] *= i / 48;
    note.at = at;
    note.length = x.length;
    parts.push([at, x]);
    at += x.length + Math.round(GAP * RATE);
    notes.push(note);
  }
  const all = new Float32Array(at + RATE * 0.1);
  for (let i = 0; i < 32; i++) all[Math.round(MARK * RATE) + i] = 0.8 * Math.sin((Math.PI * i) / 32);
  for (const [from, x] of parts) all.set(x, from);
  let top = 0;
  for (const v of all) top = Math.max(top, Math.abs(v));
  const scale = Math.min(1, 0.95 / top);
  if (scale < 0.98) console.warn(`${name} is ${scale.toFixed(2)} as loud as the others`);
  for (let i = 0; i < all.length; i++) if (i > FIRST_NOTE * RATE - 1) all[i] *= scale;
  const file = `${OUT}/${name}.mp3`;
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", String(spec.quality ?? 4), file], { input: Buffer.from(all.buffer) });
  const size = statSync(file).size;
  total += size;
  const s = (n) => Number((n / RATE).toFixed(5));
  table[name] = notes.map((n) => ({ root: n.root, at: s(n.at), seconds: s(n.length), ...(n.loop ? { loop: [s(n.at + n.loop[0]), s(n.at + n.loop[1])] } : {}) }))
    .sort((a, b) => a.root - b.root);
  console.log(name.padEnd(9), `${(all.length / RATE).toFixed(0)} s ${(size / 1024).toFixed(0)} KB scale ${scale.toFixed(2)}`,
    notes.map((n) => `${n.root}${n.cents === undefined ? "" : `(${n.cents})`}${n.alike === undefined ? "" : `~${n.alike.toFixed(2)}`}`).join(" "));
}
console.log(`${(total / 1024 / 1024).toFixed(2)} MB`);
const rows = Object.entries(table).map(([name, notes]) => `  ${name}: [\n${notes.map((n) => `    ${JSON.stringify(n).replace(/"(\w+)":/g, " $1: ").replace(/,/g, ", ").replace(/,  /g, ", ").replace(/}$/, " }")},`).join("\n")}\n  ],`);
writeFileSync("src/audio/recordings.ts", `// Written by tools/instruments.mjs. Do not edit by hand.
import type { InstrumentName } from "./instruments.ts";

export interface Recording {
  /** The played pitch as a MIDI number with its tuning error, or 0 for a drum. */
  root: number;
  /** Where the note begins in the instrument's file, and how long it sounds, in seconds. */
  at: number;
  seconds: number;
  /** The stretch that repeats while a wind or string note is held. */
  loop?: readonly [from: number, to: number];
}

/** Position of the click that opens every file, in seconds. */
export const MARK = ${MARK};

export const RECORDINGS: Record<InstrumentName, readonly Recording[]> = {
${rows.join("\n")}
};
`);

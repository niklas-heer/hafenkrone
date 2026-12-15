import * as THREE from "three";

/** Fast deterministic integer hash in [0, 1) for seamless tileable procedural textures. */
function periodicHash(ix: number, iy: number, px: number, py: number, seed: number): number {
  const wx = ((ix % px) + px) % px;
  const wy = ((iy % py) + py) % py;
  let n = Math.imul(wx, 374761393) + Math.imul(wy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Smooth periodic 2D value noise that tiles seamlessly over [0, 1) x [0, 1). */
function tileableNoise2D(u: number, v: number, periodX: number, periodY: number, seed: number): number {
  const x = u * periodX;
  const y = v * periodY;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = periodicHash(ix, iy, periodX, periodY, seed);
  const b = periodicHash(ix + 1, iy, periodX, periodY, seed);
  const c = periodicHash(ix, iy + 1, periodX, periodY, seed);
  const d = periodicHash(ix + 1, iy + 1, periodX, periodY, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function configureSeamlessTexture(
  tex: THREE.DataTexture,
  colorSpace: THREE.ColorSpace,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping,
): THREE.DataTexture {
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = wrapT;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Synthesizes a seamless painterly brushwork & botanical micro-detail texture
 * for island meadows, sand dunes, shingle coves, and rocky bluffs. Kept luminous
 * so vertex-colored biome hues stay vibrant while adding rich tactile brushwork.
 */
export function createPainterlyTerrainMap(seed: number): THREE.DataTexture {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      // Domain warp (strictly periodic over [0, 1)) breaks grid-aligned brushwork
      const warpU = (tileableNoise2D(u, v, 5, 5, seed + 5) - 0.5) * 0.09;
      const warpV = (tileableNoise2D(u, v, 5, 5, seed + 17) - 0.5) * 0.09;

      // Soft painterly gouache wash
      const wash = tileableNoise2D(u + warpU, v + warpV, 6, 6, seed + 11);
      // Crossed organic grass/sand brush strokes (0.25 * 16 = 4 and 0.25 * 16 = 4 -> exact tile wrap)
      const strokeA = tileableNoise2D(u + v * 0.25 + warpU * 0.5, v + warpV * 0.5, 16, 32, seed + 29);
      const strokeB = tileableNoise2D(u + warpU * 0.4, v - u * 0.25 + warpV * 0.4, 28, 16, seed + 47);
      // Fine clover/tuft and mineral pebble fleck
      const tuft = tileableNoise2D(u, v, 48, 48, seed + 71);
      const fine = tileableNoise2D(u, v, 72, 72, seed + 83);

      const tone = 0.24 * wash + 0.26 * strokeA + 0.2 * strokeB + 0.18 * tuft + 0.12 * fine;
      const warmDab = (strokeA - strokeB) * 18 + (wash - 0.5) * 10;
      // Crisp micro-tuft highlight & soft shadow pocket for tactile painterly ground feel
      const tuftAccent = (tuft - 0.5) * 24 + (fine - 0.5) * 16;
      const base = 194 + tone * 60 + tuftAccent * 0.58;

      const idx = (y * size + x) * 4;
      pixels[idx] = clampByte(base + warmDab + 2);
      pixels[idx + 1] = clampByte(base + warmDab * 0.45 + 3);
      pixels[idx + 2] = clampByte(base - warmDab * 0.65 - 2);
      pixels[idx + 3] = 255;
    }
  }

  return configureSeamlessTexture(new THREE.DataTexture(pixels, size, size), THREE.SRGBColorSpace);
}

/**
 * Synthesizes a seamless 256x256 terrain micro-relief bump map so grazing morning
 * and golden-hour light catches meadow tufts, wind-swept sand ripples, and bluff grit.
 */
export function createTerrainBumpMap(seed: number): THREE.DataTexture {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const warpU = (tileableNoise2D(u, v, 6, 6, seed + 127) - 0.5) * 0.06;
      const warpV = (tileableNoise2D(u, v, 6, 6, seed + 131) - 0.5) * 0.06;

      const mound = tileableNoise2D(u + warpU, v + warpV, 8, 8, seed + 137);
      // Crossed organic ripples & tufts (0.25 * 16 = 4 -> exact seamless tile wrap)
      const ripple = tileableNoise2D(u + v * 0.25 + warpU * 0.5, v, 16, 32, seed + 151);
      const clod = tileableNoise2D(u, v - u * 0.25, 32, 16, seed + 163);
      const grit = tileableNoise2D(u, v, 64, 64, seed + 173);

      const rawH = 0.32 * mound + 0.28 * ripple + 0.22 * clod + 0.18 * grit;
      // Slight S-curve contrast boost so grazing sunlight catches meadow tufts, sand ripples, and bluff grit
      const contrasted = 0.5 + (rawH - 0.5) * 1.45;
      const h = clampByte(contrasted * 255);
      const idx = (y * size + x) * 4;
      pixels[idx] = h;
      pixels[idx + 1] = h;
      pixels[idx + 2] = h;
      pixels[idx + 3] = 255;
    }
  }

  return configureSeamlessTexture(new THREE.DataTexture(pixels, size, size), THREE.NoColorSpace);
}

/**
 * Synthesizes a luminous, seamless painterly coastal water surface map with
 * softly dappled sun-caustics and gentle overlapping wave crests.
 */
export function createPainterlyWaterMap(seed: number): THREE.DataTexture {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const inv = 1 / size;
  const tau = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const warpA = tileableNoise2D(u, v, 4, 4, seed + 211) * 0.22;
      const warpB = tileableNoise2D(u, v, 8, 8, seed + 229) * 0.14;

      // Crossed painterly wave crests and subtle sunlit caustic ribs
      const swell1 = 0.5 + 0.5 * Math.sin((v * 5 + u * 1 + warpA) * tau);
      const swell2 = 0.5 + 0.5 * Math.cos((u * 4 - v * 2 + warpB) * tau);
      const crest = Math.pow(swell1 * 0.62 + swell2 * 0.38, 2.2);

      // Soft cellular caustic glint web
      const n1 = tileableNoise2D(u + warpB * 0.4, v - warpA * 0.3, 12, 12, seed + 251);
      const n2 = tileableNoise2D(u - warpA * 0.3, v + warpB * 0.4, 20, 20, seed + 271);
      const caustic = Math.max(0, 1 - Math.abs(n1 - n2) * 5.2);
      const glint = caustic * caustic;

      const idx = (y * size + x) * 4;
      pixels[idx] = clampByte(206 + crest * 34 + glint * 24);
      pixels[idx + 1] = clampByte(228 + crest * 22 + glint * 18);
      pixels[idx + 2] = clampByte(238 + crest * 15 + glint * 12);
      pixels[idx + 3] = 255;
    }
  }

  return configureSeamlessTexture(new THREE.DataTexture(pixels, size, size), THREE.SRGBColorSpace);
}

/**
 * Synthesizes a seamless water ripple height/bump map for crisp dancing sunlight
 * and moonlight glints across coastal bays and open sea.
 */
export function createWaterRippleBumpMap(seed: number): THREE.DataTexture {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const inv = 1 / size;
  const tau = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const nLow = tileableNoise2D(u, v, 6, 6, seed + 311);
      const nMid = tileableNoise2D(u, v, 14, 14, seed + 331);
      const w1 = 0.5 + 0.5 * Math.sin((v * 6 + u * 2 + nLow * 0.4) * tau);
      const w2 = 0.5 + 0.5 * Math.sin((u * 5 - v * 3 + nMid * 0.3) * tau);
      const w3 = tileableNoise2D(u, v, 28, 28, seed + 353);

      const h = clampByte((w1 * 0.36 + w2 * 0.34 + nMid * 0.18 + w3 * 0.12) * 255);
      const idx = (y * size + x) * 4;
      pixels[idx] = h;
      pixels[idx + 1] = h;
      pixels[idx + 2] = h;
      pixels[idx + 3] = 255;
    }
  }

  return configureSeamlessTexture(new THREE.DataTexture(pixels, size, size), THREE.NoColorSpace);
}

/**
 * Synthesizes a wide 512x64 organic lacy shoreline seafoam texture (seamless along U,
 * feathered strictly to 0 alpha at v=0 and v=1). Uses coprime multi-octave noise warps
 * so long coastlines show irregular frothy crests and wispy tendrils without periodic scallops.
 */
export function createLacyFoamTexture(seed: number): THREE.DataTexture {
  const width = 512;
  const height = 64;
  const pixels = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    // v = 0 is shore/land edge, v = 1 is seaward edge
    const v = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / width;

      // Irregular multi-octave wave-front profile using coprime periods (5, 13, 29)
      const wLow = (tileableNoise2D(u, 0.25, 5, 2, seed + 389) - 0.5) * 0.19;
      const wMid = (tileableNoise2D(u, 0.5, 13, 2, seed + 397) - 0.5) * 0.11;
      const wFine = (tileableNoise2D(u, 0.75, 29, 2, seed + 409) - 0.5) * 0.055;
      const frontOffset = wLow + wMid + wFine;

      const trailOffset =
        (tileableNoise2D(u, 0.35, 7, 2, seed + 421) - 0.5) * 0.16 +
        (tileableNoise2D(u, 0.65, 19, 2, seed + 433) - 0.5) * 0.09;

      // Organic crest thickness & intensity breaks along the shoreline
      const crestBody = 0.42 + 0.58 * tileableNoise2D(u, 0.4, 9, 2, seed + 439);
      const bandWidth = 0.0065 + crestBody * 0.0085;

      // Primary crisp breaking tide-line ridge near v ~ 0.24
      const dist1 = Math.abs(v - (0.24 + frontOffset));
      const band1 = Math.exp(-(dist1 * dist1) / bandWidth);

      // Secondary feathered backwash lace & wispy tendrils trailing seaward near v ~ 0.56
      const dist2 = Math.abs(v - (0.56 + trailOffset));
      const band2 = Math.exp(-(dist2 * dist2) / 0.022) * 0.58;

      // Delicate reticulated foam-web holes & frothy bubble flecks
      const cellA = tileableNoise2D(u, v, 37, 8, seed + 401);
      const cellB = tileableNoise2D(u, v, 79, 16, seed + 419);
      const web = Math.min(1, Math.pow(cellA * 0.56 + cellB * 0.64, 1.6));
      const lace = 0.3 + 0.7 * web;

      // Soft edge fade to strictly 0 alpha at v=0 and v=1
      const landFade = Math.min(1, v / 0.11);
      const seaFade = Math.min(1, (1 - v) / 0.2);
      const edgeMask = landFade * landFade * (3 - 2 * landFade) * seaFade * seaFade * (3 - 2 * seaFade);

      const rawAlpha = (band1 * (0.58 + 0.42 * lace) * (0.62 + 0.38 * crestBody) + band2 * lace * 0.9) * edgeMask;
      const alpha = Math.max(0, Math.min(1, rawAlpha));
      const crestBright = Math.min(1, band1 * 0.6 + web * 0.2 + 0.35);

      const idx = (y * width + x) * 4;
      pixels[idx] = clampByte(232 + crestBright * 23);
      pixels[idx + 1] = clampByte(245 + crestBright * 10);
      pixels[idx + 2] = 255;
      pixels[idx + 3] = clampByte(alpha * 255);
    }
  }

  return configureSeamlessTexture(
    new THREE.DataTexture(pixels, width, height),
    THREE.SRGBColorSpace,
    THREE.ClampToEdgeWrapping,
  );
}

/**
 * Synthesizes a wide 512x64 translucent outer coastal swell-ripple ribbon texture
 * with broken organic wave arcs and delicate receding shimmer wisps.
 */
export function createCoastalRippleTexture(seed: number): THREE.DataTexture {
  const width = 512;
  const height = 64;
  const pixels = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const sway =
        (tileableNoise2D(u, 0.3, 4, 2, seed + 449) - 0.5) * 0.19 +
        (tileableNoise2D(u, 0.7, 11, 2, seed + 457) - 0.5) * 0.09;

      const dCore = Math.abs(v - (0.42 + sway));
      const crest = Math.exp(-(dCore * dCore) / 0.01);
      const dTrail = Math.abs(v - (0.68 + sway * 0.72));
      const trail = Math.exp(-(dTrail * dTrail) / 0.017) * 0.36;

      // Natural broken swell segments along the coast (coprime 7 & 17)
      const segA = tileableNoise2D(u, v, 7, 3, seed + 461);
      const segB = tileableNoise2D(u, v, 17, 5, seed + 467);
      const breakMask = Math.max(0.18, Math.min(1, (segA * 0.62 + segB * 0.38 - 0.12) * 1.35));
      const shimmer = tileableNoise2D(u, v, 43, 10, seed + 479);

      const fade = Math.sin(v * Math.PI);
      const alpha = Math.max(
        0,
        Math.min(1, (crest * 0.72 + trail) * breakMask * (0.68 + 0.32 * shimmer) * fade),
      );

      const idx = (y * width + x) * 4;
      pixels[idx] = 216;
      pixels[idx + 1] = 244;
      pixels[idx + 2] = 252;
      pixels[idx + 3] = clampByte(alpha * 212);
    }
  }

  return configureSeamlessTexture(
    new THREE.DataTexture(pixels, width, height),
    THREE.SRGBColorSpace,
    THREE.ClampToEdgeWrapping,
  );
}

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
 * for island meadows, sand dunes, and rocky bluffs. Kept bright and low-contrast
 * so vertex-colored sand and meadow hues stay luminous at close and middle zoom.
 */
export function createPainterlyTerrainMap(seed: number): THREE.DataTexture {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      // Soft painterly gouache wash
      const wash = tileableNoise2D(u, v, 6, 6, seed + 11);
      // Directional grass/sand brush strokes (two crossed gentle sweeps)
      const strokeA = tileableNoise2D(u + v * 0.25, v, 16, 32, seed + 29);
      const strokeB = tileableNoise2D(u, v - u * 0.25, 28, 14, seed + 47);
      // Fine clover/pebble botanical fleck
      const fine = tileableNoise2D(u, v, 56, 56, seed + 83);

      const tone = 0.34 * wash + 0.3 * strokeA + 0.2 * strokeB + 0.16 * fine;
      const warmDab = (strokeA - strokeB) * 11;
      const base = 216 + tone * 39;

      const idx = (y * size + x) * 4;
      pixels[idx] = clampByte(base + warmDab + 2);
      pixels[idx + 1] = clampByte(base + warmDab * 0.45 + 3);
      pixels[idx + 2] = clampByte(base - warmDab * 0.55 - 2);
      pixels[idx + 3] = 255;
    }
  }

  return configureSeamlessTexture(new THREE.DataTexture(pixels, size, size), THREE.SRGBColorSpace);
}

/**
 * Synthesizes a subtle seamless terrain micro-relief bump map so grazing morning
 * and golden-hour light catches delicate meadow tufts, sand ripples, and bluff grit.
 */
export function createTerrainBumpMap(seed: number): THREE.DataTexture {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const mound = tileableNoise2D(u, v, 8, 8, seed + 137);
      const ripple = tileableNoise2D(u + v * 0.2, v, 14, 28, seed + 151);
      const grit = tileableNoise2D(u, v, 36, 36, seed + 173);
      const h = clampByte((0.42 * mound + 0.36 * ripple + 0.22 * grit) * 255);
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
 * Synthesizes a delicate, feathery lacy shoreline seafoam texture (seamless along U,
 * cleanly feathered to transparent along both land and sea edges in V).
 */
export function createLacyFoamTexture(seed: number): THREE.DataTexture {
  const width = 256;
  const height = 64;
  const pixels = new Uint8Array(width * height * 4);
  const tau = Math.PI * 2;

  for (let y = 0; y < height; y++) {
    // v = 0 is shore/land edge, v = 1 is seaward edge
    const v = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / width;

      // Scalloped wave-front profile undulating smoothly along the shoreline
      const scallop1 = Math.sin(u * tau * 3 + 0.4) * 0.085 + Math.cos(u * tau * 7 + 1.1) * 0.04;
      const scallop2 = Math.sin(u * tau * 5 + 2.2) * 0.07 + Math.cos(u * tau * 11) * 0.03;

      // Primary bright breaking tide-line ridge near v ~ 0.24
      const dist1 = Math.abs(v - (0.24 + scallop1));
      const band1 = Math.exp(-(dist1 * dist1) / 0.014);

      // Secondary feathered backwash lace trailing seaward near v ~ 0.56
      const dist2 = Math.abs(v - (0.56 + scallop2));
      const band2 = Math.exp(-(dist2 * dist2) / 0.022) * 0.58;

      // Cellular seafoam lace holes so foam reads as airy webbed froth instead of a solid stripe
      const foamCellA = tileableNoise2D(u, v, 24, 6, seed + 401);
      const foamCellB = tileableNoise2D(u, v, 44, 12, seed + 419);
      const lace = 0.52 + 0.48 * Math.min(1, Math.pow(foamCellA * 0.65 + foamCellB * 0.55, 1.35));

      // Soft edge fade to strictly 0 alpha at v=0 and v=1
      const landFade = Math.min(1, v / 0.12);
      const seaFade = Math.min(1, (1 - v) / 0.18);
      const edgeMask = landFade * landFade * (3 - 2 * landFade) * seaFade * seaFade * (3 - 2 * seaFade);

      const alpha = Math.max(0, Math.min(1, (band1 * (0.72 + 0.28 * lace) + band2 * lace) * edgeMask));
      const crestBright = Math.min(1, band1 * 0.45 + 0.55);

      const idx = (y * width + x) * 4;
      pixels[idx] = clampByte(234 + crestBright * 21);
      pixels[idx + 1] = clampByte(246 + crestBright * 9);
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
 * Synthesizes a translucent outer coastal swell-ripple ribbon texture for the
 * secondary receding tide line in shallow bays and coves.
 */
export function createCoastalRippleTexture(seed: number): THREE.DataTexture {
  const width = 256;
  const height = 64;
  const pixels = new Uint8Array(width * height * 4);
  const tau = Math.PI * 2;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const sway = Math.sin(u * tau * 2 + 1.3) * 0.08 + Math.cos(u * tau * 6 + 0.5) * 0.035;
      const dCore = Math.abs(v - (0.44 + sway));
      const crest = Math.exp(-(dCore * dCore) / 0.011);
      const dTrail = Math.abs(v - (0.68 + sway * 0.7));
      const trail = Math.exp(-(dTrail * dTrail) / 0.016) * 0.35;

      const breakMask = 0.45 + 0.55 * tileableNoise2D(u, v, 14, 4, seed + 461);
      const shimmer = tileableNoise2D(u, v, 32, 8, seed + 479);

      const fade = Math.sin(v * Math.PI);
      const alpha = Math.max(
        0,
        Math.min(1, (crest * 0.72 + trail) * breakMask * (0.72 + 0.28 * shimmer) * fade),
      );

      const idx = (y * width + x) * 4;
      pixels[idx] = 216;
      pixels[idx + 1] = 244;
      pixels[idx + 2] = 252;
      pixels[idx + 3] = clampByte(alpha * 210);
    }
  }

  return configureSeamlessTexture(
    new THREE.DataTexture(pixels, width, height),
    THREE.SRGBColorSpace,
    THREE.ClampToEdgeWrapping,
  );
}

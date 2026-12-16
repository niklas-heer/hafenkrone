import * as THREE from "#island-scene";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Builds a chiseled, layered coastal boulder / rocky outcrop with a broad anchored base,
 * weathered stratified ledges, and painterly vertex-colored ambient occlusion (56 tris).
 */
export function createCoastalRockGeometry(): THREE.BufferGeometry {
  const segs = 7;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const pushVert = (x: number, y: number, z: number, shade: number, mossHint = 0): number => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    const r = clamp(shade * (1 - mossHint * 0.14), 0.35, 1.18);
    const g = clamp(shade * (1 + mossHint * 0.05), 0.38, 1.18);
    const b = clamp(shade * (0.97 - mossHint * 0.16), 0.34, 1.15);
    colors.push(r, g, b);
    return idx;
  };

  // Anchored buried bottom center so rocks seat solidly on sloping coastal bluffs
  const botIdx = pushVert(0, -0.52, 0, 0.48, 0.25);

  const ringSpecs = [
    { y: -0.32, rad: 1.08, tiltX: 0.0, tiltZ: 0.0, shade: 0.62, moss: 0.32, phase: 0.15 },
    { y: 0.14, rad: 0.96, tiltX: 0.06, tiltZ: -0.04, shade: 0.88, moss: 0.14, phase: 0.55 },
    { y: 0.58, rad: 0.62, tiltX: 0.14, tiltZ: -0.08, shade: 1.06, moss: 0.05, phase: 1.05 },
  ];

  const ringStarts: number[] = [];
  for (let r = 0; r < ringSpecs.length; r++) {
    const spec = ringSpecs[r]!;
    ringStarts.push(positions.length / 3);
    for (let k = 0; k < segs; k++) {
      const theta = (k / segs) * Math.PI * 2 + spec.phase * 0.3;
      const ux = Math.cos(theta);
      const uz = -Math.sin(theta);
      // Angular weathered rock strata perturbation
      const facet =
        1 +
        0.16 * Math.cos(theta * 3 + r * 1.3 + 0.4) +
        0.09 * Math.sin(theta * 2 - r * 0.9);
      const ledge = 0.08 * Math.sin(theta * 2 + 0.8) + ux * spec.tiltX + uz * spec.tiltZ;
      const vx = ux * spec.rad * facet;
      const vy = spec.y + ledge;
      const vz = uz * spec.rad * facet * 0.92;
      const sunLift = Math.max(0, -ux * 0.08 + 0.08);
      pushVert(vx, vy, vz, spec.shade + sunLift, spec.moss);
    }
  }

  // Sloping weathered sunlit crest
  const topIdx = pushVert(0.12, 0.74, -0.08, 1.14, 0.02);

  // Bottom fan (downward outward winding)
  const firstRing = ringStarts[0]!;
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    indices.push(botIdx, firstRing + kn, firstRing + k);
  }
  // Side strata bands
  for (let r = 0; r < ringStarts.length - 1; r++) {
    const r0 = ringStarts[r]!;
    const r1 = ringStarts[r + 1]!;
    for (let k = 0; k < segs; k++) {
      const kn = (k + 1) % segs;
      indices.push(r0 + k, r0 + kn, r1 + kn, r0 + k, r1 + kn, r1 + k);
    }
  }
  // Top weathered cap
  const lastRing = ringStarts[ringStarts.length - 1]!;
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    indices.push(lastRing + k, lastRing + kn, topIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sculpted 3-lobe painterly botanical dune shrub / woodland bush with tucked
 * shaded undersides, sunlit upper foliage crowns, and soft blended normals (72 tris,
 * over 4x leaner than a subdivided icosahedron).
 */
export function createBotanicalShrubGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const lobes = [
    { cx: 0.0, cy: 0.08, cz: 0.0, rx: 0.78, ry: 0.68, rz: 0.72, seed: 0.6, sunBias: 0.08 },
    { cx: 0.56, cy: -0.1, cz: 0.24, rx: 0.54, ry: 0.48, rz: 0.52, seed: 2.3, sunBias: 0.02 },
    { cx: -0.5, cy: -0.06, cz: -0.26, rx: 0.58, ry: 0.52, rz: 0.54, seed: 4.1, sunBias: 0.06 },
  ];

  const segs = 6;
  const ringSpecs = [
    { yFrac: -0.24, radMult: 1.0, scallop: 0.17, phase: 0.2 },
    { yFrac: 0.54, radMult: 0.68, scallop: 0.12, phase: 0.85 },
  ];

  for (const lobe of lobes) {
    const pushShaded = (vx: number, vy: number, vz: number, gnx: number, gny: number, gnz: number): number => {
      const idx = positions.length / 3;
      const gLen = Math.hypot(gnx, gny, gnz) || 1;
      const envLen = Math.hypot(vx, vy + 0.32, vz) || 1;
      const nx = (gnx / gLen) * 0.54 + (vx / envLen) * 0.46;
      const ny = (gny / gLen) * 0.54 + ((vy + 0.32) / envLen) * 0.46;
      const nz = (gnz / gLen) * 0.54 + (vz / envLen) * 0.46;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const unx = nx / nLen;
      const uny = ny / nLen;
      const unz = nz / nLen;

      const up = clamp((vy + 0.58) / 1.32, 0, 1);
      const sun = clamp(-unx * 0.24 + uny * 0.82 - unz * 0.16, 0, 1);
      const tone = clamp(0.46 + up * 0.44 + sun * 0.22 + lobe.sunBias, 0.42, 1.18);

      positions.push(vx, vy, vz);
      normals.push(unx, uny, unz);
      colors.push(tone * 0.98, tone * 1.02, tone * 0.9);
      return idx;
    };

    const botIdx = pushShaded(lobe.cx, lobe.cy - lobe.ry * 0.62, lobe.cz, 0, -1, 0);
    const ringStarts: number[] = [];

    for (let r = 0; r < ringSpecs.length; r++) {
      const spec = ringSpecs[r]!;
      ringStarts.push(positions.length / 3);
      for (let k = 0; k < segs; k++) {
        const theta = (k / segs) * Math.PI * 2 + spec.phase * 0.4;
        const ux = Math.cos(theta);
        const uz = -Math.sin(theta);
        const wave =
          1 +
          spec.scallop * Math.sin(theta * 3 + lobe.seed + r) +
          spec.scallop * 0.5 * Math.cos(theta * 2 - lobe.seed * 1.4);
        const yRip = 0.08 * Math.cos(theta * 3 - lobe.seed + r);
        const vx = lobe.cx + ux * lobe.rx * spec.radMult * wave;
        const vy = lobe.cy + lobe.ry * (spec.yFrac + yRip);
        const vz = lobe.cz + uz * lobe.rz * spec.radMult * wave;
        pushShaded(vx, vy, vz, ux / lobe.rx, spec.yFrac / lobe.ry, uz / lobe.rz);
      }
    }

    const topIdx = pushShaded(
      lobe.cx + lobe.rx * 0.06 * Math.cos(lobe.seed),
      lobe.cy + lobe.ry * 0.95,
      lobe.cz + lobe.rz * 0.06 * Math.sin(lobe.seed),
      0.08 * Math.cos(lobe.seed),
      1,
      0.08 * Math.sin(lobe.seed),
    );

    const r0 = ringStarts[0]!;
    const r1 = ringStarts[1]!;
    for (let k = 0; k < segs; k++) {
      const kn = (k + 1) % segs;
      indices.push(botIdx, r0 + kn, r0 + k);
      indices.push(r0 + k, r0 + kn, r1 + kn, r0 + k, r1 + kn, r1 + k);
      indices.push(r1 + k, r1 + kn, topIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a single merged 4-blade asymmetrical arching meadow/dune grass tuft with
 * unified upward-biased painterly normals and root-to-tip sunlit tonal gradient (24 tris).
 */
export function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const blades = [
    { angle: 0.15, lean: 0.085, h: 0.27, w: 0.044, ox: 0.0, oz: 0.0 },
    { angle: 1.72, lean: 0.095, h: 0.22, w: 0.039, ox: 0.034, oz: 0.018 },
    { angle: 3.35, lean: 0.09, h: 0.24, w: 0.041, ox: -0.028, oz: 0.026 },
    { angle: 4.92, lean: 0.08, h: 0.19, w: 0.036, ox: -0.018, oz: -0.032 },
  ];

  for (const { angle, lean, h, w, ox, oz } of blades) {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const base = positions.length / 3;
    for (const t of [0, 0.58, 1]) {
      const bend = lean * t * t * 1.56;
      for (const side of t === 1 ? [0] : [-1, 1]) {
        const offset = w * (0.82 - 0.46 * t) * side;
        positions.push(ox + ca * bend - sa * offset, h * t, oz + sa * bend + ca * offset);
        normals.push(ca * 0.2, 0.98, sa * 0.2);
        colors.push(0.48 + 0.72 * t, 0.52 + 0.72 * t, 0.38 + 0.54 * t);
      }
    }
    const a = base;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const tip = a + 4;
    indices.push(a, b, c, b, d, c, c, d, tip, c, b, a, c, d, b, tip, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

const FLOWER_SPRIGS: readonly {
  ox: number;
  oz: number;
  tx: number;
  tz: number;
  h: number;
  radius: number;
  tilt: number;
}[] = [
  { ox: 0.0, oz: 0.0, tx: 0.014, tz: -0.01, h: 0.185, radius: 0.072, tilt: 0.0 },
  { ox: 0.048, oz: 0.034, tx: 0.074, tz: 0.052, h: 0.148, radius: 0.058, tilt: 0.9 },
  { ox: -0.046, oz: 0.028, tx: -0.072, tz: 0.048, h: 0.158, radius: 0.062, tilt: 2.2 },
];

/**
 * Builds a 3-sprig wildflower stem & basal-leaf rosette cluster so every flower
 * instance reads as a tiny botanical bouquet at both street and middle zoom.
 */
export function createFlowerStemGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // 3 slender triangular-prism stems (9 tris)
  for (const s of FLOWER_SPRIGS) {
    const base = positions.length / 3;
    const rBot = 0.014;
    const rTop = 0.009;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(s.ox + ca * rBot, 0, s.oz + sa * rBot);
      normals.push(ca * 0.4, 0.9, sa * 0.4);
      colors.push(0.24, 0.42, 0.17);

      positions.push(s.tx + ca * rTop, s.h, s.tz + sa * rTop);
      normals.push(ca * 0.3, 0.95, sa * 0.3);
      colors.push(0.42, 0.66, 0.25);
    }
    for (let k = 0; k < 3; k++) {
      const kn = (k + 1) % 3;
      const b0 = base + k * 2;
      const t0 = b0 + 1;
      const b1 = base + kn * 2;
      const t1 = b1 + 1;
      indices.push(b0, b1, t1, b0, t1, t0);
    }
  }

  // 3 low-hugging basal meadow leaves radiating from the root (6 tris, double-sided via upward normals)
  for (let i = 0; i < 3; i++) {
    const a = i * ((Math.PI * 2) / 3) + 0.45;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rx = -sa;
    const rz = ca;
    const base = positions.length / 3;
    positions.push(
      0, 0.012, 0,
      ca * 0.065 + rx * 0.032, 0.048, sa * 0.065 + rz * 0.032,
      ca * 0.065 - rx * 0.032, 0.048, sa * 0.065 - rz * 0.032,
      ca * 0.13, 0.03, sa * 0.13,
    );
    for (let v = 0; v < 4; v++) {
      normals.push(ca * 0.15, 0.98, sa * 0.15);
      const bright = v === 0 ? 0.28 : v === 3 ? 0.56 : 0.44;
      colors.push(bright * 0.72, bright * 1.12, bright * 0.45);
    }
    indices.push(base, base + 1, base + 3, base, base + 3, base + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a 3-blossom cupped painterly wildflower cluster sitting atop `createFlowerStemGeometry`,
 * with warm sunlit centers and bright petal tips that multiply cleanly with `instanceColor` (30 tris).
 */
export function createFlowerBlossomGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];

  for (const s of FLOWER_SPRIGS) {
    const petalCount = 5;
    const cx = s.tx;
    const cy = s.h - 0.004;
    const cz = s.tz;
    const r = s.radius;

    for (let i = 0; i < petalCount; i++) {
      const angle = s.tilt + (i / petalCount) * Math.PI * 2;
      const tipX = cx + Math.cos(angle) * r;
      const tipY = cy + 0.036 + 0.006 * (i % 2);
      const tipZ = cz + Math.sin(angle) * r;

      const leftX = cx + Math.cos(angle - 0.52) * (r * 0.66);
      const leftY = cy + 0.022;
      const leftZ = cz + Math.sin(angle - 0.52) * (r * 0.66);

      const rightX = cx + Math.cos(angle + 0.52) * (r * 0.66);
      const rightY = cy + 0.022;
      const rightZ = cz + Math.sin(angle + 0.52) * (r * 0.66);

      // Inner cup triangle (warm golden-tinted heart fading into bright petal)
      positions.push(cx, cy, cz, rightX, rightY, rightZ, leftX, leftY, leftZ);
      colors.push(
        0.96, 0.88, 0.56,
        1.0, 0.99, 0.96,
        1.0, 0.99, 0.96,
      );

      // Outer petal tip triangle
      positions.push(leftX, leftY, leftZ, rightX, rightY, rightZ, tipX, tipY, tipZ);
      colors.push(
        1.0, 0.99, 0.96,
        1.0, 0.99, 0.96,
        1.05, 1.04, 1.02,
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

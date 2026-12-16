import * as THREE from "three";

// Everything here is generated. The lab ships no image files.
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function texture(size, fill) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = fill(x / size, y / size, x, y);
    for (let i = 0; i < 4; i++) data[(y * size + x) * 4 + i] = Math.max(0, Math.min(255, c[i] * 255));
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Tileable wind waves. RG stores the slope, B the height. Whole wave numbers
 * make the tile seamless, the spread of directions hides its repeats. */
export function waveTexture(size = 256) {
  const rand = random(8117), waves = [];
  for (let i = 0; i < 44; i++) {
    const k = 2 + Math.floor(Math.pow(rand(), 1.7) * 17), angle = .65 + (rand() + rand() - 1) * 1.75;
    const x = Math.round(Math.cos(angle) * k), y = Math.round(Math.sin(angle) * k);
    const length = Math.hypot(x, y);
    if (length) waves.push([x, y, rand() * Math.PI * 2, Math.pow(length, -1.12)]);
  }
  const fields = new Float32Array(size * size * 3), peak = [0, 0, 0];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 3;
    for (const [kx, ky, phase, amp] of waves) {
      const a = (kx * x + ky * y) / size * Math.PI * 2 + phase, s = Math.sin(a) * amp;
      fields[i] += kx * s;
      fields[i + 1] += ky * s;
      fields[i + 2] += Math.cos(a) * amp;
    }
    for (let c = 0; c < 3; c++) peak[c] = Math.max(peak[c], Math.abs(fields[i + c]));
  }
  const slope = Math.max(peak[0], peak[1]);
  return texture(size, (_u, _v, x, y) => {
    const i = (y * size + x) * 3;
    return [.5 + fields[i] / slope / 2, .5 + fields[i + 1] / slope / 2, .5 + fields[i + 2] / peak[2] / 2, 1];
  });
}

/** R: cloud noise. G: thin cell walls for foam lace and caustics. */
export function patternTexture(size = 256) {
  const rand = random(40961), table = Float32Array.from({length: 4096}, rand);
  const at = (x, y, n, salt) => table[(((x % n + n) % n) * 157 + ((y % n + n) % n) * 311 + salt * 733) & 4095];
  const smooth = t => t * t * (3 - 2 * t);
  const noise = (u, v, n, salt) => {
    const x = Math.floor(u * n), y = Math.floor(v * n), fx = smooth(u * n - x), fy = smooth(v * n - y);
    const a = at(x, y, n, salt), b = at(x + 1, y, n, salt), c = at(x, y + 1, n, salt), d = at(x + 1, y + 1, n, salt);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  const walls = (u, v, n, salt) => {
    let near = 9, second = 9;
    const x = Math.floor(u * n), y = Math.floor(v * n);
    for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) {
      const d = Math.hypot(i + at(i, j, n, salt) - u * n, j + at(i, j, n, salt + 1) - v * n);
      if (d < near) { second = near; near = d; } else if (d < second) second = d;
    }
    return 1 - Math.min(1, (second - near) * 1.9);
  };
  return texture(size, (u, v) => {
    let fbm = 0;
    for (let i = 0, n = 4, a = .5; i < 5; i++, n *= 2, a /= 2) fbm += noise(u, v, n, i + 1) * a;
    const wu = u + (noise(u, v, 8, 7) - .5) * .05, wv = v + (noise(u, v, 8, 8) - .5) * .05;
    const lace = Math.pow(Math.max(walls(wu, wv, 9, 11), walls(wu, wv, 19, 13) * .8), 2);
    return [(fbm - .12) / .75, lace, noise(u, v, 16, 9), 1];
  });
}

// Squared distance transform of one row (Felzenszwalb and Huttenlocher).
function distances(f, n, out, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    while ((s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])) <= z[k]) k--;
    v[++k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  for (let q = 0, j = 0; q < n; q++) {
    while (z[j + 1] < q) j++;
    out[q] = (q - v[j]) ** 2 + f[v[j]];
  }
}

const MARGIN = 8;
/** Bakes the coast once per island: R is the ground height, G the distance to
 * the nearest beach or quay wall in tiles. Quays only redo the distances. */
export function shoreField(state, sampleHeight) {
  const w = state.mapWidth, h = state.mapHeight;
  const scale = Math.max(2, Math.min(5, Math.floor(720 / (Math.max(w, h) + 2 * MARGIN))));
  const cols = (w + 2 * MARGIN) * scale, rows = (h + 2 * MARGIN) * scale;
  const heights = new Float32Array(cols * rows), dist = new Float32Array(cols * rows);
  const toWorld = i => (i + .5) / scale - MARGIN - .5;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = toWorld(i), z = toWorld(j);
    heights[j * cols + i] = x < 0 || z < 0 || x > w - 1 || z > h - 1 ? -.9 : sampleHeight(x, z);
  }
  const data = new Uint16Array(cols * rows * 2);
  const map = new THREE.DataTexture(data, cols, rows, THREE.RGFormat, THREE.HalfFloatType);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  const half = THREE.DataUtils.toHalfFloat;

  function update(walls) {
    const span = Math.max(cols, rows), f = new Float64Array(span), out = new Float64Array(span);
    const v = new Int32Array(span), z = new Float64Array(span + 1);
    for (let i = 0; i < dist.length; i++) dist[i] = heights[i] > 0 ? 0 : 1e9;
    for (const {x, z: y, r, round} of walls) {
      const ci = (x + MARGIN + .5) * scale - .5, cj = (y + MARGIN + .5) * scale - .5, cr = r * scale;
      for (let j = Math.max(0, Math.ceil(cj - cr)); j <= Math.min(rows - 1, cj + cr); j++)
        for (let i = Math.max(0, Math.ceil(ci - cr)); i <= Math.min(cols - 1, ci + cr); i++)
          if (!round || Math.hypot(i - ci, j - cj) < cr) dist[j * cols + i] = 0;
    }
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) f[j] = dist[j * cols + i];
      distances(f, rows, out, v, z);
      for (let j = 0; j < rows; j++) dist[j * cols + i] = out[j];
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) f[i] = dist[j * cols + i];
      distances(f, cols, out, v, z);
      for (let i = 0; i < cols; i++) dist[j * cols + i] = Math.min(40, Math.sqrt(out[i]) / scale);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      // A small blur rounds the staircase the grid leaves in the foam.
      let sum = 0, n = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(rows - 1, j + 1); b++)
        for (let a = Math.max(0, i - 1); a <= Math.min(cols - 1, i + 1); a++) { sum += dist[b * cols + a]; n++; }
      data[(j * cols + i) * 2] = half(heights[j * cols + i]);
      data[(j * cols + i) * 2 + 1] = half(sum / n);
    }
    map.needsUpdate = true;
  }
  return {
    map, update,
    frame: new THREE.Vector4(-MARGIN - .5, -MARGIN - .5, w + 2 * MARGIN, h + 2 * MARGIN),
    distance(x, z) {
      const i = Math.floor((x + MARGIN + .5) * scale), j = Math.floor((z + MARGIN + .5) * scale);
      return i < 0 || j < 0 || i >= cols || j >= rows ? 40 : dist[j * cols + i];
    },
  };
}

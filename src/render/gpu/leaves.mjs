// Dresses sculpted canopies in leaves. The sculpted mesh stays as the dark
// inside of the crown and casts the shadow. Small cards on its surface carry
// painted leaf clusters or needle sprays from the renderer's material array.

const STRIDE = 12;
const LEAVES = 7, NEEDLES = 8;
const TURN = Math.PI * 2;

function generator(seed) {
  return () => {
    seed = (seed + 0x9e3779b9) | 0;
    let n = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
    n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
  };
}

/**
 * Scatters cards over a packed mesh.
 * needle: lay sprays along the boughs. Broad leaves turn to the camera instead.
 * droop: how steeply the sprays hang.
 * tuft: sprays stand out from the surface like a brush, as on a pine.
 * size: card width in tiles. fill: how much card area covers the surface.
 */
export function leafCards({ verts, indices }, { needle = false, size = .36, fill = 1.5, seed = 7, droop: hang = 0, tuft = false } = {}) {
  const random = generator(seed + indices.length);
  const cards = [];
  let owed = .5;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * STRIDE, b = indices[i + 1] * STRIDE, c = indices[i + 2] * STRIDE;
    const ux = verts[b] - verts[a], uy = verts[b + 1] - verts[a + 1], uz = verts[b + 2] - verts[a + 2];
    const vx = verts[c] - verts[a], vy = verts[c + 1] - verts[a + 1], vz = verts[c + 2] - verts[a + 2];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    if (!(area > 1e-7)) continue;
    // Flower boxes get small leaves, crowns get full clusters.
    const width = Math.max(.09, Math.min(size, Math.sqrt(area) * 2.4));
    const down = (verts[a + 4] + verts[b + 4] + verts[c + 4]) / 3;
    owed += area * fill / (width * width) * (down < -.35 ? .35 : 1);
    while (owed >= 1) {
      owed--;
      let r = random(), s = random();
      if (r + s > 1) { r = 1 - r; s = 1 - s; }
      const t = 1 - r - s;
      const at = k => verts[a + k] * t + verts[b + k] * r + verts[c + k] * s;
      cards.push([at(0), at(1), at(2), at(3), at(4), at(5), at(8), at(9), at(10), width * (.82 + .4 * random())]);
    }
  }

  const buffer = new ArrayBuffer(cards.length * 4 * STRIDE * 4);
  const out = new Float32Array(buffer), bits = new Uint32Array(buffer);
  const index = new Uint32Array(cards.length * 6);
  cards.forEach(([x, y, z, nx, ny, nz, red, green, blue, width], n) => {
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length; ny /= length; nz /= length;
    const spin = random();
    const shade = .86 + .28 * random();
    let corner;
    if (needle) {
      // Point away from the trunk and let the tip hang a little.
      const flat = Math.hypot(nx, nz);
      const angle = flat > .12 ? Math.atan2(nz, nx) + (random() - .5) * 1.1 : spin * TURN;
      const droop = tuft ? Math.max(-.5, Math.min(1.3, ny * 1.5 / Math.max(flat, .3))) + (random() - .5) * .8
        : -hang - .16 - .34 * random() + Math.max(0, ny) * .22;
      const dl = Math.hypot(1, droop);
      const dx = Math.cos(angle) / dl, dy = droop / dl, dz = Math.sin(angle) / dl;
      const roll = (random() - .5) * (tuft ? 2.8 : .9);
      // Side axis: level, then rolled around the twig.
      const lx = -Math.sin(angle), lz = Math.cos(angle);
      const wx = dy * lz, wy = dz * lx - dx * lz, wz = -dy * lx;
      const cr = Math.cos(roll), sr = Math.sin(roll);
      const sx = lx * cr + wx * sr, sy = wy * sr, sz = lz * cr + wz * sr;
      const half = width * .56, reach = width * 1.45;
      corner = (u, v) => {
        const across = (u - .5) * 2 * half, along = (.62 - v) * reach;
        return [x + dx * along + sx * across, y + dy * along + sy * across, z + dz * along + sz * across];
      };
      ny += .75;
    } else {
      corner = () => [x + nx * width * .10, y + ny * width * .10, z + nz * width * .10];
      ny += .22;
    }
    const again = Math.hypot(nx, ny, nz) || 1;
    const packed = ((needle ? NEEDLES : LEAVES) | (Math.min(255, Math.round(width * 255)) << 8) |
      (Math.floor(spin * 255.99) << 16) | (3 << 24)) >>> 0;
    for (let k = 0; k < 4; k++) {
      const u = k & 1, v = k >> 1, o = (n * 4 + k) * STRIDE;
      out.set(corner(u, v), o);
      out[o + 3] = nx / again; out[o + 4] = ny / again; out[o + 5] = nz / again;
      out[o + 6] = u; out[o + 7] = v;
      out[o + 8] = red * shade; out[o + 9] = green * shade; out[o + 10] = blue * shade;
      bits[o + 11] = packed;
    }
    index.set([0, 1, 2, 2, 1, 3].map(k => n * 4 + k), n * 6);
  });
  return { verts: out, indices: index };
}

/** Pulls a crown in below its leaves. */
export function shrinkCore({ verts, indices }, by = .05) {
  for (let o = 0; o < verts.length; o += STRIDE) {
    verts[o] -= verts[o + 3] * by;
    verts[o + 1] -= verts[o + 4] * by;
    verts[o + 2] -= verts[o + 5] * by;
  }
  return { verts, indices };
}

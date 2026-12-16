import * as THREE from "three";

import type { GameState } from "../engine/types.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function texture(size: number, fill: (u: number, v: number, x: number, y: number) => number[]) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = fill(x / size, y / size, x, y);
    for (let i = 0; i < 4; i++) data[(y * size + x) * 4 + i] = Math.max(0, Math.min(255, c[i]! * 255));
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
export function waveTexture() {
  const rand = random(8117), waves: [number, number, number, number][] = [];
  for (let i = 0; i < 44; i++) {
    const k = 2 + Math.floor(Math.pow(rand(), 1.7) * 17), angle = .65 + (rand() + rand() - 1) * 1.75;
    const x = Math.round(Math.cos(angle) * k), y = Math.round(Math.sin(angle) * k);
    const length = Math.hypot(x, y);
    if (length) waves.push([x, y, rand() * Math.PI * 2, Math.pow(length, -1.12)]);
  }
  const size = 128, fields = new Float32Array(size * size * 3), peak: [number, number, number] = [0, 0, 0];
  // Every wave has an integer period. Reuse 128 samples across all rows.
  const sin = new Float32Array(size), cos = new Float32Array(size);
  for (const [kx, ky, phase, amp] of waves) {
    for (let j = 0; j < size; j++) {
      const angle = j / size * Math.PI * 2 + phase;
      sin[j] = Math.sin(angle) * amp;
      cos[j] = Math.cos(angle) * amp;
    }
    for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 3) {
      const j = (kx * x + ky * y) & (size - 1);
      fields[i] = fields[i]! + kx * sin[j]!;
      fields[i + 1] = fields[i + 1]! + ky * sin[j]!;
      fields[i + 2] = fields[i + 2]! + cos[j]!;
    }
  }
  for (let i = 0; i < fields.length; i++) {
    const c = i % 3;
    peak[c] = Math.max(peak[c]!, Math.abs(fields[i]!));
  }
  const slope = Math.max(peak[0], peak[1]);
  return texture(size, (_u, _v, x, y) => {
    const i = (y * size + x) * 3;
    return [.5 + fields[i]! / slope / 2, .5 + fields[i + 1]! / slope / 2, .5 + fields[i + 2]! / peak[2] / 2, 1];
  });
}

/** R: cloud noise. G: thin cell walls for foam lace and caustics. */
export function patternTexture() {
  const rand = random(40961), table = Float32Array.from({length: 4096}, rand);
  const at = (x: number, y: number, n: number, salt: number) => table[(((x % n + n) % n) * 157 + ((y % n + n) % n) * 311 + salt * 733) & 4095]!;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const noise = (u: number, v: number, n: number, salt: number) => {
    const x = Math.floor(u * n), y = Math.floor(v * n), fx = smooth(u * n - x), fy = smooth(v * n - y);
    const a = at(x, y, n, salt), b = at(x + 1, y, n, salt), c = at(x, y + 1, n, salt), d = at(x + 1, y + 1, n, salt);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  const walls = (u: number, v: number, n: number, salt: number) => {
    let near = 9, second = 9;
    const x = Math.floor(u * n), y = Math.floor(v * n);
    for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) {
      const dx = i + at(i, j, n, salt) - u * n, dy = j + at(i, j, n, salt + 1) - v * n;
      const d = dx * dx + dy * dy;
      if (d < near) { second = near; near = d; } else if (d < second) second = d;
    }
    return 1 - Math.min(1, (Math.sqrt(second) - Math.sqrt(near)) * 1.9);
  };
  return texture(128, (u, v) => {
    let fbm = 0;
    for (let i = 0, n = 4, a = .5; i < 5; i++, n *= 2, a /= 2) fbm += noise(u, v, n, i + 1) * a;
    const wu = u + (noise(u, v, 8, 7) - .5) * .05, wv = v + (noise(u, v, 8, 8) - .5) * .05;
    const lace = Math.pow(Math.max(walls(wu, wv, 9, 11), walls(wu, wv, 19, 13) * .8), 2);
    return [(fbm - .12) / .75, lace, noise(u, v, 16, 9), 1];
  });
}

const margin = 10.5;
type Wall = {x:number; z:number; radius:number; round?:boolean};

/** One height and one distance per texel. Keep the unbuilt coast so changes
 * to piers can redraw a few local footprints without resampling the island. */
export function shoreField(state: GameState, sampleHeight: (x:number,z:number) => number) {
  const {mapWidth:w,mapHeight:h} = state;
  const scale = 3;
  const cols = (w+20)*scale, rows = (h+20)*scale;
  const distance = new Float32Array(cols*rows);
  const base = new Uint16Array(distance.length*2);
  const half = THREE.DataUtils.toHalfFloat;
  const world = (i:number) => (i+.5)/scale-margin;
  for (let j=0; j<rows; j++) for (let i=0; i<cols; i++) {
    const x = world(i), z = world(j), p = j*cols+i;
    const ground = x<0 || z<0 || x>w-1 || z>h-1 ? -.9 : sampleHeight(x,z);
    base[p*2] = half(ground);
    distance[p] = ground > 0 ? 0 : 40;
  }
  // Two chamfer sweeps in opposite directions. The outermost row stays
  // deep water so texture clamping never extends a beach to the horizon.
  const straight = 1/scale, diagonal = Math.SQRT2/scale;
  for (const dir of [1,-1]) {
    const prev = cols*dir;
    for (let j=1; j<rows-1; j++) for (let i=1; i<cols-1; i++) {
      const p = dir>0 ? j*cols+i : distance.length-1-j*cols-i;
      distance[p] = Math.min(distance[p]!, distance[p-dir]!+straight, distance[p-prev]!+straight,
        distance[p-prev-1]!+diagonal,distance[p-prev+1]!+diagonal);
    }
  }
  for (let p=cols+1; p<distance.length-cols-1; p++) {
    const sum = distance[p-1]!+distance[p+1]!+distance[p-cols]!+distance[p+cols]!;
    base[p*2+1] = half(.5*distance[p]!+.125*sum);
  }
  for (let i=0;i<=cols;i++) {
    base[2*i+1]=half(40);
    base[base.length-1-2*i]=half(40);
  }
  const data = base.slice();
  const map = new THREE.DataTexture(data,cols,rows,THREE.RGFormat,THREE.HalfFloatType);
  map.magFilter=map.minFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  let previous = "";
  return {
    map,
    frame: new THREE.Vector4(-margin,-margin,cols/scale,rows/scale),
    distance(x:number,z:number) {
      const i=Math.floor((x+margin)*scale), j=Math.floor((z+margin)*scale);
      return i<0 || j<0 || i>=cols || j>=rows ? 40 : distance[j*cols+i]!;
    },
    update(buildings: GameState["buildings"], tower: THREE.Vector3) {
      const walls: Wall[] = [];
      for (const b of buildings) {
        const n = BUILDING_DEFS[b.type].footprint;
        const x=b.x+(n-1)/2, z=b.y+(n-1)/2;
        if (b.type==="kontor") {
          walls.push({x,z,radius:1.46});
          if (tower.x > -900) walls.push({x:x+tower.x,z:z+tower.y,radius:.95,round:true});
        } else if (sampleHeight(x,z)<=0) walls.push({x,z,radius:n/2-.06});
      }
      const signature = walls.map(b=>[b.x,b.z,b.radius].join(",")).join("|");
      if (signature===previous) return;
      previous=signature;
      data.set(base);
      for (const wall of walls) {
        const reach=wall.radius+5;
        const left=Math.max(0,Math.floor((wall.x+margin-reach)*scale));
        const top=Math.max(0,Math.floor((wall.z+margin-reach)*scale));
        const right=Math.min(cols,Math.ceil((wall.x+margin+reach)*scale));
        const bottom=Math.min(rows,Math.ceil((wall.z+margin+reach)*scale));
        for (let j=top;j<bottom;j++) for (let i=left;i<right;i++) {
          const dx=Math.abs(world(i)-wall.x), dz=Math.abs(world(j)-wall.z);
          const d=wall.round ? Math.max(0,Math.sqrt(dx*dx+dz*dz)-wall.radius)
            : Math.sqrt(Math.max(0,dx-wall.radius)**2+Math.max(0,dz-wall.radius)**2);
          const p=(j*cols+i)*2+1;
          // All distances are positive so their half-float encodings sort in order.
          const local=d+35*THREE.MathUtils.smoothstep(d,3,5);
          data[p]=Math.min(data[p]!,half(local));
        }
      }
      map.needsUpdate=true;
    },
  };
}

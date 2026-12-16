import * as THREE from "#island-scene";

import type { GameState } from "../engine/types.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { wavePixels, patternPixels } from "./oceanTiles.ts";

function tile(data: Uint8Array<ArrayBuffer>) {
  const size = 128;
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export const waveTexture = () => tile(wavePixels());
export const patternTexture = () => tile(patternPixels());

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

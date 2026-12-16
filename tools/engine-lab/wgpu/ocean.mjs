import { BUILDING_DEFS } from "../../../src/engine/buildings.ts";
import { patternPixels, wavePixels } from "../../../src/render/oceanTiles.ts";

const wrap = n => n - Math.floor(n);

// Feed the same procedural wind and shoreline fields to both lab backends.
// The Wasm call copies the tiles once and sends only 144 bytes on normal frames.
export function coastalWater(viewer, r, stats) {
  const params = new Float32Array(36);
  const allowMirror = new URLSearchParams(location.search).get("mirror") !== "0";
  let px, py, pz, fx, fy, fz;
  let terrain, layout, walls, towerX, towerZ;
  let width, height, age = Infinity, hour, aspect, zoom;
  stats.mirrors = 0;
  stats.mirrorSize = [384, 384];
  stats.coastUploads = 0;

  function updateCoast(state) {
    const next = r.terrainRig;
    if (terrain !== next) {
      terrain = next;
      // Preserve the original eight-tile offshore border and texel centres.
      const w = state.mapWidth, h = state.mapHeight;
      const scale = Math.max(2, Math.min(5, Math.floor(720 / (Math.max(w,h)+16))));
      const cols = (w+16)*scale, rows = (h+16)*scale;
      params.set([-8.5,-8.5,w+16,h+16],16);
      if (width !== cols || height !== rows) {
        width = cols;
        height = rows;
        viewer.init_ocean(width, height, wavePixels(), patternPixels());
      }
      const heights = new Float32Array(cols*rows);
      for (let j=0; j<rows; j++) for (let i=0; i<cols; i++) {
        const x = (i+.5)/scale-8.5, z = (j+.5)/scale-8.5;
        heights[j*cols+i] = x<0 || z<0 || x>w-1 || z>h-1 ? -.9 : next.sampleHeight(x,z);
      }
      viewer.set_coast(scale, heights);
      walls = undefined;
    }
    const tower = terrain.harbourLight;
    if (walls && layout === r.lastBuildingLayoutHash && towerX === tower.x && towerZ === tower.y) return;
    layout = r.lastBuildingLayoutHash;
    towerX = tower.x;
    towerZ = tower.y;
    age = Infinity;
    params.fill(-1000, 32);
    const list = [];
    for (const b of state.buildings) {
      const n = BUILDING_DEFS[b.type].footprint;
      const x = b.x + (n-1)/2, z = b.y + (n-1)/2;
      if (b.type === "kontor") {
        list.push(x,z,1.46,0);
        params[32] = x;
        params[33] = z;
        if (towerX > -900) {
          params[34] = x+towerX;
          params[35] = z+towerZ;
          list.push(params[34],params[35],.95,1);
        }
      } else if (terrain.sampleHeight(x,z) <= 0) list.push(x,z,n/2-.06,0);
    }
    const key = JSON.stringify(list);
    if (key !== walls) {
      viewer.upload_coast(new Float32Array(list));
      stats.coastUploads++;
      walls = key;
    }
  }

  return (state, frame, t) => {
    updateCoast(state);
    const camera = r.camera;
    const {x,y,z} = camera.position;
    const axis = camera.matrixWorld.elements;
    const fade = Math.max(0, Math.min(1, (y-31)/20));
    const strength = allowMirror ? 1 - fade*fade*(3-2*fade) : 0;
    const visible = strength > 0 && viewer.near_coast(frame);
    const movedSq = (px-x)**2 + (py-y)**2 + (pz-z)**2;
    const turned = fx*axis[8] + fy*axis[9] + fz*axis[10];
    const jump = camera.aspect !== aspect || camera.zoom !== zoom ||
      Math.abs(hour - r.daylight.hour) >= .05 || movedSq > 9 || turned < .96;
    const refresh = visible && (++age >= 6 || jump ||
      (age >= 2 && (movedSq > 2.25 || turned < .996)));
    if (!visible) age = Infinity;
    if (refresh) {
      for (let j = 0; j < 16; j++) params[j] = frame[j];
      px=x; py=y; pz=z;
      fx=axis[8]; fy=axis[9]; fz=axis[10];
      hour = r.daylight.hour;
      aspect = camera.aspect;
      zoom = camera.zoom;
      age = 0;
      stats.mirrors++;
    }
    params[20] = visible ? strength : 0;
    params[21] = wrap(t*.17);
    params[22] = Math.sin(t*1.07);
    params[23] = .53 + .05*Math.sin(t*.011);
    params[24] = wrap(-t*.011);
    params[25] = wrap(t*.007);
    params[26] = wrap(t*.019);
    params[27] = wrap(-t*.023);
    params[28] = wrap(-t*.041);
    params[29] = wrap(-t*.027);
    params[30] = wrap(t*.0011);
    params[31] = wrap(t*.0006);
    viewer.ocean_frame(params, refresh);
  };
}

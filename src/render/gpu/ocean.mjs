import { BUILDING_DEFS } from "../../engine/buildings.ts";

// Keeps the shoreline map and the harbour's reflection up to date.
export function coastalWater(viewer, r, stats) {
  const params = new Float32Array(24);
  const allowMirror = new URLSearchParams(location.search).get("mirror") !== "0";
  let px, py, pz, fx, fy, fz;
  let terrain, layout, walls, towerX, towerZ;
  let width, height, age = Infinity, hour, aspect, zoom;
  stats.mirrors = 0;
  stats.coastUploads = 0;

  function updateCoast(state) {
    const next = r.terrainRig;
    if (terrain !== next) {
      terrain = next;
      // Preserve the original eight-tile offshore border and texel centres.
      const w = state.mapWidth, h = state.mapHeight;
      const scale = Math.max(2, Math.min(5, Math.floor(720 / (Math.max(w,h)+16))));
      const cols = (w+16)*scale, rows = (h+16)*scale;
      if (width !== cols || height !== rows) {
        width = cols;
        height = rows;
        viewer.init_ocean(width, height);
        stats.mirrorSize = [viewer.mirror_size(), viewer.mirror_size()];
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
    params.fill(-1000, 20);
    const list = [];
    for (const b of state.buildings) {
      const n = BUILDING_DEFS[b.type].footprint;
      const x = b.x + (n-1)/2, z = b.y + (n-1)/2;
      if (b.type === "kontor") {
        list.push(x,z,1.46,0);
        params[20] = x;
        params[21] = z;
        if (towerX > -900) {
          params[22] = x+towerX;
          params[23] = z+towerZ;
          list.push(params[22],params[23],.95,1);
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

  const draw = (state, frame) => {
    updateCoast(state);
    const camera = r.camera;
    const {x,y,z} = camera.position;
    const axis = camera.matrixWorld.elements;
    const fade = Math.max(0, Math.min(1, (y-31)/20));
    const mirrorAllowed = allowMirror && (r.qualityProfile?.mirror ?? true);
    const strength = mirrorAllowed ? 1 - fade*fade*(3-2*fade) : 0;
    const visible = strength > 0 && viewer.near_coast(frame);
    const movedSq = (px-x)**2 + (py-y)**2 + (pz-z)**2;
    const turned = fx*axis[8] + fy*axis[9] + fz*axis[10];
    const jump = camera.aspect !== aspect || camera.zoom !== zoom ||
      Math.abs(hour - r.daylight.hour) >= .05 || movedSq > 9 || turned < .96;
    const refresh = visible && (++age >= 3 || jump ||
      movedSq > .0004 || turned < .99999);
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
    params[16] = visible ? strength : 0;
    viewer.ocean_frame(params, refresh);
  };
  draw.prepare = updateCoast;
  return draw;
}

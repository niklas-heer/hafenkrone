import { MathUtils, Vector3 } from "three";
import { BUILDING_DEFS } from "/src/engine/buildings.ts";
import { patternTexture, shoreField, waveTexture } from "../ocean/textures.mjs";

const wrap = n => n - Math.floor(n);

// Feed the same procedural wind and shoreline fields to both lab backends.
// The Wasm call copies the tiles once and sends only 144 bytes on normal frames.
export function coastalWater(viewer, r, stats) {
  const params = new Float32Array(36);
  const allowMirror = new URLSearchParams(location.search).get("mirror") !== "0";
  const ray = new Vector3(), look = new Vector3(), facing = new Vector3(), at = new Vector3();
  let terrain, shore, layout, walls, towerX, towerZ;
  let width, height, age = Infinity, hour, aspect, zoom;
  stats.mirrors = 0;
  stats.mirrorSize = [512, 512];
  stats.coastUploads = 0;

  function updateCoast(state) {
    const next = r.terrainRig;
    if (terrain !== next) {
      shore?.map.dispose();
      terrain = next;
      shore = shoreField(state, next.sampleHeight);
      shore.frame.toArray(params, 16);
      const image = shore.map.image;
      if (width !== image.width || height !== image.height) {
        width = image.width;
        height = image.height;
        const waves = waveTexture(128), pattern = patternTexture(128);
        viewer.init_ocean(width, height, waves.image.data, pattern.image.data);
        waves.dispose();
        pattern.dispose();
      }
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
        list.push({x, z, r: 1.46});
        params[32] = x;
        params[33] = z;
        if (towerX > -900) {
          params[34] = x+towerX;
          params[35] = z+towerZ;
          list.push({x: params[34], z: params[35], r: .95, round: true});
        }
      } else if (terrain.sampleHeight(x,z) <= 0) list.push({x, z, r: n/2-.06});
    }
    const key = JSON.stringify(list);
    if (key !== walls) {
      shore.update(list);
      viewer.upload_coast(shore.map.image.data);
      stats.coastUploads++;
      walls = key;
    }
  }

  function nearCoast(camera) {
    for (let j = 0; j < 7; j++) for (let i = 0; i < 9; i++) {
      ray.set(i/4-1, j/3-1, .5).unproject(camera).sub(camera.position);
      if (ray.y > -.001) continue;
      ray.multiplyScalar(-camera.position.y / ray.y).add(camera.position);
      const d = shore.distance(ray.x, ray.z);
      if (d > 0 && d < 14) return true;
    }
    return false;
  }

  return (state, frame, t) => {
    updateCoast(state);
    const camera = r.camera;
    camera.getWorldDirection(look);
    const strength = allowMirror ? 1 - MathUtils.smoothstep(camera.position.y, 31, 51) : 0;
    const visible = strength > 0 && nearCoast(camera);
    const refresh = visible && (++age >= 2 || camera.aspect !== aspect || camera.zoom !== zoom ||
      Math.abs(hour - r.daylight.hour) >= .05 || at.distanceToSquared(camera.position) > .64 ||
      facing.dot(look) < .9995);
    if (!visible) age = Infinity;
    if (refresh) {
      for (let j = 0; j < 16; j++) params[j] = frame[j];
      at.copy(camera.position);
      facing.copy(look);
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

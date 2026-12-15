import init, { init_view } from "../../.lab/engine-lab/pkg/harbor_probe.js";
import { TICK_MS } from "../../src/engine/buildings.ts";
import { districtView } from "./crowd/view.mjs";
import { stream, project } from "./scene.mjs";

// Separate commuting clock, starting at morning rush hour. Restart the
// synthetic cohort on road edits. No simulation or archive fields change.
async function commuters() {
  const {default:initCrowd, City} = await import("../../.lab/engine-lab/pkg/harbor_crowd.js");
  await initCrowd();
  let city, network, tick, from, to;
  return (r, state, seconds, items) => {
    if (state.seed !== 1492 || state.mapWidth !== 160) return 0;
    const time = seconds*4;
    const target = Math.floor(time);
    if (network !== r.roadTopologyVersion || tick > target || target-tick > 1440) {
      network = r.roadTopologyVersion;
      city?.free();
      city = null;
      const roads = state.buildings.filter(b => b.type === "road").map(b => b.x+" "+b.y);
      if (roads.length < 3 || roads.length > 2048) return 0;
      try {
        city = new City(roads.join("\n"));
      } catch (error) {
        if (String(error).includes("three connected road tiles")) return 0;
        throw error;
      }
      tick = target;
      for (let i=0; i<(400+target)%1440; i++) city.tick();
      from = city.positions();
      city.tick();
      to = city.positions();
    }
    if (!city) return 0;
    while (tick < target) {
      city.tick();
      from = to;
      to = city.positions();
      tick++;
    }
    const start = items.length, t = time-target;
    for (let i=0; i<from.length; i+=2) {
      if (from[i]===to[i] && from[i+1]===to[i+1]) continue;
      const x = from[i]+(to[i]-from[i])*t, z = from[i+1]+(to[i+1]-from[i+1])*t;
      items.push(x, r.walkingHeight(x,z), z, 5 + (i/2 % 256)/256);
    }
    return (items.length-start)/4;
  };
}

// Keep the lab's game loop, Three scene updates, ray casting, DOM controls and saves.
// Replace only the final WebGL submission. No hook runs in a production build.
export async function install(host) {
  const r = host.renderer;
  const source = r.renderer.domElement;
  const canvas = document.createElement("canvas");
  canvas.id = "wgpu-view";
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  canvas.width = source.width;
  canvas.height = source.height;
  await init();
  const viewer = await init_view(canvas);
  const commute = new URLSearchParams(location.search).has("commute") ? await commuters() : null;
  source.after(canvas);
  const district = await districtView(host);
  const frame = new Float32Array(20);
  const {update, stats} = stream(viewer);
  window.engineLab = stats;
  const render = r.render.bind(r);
  let islandTicks = 0;
  r.render = (...args) => {
    islandTicks = args[3] / TICK_MS;
    frame[16] = args[3] / 1000;
    render(...args);
  };
  r.renderer.render = () => {
    if (canvas.width !== source.width || canvas.height !== source.height) {
      canvas.width = source.width;
      canvas.height = source.height;
      viewer.resize(canvas.width, canvas.height);
    }
    const state = host.state();
    const items = update(r, state, frame, __hk.scenario()==="district").slice();
    const active = district.draw(r, state, islandTicks, items, stats);
    if (!active && commute) stats.moving = commute(r, state, frame[16], items);
    if (!active) for (const p of r.pedestrians) {
      if (p.active && p.activity !== "indoors") items.push(p.x, r.walkingHeight(p.x,p.z), p.z, 0);
    }
    if (!active) for (const { displayX:x, displayZ:z } of r.carrierEntries.values()) {
      items.push(x, r.walkingHeight(x,z), z, 1);
    }
    for (const m of r.overlayGroup.children) {
      if (m.geometry?.type !== "PlaneGeometry") continue;
      const {x,y,z} = m.position;
      items.push(x,y,z,m.material.color.g > m.material.color.r ? 3 : 4);
    }
    frame.set(project(r.camera));
    frame[17] = r.daylight.nightFactor;
    viewer.draw(frame, new Float32Array(items));
    stats.draws++;
  };
  host.invalidateScene();
  return district;
}

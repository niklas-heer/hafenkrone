import { Vector3, type PerspectiveCamera, type Scene, type WebGLRenderer } from "three";
import { Profile } from "../account/profile.ts";
import { activeTown, startArchive, type Archive } from "../account/archive.ts";
import { type TownServices, createInitialState, stepSimulation, getKontor } from "../engine/simulation.ts";
import { buildingCenter } from "../engine/pathfinding.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { goodFlow } from "../engine/flows.ts";
import { productionStatus } from "../ui/advice.ts";
import type { GameState, GoodType } from "../engine/types.ts";
import type { HudController, ModalKind } from "../ui/hud.ts";
import type { Camera3D, ThreeIslandRenderer } from "../render/threeRenderer.ts";
import { generateResidentAppearance } from "../render/residentAppearance.ts";
import type { ResidentAgent } from "../render/threeResidentsSim.ts";
import { restore, snapshot, DEFAULT_SEED, inject, type Shot, type Scenario } from "./scenarios.ts";
import { mount } from "./panel.ts";

// The Rust replay extracts painted water from the original mesh.
export function classicSea() {
  const params = new URLSearchParams(location.search);
  return ["wgpu", "wgpu-streets"].includes(params.get("engine") ?? "") || params.get("sea") === "classic";
}

class Sandbox extends Profile {
  override save() {
    return true;
  }
  override replaceArchive(next: Archive) {
    this.archive = next;
    return true;
  }
}
export function createProfile() {
  return new Sandbox(null, startArchive(createInitialState(DEFAULT_SEED)));
}

import type { StreetRuntime } from "../mobility/runtime.ts";

interface Host {
  streets: StreetRuntime;
  explore(): void;
  renderer: ThreeIslandRenderer;
  camera: Camera3D;
  goalCam: Camera3D;
  hud: HudController;
  state(): GameState;
  archive(): Archive;
  tutorial(): boolean;
  selected(): number | null;
  openModal(m: ModalKind): void;
  setSpeed(s: GameState["speed"]): void;
  invalidateScene(): void;
  focus(id: number | null): void;
  load(a: Archive, m: Shot): void;
  stepped(): void;
}
interface District {
  reset(state?: GameState, saved?: unknown): void;
  prepare(sync: boolean): TownServices | undefined;
  save(): unknown;
}

export type Lab = ReturnType<typeof attach>;
export function attach(h: Host) {
  // Keep renderer internals out of the public game API.
  const { renderer: gpu, camera: view } = h.renderer as unknown as {
    renderer: WebGLRenderer;
    camera: PerspectiveCamera;
  };
  const worker = new Worker(new URL("./generator.ts", import.meta.url), { type: "module" });
  const cache = new Map<string, string>();
  const params = new URLSearchParams(location.search);
  let district: District | undefined;
  let installing: Promise<void> | undefined;
  const engine = params.get("engine");
  if (engine === "wgpu" || engine === "wgpu-streets") {
    const adapter = "/src/render/gpu/live.mjs";
    installing = import(/* @vite-ignore */ adapter).then(async module => {
      await module.install(h, { streets: engine === "wgpu-streets" });
    });
  }
  let scenario = "fresh",
    history: string[] = [],
    busy = false;
  let start = 0,
    sim = 0,
    steps = 0,
    drew = false,
    last = 0;
  const record = (action: string) => history.push(h.state().tick + " " + action);
  // Preserve the original renderer and economy for controlled comparisons.
  const classic = engine === "wgpu" || params.get("traffic") === "classic";
  const api = {
    classic,
    streetStats() {
      const {day, economy, planning} = h.streets;
      if (classic || !day || !economy) return {planning};
      return {planning, assigned:day.size, unserved:day.unserved, planMs:day.planMs,
        detours:economy.detours, waiting:economy.traffic.waiting, delivered:economy.delivered,
        purchases:economy.sold[1]+economy.sold[2], carts:economy.traffic.moving.length};
    },
    ready: false,
    hold: false,
    get planning() {
      return classic ? scenario === "district" && !!district && !district.prepare(false) : h.streets.planning;
    },
    services: () => !classic ? h.streets.services(h.state()) : scenario === "district" ? district?.prepare(true) : undefined,
    error: "",
    lightHour: undefined as number | undefined,
    state: h.state,
    scenario: () => scenario,
    selected: h.selected,
    open: h.openModal,
    speed: h.setSpeed,
    samples: [] as {
      dt: number;
      simulation: number;
      steps: number;
      cpu: number;
      calls: number;
      triangles: number;
      drawn: boolean;
    }[],
    begin() {
      start = performance.now();
      drew = false;
    },
    simulated(count: number) {
      steps = count;
      sim = performance.now() - start;
    },
    drawn() {
      drew = true;
    },
    frame(now: number) {
      const { calls, triangles } = gpu.info.render;
      if (last)
        api.samples.push({
          dt: now - last,
          simulation: steps ? sim : 0,
          steps,
          cpu: performance.now() - start,
          calls: drew ? calls : 0,
          triangles: drew ? triangles : 0,
          drawn: drew,
        });
      if (api.samples.length > 1200) api.samples.splice(0, 600);
      last = now;
    },
    graphics() {
      const gl = gpu.getContext(),
        info = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        passes: gpu.info.render.frame,
        ratio: gpu.getPixelRatio(),
        width: gl.drawingBufferWidth,
        height: gl.drawingBufferHeight,
        shadow: gpu.shadowMap.enabled,
        shadowType: gpu.shadowMap.type,
        antialias: gl.getContextAttributes()?.antialias,
      };
    },
    async load(id: Scenario, seed?: number) {
      if (busy) throw Error("Scenario generation in progress");
      busy = true;
      api.ready = false;
      api.error = "";
      try {
        const key = id + "/" + seed;
        const raw =
          cache.get(key) ??
          (await new Promise<string>((resolve, reject) => {
            worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data.raw));
            worker.onerror = (e) => reject(Error(e.message));
            worker.postMessage({ id, seed });
          }));
        if (cache.size >= 20) cache.delete(cache.keys().next().value!);
        cache.set(key, raw);
        await installing;
        api.import(raw);
      } catch (error) {
        api.error = String(error);
        throw error;
      } finally {
        busy = false;
      }
    },
    import(raw: string) {
      const { archive, meta } = restore(raw);
      scenario = meta.scenario;
      history = meta.history ?? [];
      activeTown(archive).speed = 0;
      Object.assign(h.hud, { fixedDaylight: meta.daylightOnly });
      h.load(archive, meta);
      if (!classic) h.streets.prepare(h.state());
      district?.reset(scenario === "district" ? h.state() : undefined, meta.district);
      if (meta.camera) api.camera(meta.camera);
      else api.preset("town");
      api.ready = true;
      api.error = "";
    },
    export() {
      return snapshot(h.archive(), {
        scenario,
        district: district?.save(),
        tutorial: h.tutorial(),
        daylightOnly: h.hud.daylightOnly,
        camera: h.camera,
        selected: h.selected(),
        history: history.slice(-200),
      });
    },
    step(n: number) {
      if (!Number.isInteger(n) || n < 0 || n > 43200) throw Error("Use 0–43200 ticks");
      h.setSpeed(0);
      record("step " + n);
      for (let i = 0; i < n; i++) stepSimulation(h.state(), api.services());
      h.stepped();
      h.invalidateScene();
    },
    event(name: string) {
      h.setSpeed(0);
      record("event " + name + " " + h.selected());
      try {
        inject(h.state(), name, h.selected() ?? undefined);
      } finally {
        h.stepped();
        h.invalidateScene();
      }
    },
    settle() {
      Object.assign(h.camera, h.goalCam);
      h.invalidateScene();
    },
    camera(patch: Partial<Camera3D>) {
      Object.assign(h.goalCam, patch);
      Object.assign(h.camera, patch);
      h.invalidateScene();
    },
    preset(name: string) {
      const s = h.state(),
        k = getKontor(s)!;
      const homes = s.buildings.filter((b) => b.type === "house");
      const b = name === "harbor" ? k : (homes[Math.floor(homes.length / 2)] ?? k);
      const p = buildingCenter(b);
      api.camera({
        targetX: p.x,
        targetZ: p.y,
        distance: name === "overview" ? 56 : name === "close" ? 8 : 22,
        yaw: Math.PI / 4,
        pitchOffset: 0,
      });
    },
    point(x: number, z: number) {
      const p = new Vector3(x, 0.65, z).project(view);
      return { x: ((1 + p.x) * innerWidth) / 2, y: ((1 - p.y) * innerHeight) / 2 };
    },
    focus(id: number) {
      const b = h.state().buildings.find((b) => b.id === id);
      if (!b) throw Error("No building " + id);
      const p = buildingCenter(b);
      h.focus(id);
      api.camera({ targetX: p.x, targetZ: p.y, distance: 12 });
    },
    buildings() {
      return h.state().buildings.map((b) => {
        const { produces, consumes } = BUILDING_DEFS[b.type];
        return { ...b, produces, consumes, status: productionStatus(h.state(), b) };
      });
    },
    residents() {
      return h.renderer.pedestrians
        .filter((p) => p.active)
        .map(({ slot, activity, homeHouseId, x, z, neighbor, destCategory }) => ({
          slot,
          activity,
          homeHouseId,
          x,
          z,
          neighbor,
          destCategory,
        }));
    },
    /** Shows only these people, for close views of outfits and poses. Without a list the town's own return. */
    parade(people?: Partial<ResidentAgent>[]) {
      Reflect.deleteProperty(h.renderer, "pedestrians");
      if (!people) return;
      const agents = people.map((person, slot) => ({
        slot, seed: slot * 73, active: true, activity: "walking", gesture: "walk", prop: "none", yaw: 0,
        speed: 0, baseSpeed: 1, gaitPhase: 0, idleTime: 0, headYaw: 0, headPitch: 0,
        appearance: generateResidentAppearance(person.seed ?? slot * 73, person.homeTier ?? 2), ...person,
      }));
      Object.defineProperty(h.renderer, "pedestrians", { configurable: true, value: agents });
    },
    /** Where a named figure or part of a building stands, and which way it faces. */
    where(name: string) {
      const { scene } = h.renderer as unknown as { scene: Scene };
      const part = scene.getObjectByName(name);
      if (!part) return null;
      const { x, z } = part.getWorldPosition(new Vector3());
      const { x: fx, z: fz } = part.getWorldDirection(new Vector3());
      return { x, z, yaw: Math.atan2(fx, fz) };
    },
    flow(good: GoodType) {
      return goodFlow(h.state(), good);
    },
  };
  Object.assign(window, { __hk: api });
  if (params.get("panel") !== "0") mount(api);
  void api
    .load(
      (params.get("scenario") ?? "fresh") as Scenario,
      params.has("seed") ? Number(params.get("seed")) : undefined,
    )
    .then(async () => {
      if (params.get("showcase") !== "routes" || classic) return;
      const island = h.state();
      // Keep yielding to input while advancing the isolated district to rush hour.
      const target = scenario === "district" ? 390 : island.tick;
      while (island.tick < target) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (island !== h.state() || island.speed) return;
        api.step(Math.min(25,target-island.tick));
      }
      h.explore();
      h.setSpeed(0);
      api.settle();
    })
    .catch(error => { api.error = String(error); });
  return api;
}

import * as THREE from "three";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { buildingCenter, getTile } from "../engine/pathfinding.ts";
import { canPlaceBuilding } from "../engine/simulation.ts";
import type { BuildingType, GameState, GridPos } from "../engine/types.ts";
import {
  type AnimatedModel,
  buildBuilding3D,
  buildCarrier3D,
  buildConstructionSite3D,
  buildSeagull3D,
  buildTraderShip3D,
  buildTreeCluster3D,
  type Carrier3D,
} from "./threeModels.ts";
import { animateWater, buildThreeTerrain, LAND_ELEVATION, type TerrainRig } from "./threeTerrain.ts";
import { createPaintedMaterialBank, type PaintedMaterialBank } from "./threeTextures.ts";

export interface Camera3D {
  targetX: number;
  targetZ: number;
  /** Zoom distance from target (6.5 = street close-up, 38 = whole island overview). */
  distance: number;
  /** Orbit azimuth angle in radians (free 360° rotation). */
  yaw: number;
  /** Manual pitch offset added on top of dynamic zoom-tilt (-0.25..0.25 rad). */
  pitchOffset: number;
}

export interface RenderOverlayState {
  selectedTool: BuildingType | "demolish" | null;
  previewPos: GridPos | null;
  selectedBuildingId: number | null;
}

interface BuildingEntry {
  signature: string;
  isSite: boolean;
  model: AnimatedModel;
  setProgress?: (pct: number) => void;
  fireMesh?: THREE.Mesh;
}

interface CarrierEntry {
  rig: Carrier3D;
  lastX: number;
  lastZ: number;
}

export class ThreeIslandRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private mats: PaintedMaterialBank;
  private sun: THREE.DirectionalLight;

  private terrainSeed: number | null = null;
  private terrainRig: TerrainRig | null = null;
  private forestHash = -1;
  private forestGroup = new THREE.Group();
  private forestModels: AnimatedModel[] = [];

  private roadHash = "";
  private roadGroup = new THREE.Group();

  private buildingEntries = new Map<number, BuildingEntry>();
  private buildingGroup = new THREE.Group();

  private carrierEntries = new Map<number, CarrierEntry>();
  private carrierGroup = new THREE.Group();

  private traderShip: AnimatedModel;
  private seagulls: Array<{ model: AnimatedModel; baseX: number; baseZ: number; r: number; speed: number }> = [];

  private overlayGroup = new THREE.Group();
  private lastOverlaySig = "";

  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LAND_ELEVATION);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x6ba9c7);
    this.scene.fog = new THREE.FogExp2(0x78b2ce, 0.0085);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.3, 180);

    // Warm golden afternoon European sunlight
    const hemi = new THREE.HemisphereLight(0xe6f4ff, 0x7b8f4d, 0.92);
    this.scene.add(hemi);

    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.05);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 110;
    const d = 26;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.mats = createPaintedMaterialBank();
    this.scene.add(this.forestGroup);
    this.scene.add(this.roadGroup);
    this.scene.add(this.buildingGroup);
    this.scene.add(this.carrierGroup);
    this.scene.add(this.overlayGroup);

    this.traderShip = buildTraderShip3D(this.mats);
    this.scene.add(this.traderShip.group);

    for (let i = 0; i < 4; i++) {
      const bird = buildSeagull3D(this.mats);
      this.scene.add(bird.group);
      this.seagulls.push({
        model: bird,
        baseX: 14 + i * 7,
        baseZ: 28 + (i % 2) * 8,
        r: 4.5 + i * 1.1,
        speed: 0.35 + i * 0.06,
      });
    }
  }

  public resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = Math.max(0.1, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  public syncCamera(cam: Camera3D): void {
    // Dynamic Anno-style pitch: high tactical overview when zoomed out, cozy street angle when zoomed in!
    const zoomFrac = Math.max(0, Math.min(1, (cam.distance - 6.5) / 28));
    const basePitch = 0.34 + zoomFrac * 0.5; // ~19° close-up to ~48° overview
    const pitch = Math.max(0.22, Math.min(1.22, basePitch + cam.pitchOffset));

    const horiz = Math.cos(pitch) * cam.distance;
    const vert = Math.sin(pitch) * cam.distance;

    this.camera.position.set(
      cam.targetX + Math.sin(cam.yaw) * horiz,
      LAND_ELEVATION + vert,
      cam.targetZ + Math.cos(cam.yaw) * horiz,
    );
    this.camera.lookAt(cam.targetX, LAND_ELEVATION + 0.35, cam.targetZ);

    // Keep shadow frustum centered around the player's current view target for razor-sharp shadows
    this.sun.target.position.set(cam.targetX, LAND_ELEVATION, cam.targetZ);
    this.sun.position.set(cam.targetX - 18, 28, cam.targetZ - 14);
  }

  public screenToGrid(
    clientX: number,
    clientY: number,
    viewportW: number,
    viewportH: number,
    cam: Camera3D,
  ): GridPos {
    this.syncCamera(cam);
    const ndcX = (clientX / viewportW) * 2 - 1;
    const ndcY = -(clientY / viewportH) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return { x: Math.round(hit.x), y: Math.round(hit.z) };
    }
    return { x: -1, y: -1 };
  }

  public render(
    state: GameState,
    cam: Camera3D,
    overlay: RenderOverlayState,
    timeMs: number,
  ): void {
    const timeSec = timeMs * 0.001;

    this.ensureTerrain(state);
    this.ensureForest(state);
    this.ensureRoads(state);
    this.syncBuildings(state, timeSec);
    this.syncCarriers(state, timeSec);
    this.syncTraderAndBirds(state, timeSec);
    this.syncOverlay(state, overlay);

    if (this.terrainRig) {
      animateWater(this.terrainRig, timeSec);
    }

    for (const tree of this.forestModels) {
      tree.animate(timeSec);
    }

    this.syncCamera(cam);
    this.renderer.render(this.scene, this.camera);
  }

  private ensureTerrain(state: GameState): void {
    if (this.terrainSeed === state.seed && this.terrainRig) return;
    if (this.terrainRig) {
      this.scene.remove(this.terrainRig.group);
    }
    this.terrainRig = buildThreeTerrain(state);
    this.scene.add(this.terrainRig.group);
    this.terrainSeed = state.seed;
    this.forestHash = -1;
    this.roadHash = "";
  }

  private ensureForest(state: GameState): void {
    let count = 0;
    for (const t of state.tiles) {
      if (t.terrain === "forest" && t.buildingId === null) count++;
    }
    if (count === this.forestHash) return;
    this.forestHash = count;

    this.forestGroup.clear();
    this.forestModels = [];

    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (
          tile &&
          tile.terrain === "forest" &&
          tile.buildingId === null &&
          (x + y) % 2 === 0 &&
          (x % 2 === 0 || tile.variant === 1)
        ) {
          const model = buildTreeCluster3D(this.mats, tile.variant);
          const h = this.terrainRig ? this.terrainRig.sampleHeight(x, y) : LAND_ELEVATION;
          model.group.position.set(x, Math.max(LAND_ELEVATION, h), y);
          model.group.rotation.y = ((x * 7 + y * 13) % 6) * 1.04;
          this.forestGroup.add(model.group);
          this.forestModels.push(model);
        }
      }
    }
  }

  private ensureRoads(state: GameState): void {
    const roads = state.buildings.filter((b) => b.type === "road");
    const hash = roads.map((r) => `${r.x},${r.y}`).join("|");
    if (hash === this.roadHash) return;
    this.roadHash = hash;

    this.roadGroup.clear();
    const buildingById = new Map(state.buildings.map((b) => [b.id, b]));
    const centerGeo = new THREE.BoxGeometry(0.68, 0.06, 0.68);
    const armGeoX = new THREE.BoxGeometry(0.55, 0.055, 0.56);
    const armGeoZ = new THREE.BoxGeometry(0.56, 0.055, 0.55);

    for (const r of roads) {
      const m = new THREE.Mesh(centerGeo, this.mats.roadDirt);
      m.position.set(r.x, LAND_ELEVATION + 0.025, r.y);
      m.receiveShadow = true;
      this.roadGroup.add(m);

      const dirs: Array<[number, number, boolean]> = [
        [1, 0, true],
        [-1, 0, true],
        [0, 1, false],
        [0, -1, false],
      ];
      for (const [dx, dy, isX] of dirs) {
        const nt = getTile(state, r.x + dx, r.y + dy);
        if (nt && nt.buildingId !== null && buildingById.has(nt.buildingId)) {
          const arm = new THREE.Mesh(isX ? armGeoX : armGeoZ, this.mats.roadDirt);
          arm.position.set(r.x + dx * 0.3, LAND_ELEVATION + 0.022, r.y + dy * 0.3);
          arm.receiveShadow = true;
          this.roadGroup.add(arm);
        }
      }
    }
  }

  private syncBuildings(state: GameState, timeSec: number): void {
    const activeIds = new Set<number>();

    for (const b of state.buildings) {
      if (b.type === "road") continue;
      activeIds.add(b.id);

      const isSite = b.buildProgress < 100;
      const sig = `${b.type}:${b.tier}:${isSite ? "site" : "done"}`;
      let entry = this.buildingEntries.get(b.id);

      if (!entry || entry.signature !== sig) {
        if (entry) {
          this.buildingGroup.remove(entry.model.group);
        }
        const fp = BUILDING_DEFS[b.type].footprint;
        const bc = buildingCenter(b);
        const groundY =
          b.type === "kontor" || b.type === "fishery"
            ? LAND_ELEVATION - 0.14
            : LAND_ELEVATION;

        if (isSite) {
          const site = buildConstructionSite3D(this.mats, fp);
          site.group.position.set(bc.x, groundY, bc.y);
          this.buildingGroup.add(site.group);
          entry = {
            signature: sig,
            isSite: true,
            model: { group: site.group, animate: site.animate },
            setProgress: site.setProgress,
          };
        } else {
          const model = buildBuilding3D(b.type, b.tier, this.mats, b.id);
          model.group.position.set(bc.x, groundY, bc.y);
          this.buildingGroup.add(model.group);
          entry = { signature: sig, isSite: false, model };
        }
        this.buildingEntries.set(b.id, entry);
      }

      if (entry.isSite && entry.setProgress) {
        entry.setProgress(b.buildProgress);
      }

      if (!b.paused && !b.onFire) {
        entry.model.animate(timeSec);
      }

      // Fire visual indicator
      if (b.onFire) {
        if (!entry.fireMesh) {
          const fm = new THREE.Mesh(
            new THREE.ConeGeometry(0.42, 1.1, 7),
            new THREE.MeshBasicMaterial({ color: 0xff621a }),
          );
          fm.position.y = 1.65;
          entry.model.group.add(fm);
          entry.fireMesh = fm;
        }
        entry.fireMesh.scale.y = 0.85 + Math.sin(timeSec * 15 + b.id) * 0.25;
      } else if (entry.fireMesh) {
        entry.model.group.remove(entry.fireMesh);
        entry.fireMesh = undefined;
      }
    }

    for (const [id, entry] of this.buildingEntries) {
      if (!activeIds.has(id)) {
        this.buildingGroup.remove(entry.model.group);
        this.buildingEntries.delete(id);
      }
    }
  }

  private syncCarriers(state: GameState, timeSec: number): void {
    const activeIds = new Set<number>();

    for (const cart of state.carts) {
      activeIds.add(cart.id);
      let entry = this.carrierEntries.get(cart.id);
      if (!entry) {
        const rig = buildCarrier3D(this.mats);
        rig.group.position.set(cart.x, LAND_ELEVATION + 0.04, cart.y);
        this.carrierGroup.add(rig.group);
        entry = { rig, lastX: cart.x, lastZ: cart.y };
        this.carrierEntries.set(cart.id, entry);
      }

      const dx = cart.x - entry.lastX;
      const dz = cart.y - entry.lastZ;
      const moved = Math.hypot(dx, dz) > 0.002;
      if (moved) {
        entry.rig.group.rotation.y = Math.atan2(dx, dz);
        entry.lastX = cart.x;
        entry.lastZ = cart.y;
      }

      entry.rig.group.position.set(cart.x, LAND_ELEVATION + 0.04, cart.y);
      const carrying =
        (cart.role === "collect" && cart.state === "to_home" && cart.amount > 0) ||
        (cart.role !== "collect" && cart.state === "to_target" && cart.amount > 0);
      entry.rig.setCargo(carrying ? cart.good : null);
      entry.rig.animate(timeSec + cart.id, state.speed > 0);
    }

    for (const [id, entry] of this.carrierEntries) {
      if (!activeIds.has(id)) {
        this.carrierGroup.remove(entry.rig.group);
        this.carrierEntries.delete(id);
      }
    }
  }

  private syncTraderAndBirds(state: GameState, timeSec: number): void {
    this.traderShip.group.visible = state.trader.phase !== "away";
    if (this.traderShip.group.visible) {
      this.traderShip.group.position.x = state.trader.x;
      this.traderShip.group.position.z = state.trader.y;
      this.traderShip.group.rotation.y =
        state.trader.phase === "departing" ? 0.15 : state.trader.phase === "approaching" ? -0.25 : 0;
      this.traderShip.animate(timeSec);
    }

    for (let i = 0; i < this.seagulls.length; i++) {
      const b = this.seagulls[i]!;
      const a = timeSec * b.speed + i * 1.5;
      b.model.group.position.set(
        b.baseX + Math.cos(a) * b.r,
        5.2 + Math.sin(a * 2) * 0.4,
        b.baseZ + Math.sin(a) * b.r * 0.75,
      );
      b.model.group.rotation.y = -a;
      b.model.animate(timeSec + i);
    }
  }

  private syncOverlay(state: GameState, overlay: RenderOverlayState): void {
    const sig = JSON.stringify(overlay);
    if (sig === this.lastOverlaySig) return;
    this.lastOverlaySig = sig;
    this.overlayGroup.clear();

    const addRing = (cx: number, cz: number, radius: number, color: number): void => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(radius - 0.12, radius, 48),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(cx, LAND_ELEVATION + 0.08, cz);
      this.overlayGroup.add(ring);
    };

    if (overlay.selectedBuildingId !== null) {
      const b = state.buildings.find((item) => item.id === overlay.selectedBuildingId);
      if (b) {
        const def = BUILDING_DEFS[b.type];
        const bc = buildingCenter(b);
        const pad = new THREE.Mesh(
          new THREE.PlaneGeometry(def.footprint, def.footprint),
          new THREE.MeshBasicMaterial({
            color: 0xffe07a,
            transparent: true,
            opacity: 0.28,
            side: THREE.DoubleSide,
          }),
        );
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(bc.x, LAND_ELEVATION + 0.07, bc.y);
        this.overlayGroup.add(pad);

        const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
        if (r) addRing(bc.x, bc.y, r, 0xffe07a);
      }
    }

    if (overlay.previewPos && overlay.selectedTool) {
      const pos = overlay.previewPos;
      if (overlay.selectedTool === "demolish") {
        const tile = getTile(state, pos.x, pos.y);
        const b = tile?.buildingId !== null ? state.buildings.find((i) => i.id === tile?.buildingId) : undefined;
        const fp = b ? BUILDING_DEFS[b.type].footprint : 1;
        const c = b ? buildingCenter(b) : pos;
        const pad = new THREE.Mesh(
          new THREE.PlaneGeometry(fp, fp),
          new THREE.MeshBasicMaterial({
            color: b && b.type !== "kontor" ? 0xe04636 : 0x888888,
            transparent: true,
            opacity: 0.45,
            side: THREE.DoubleSide,
          }),
        );
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(c.x, LAND_ELEVATION + 0.09, c.y);
        this.overlayGroup.add(pad);
      } else {
        const def = BUILDING_DEFS[overlay.selectedTool];
        const valid = canPlaceBuilding(state, overlay.selectedTool, pos.x, pos.y).ok;
        const off = (def.footprint - 1) / 2;
        const cx = pos.x + off;
        const cz = pos.y + off;
        const pad = new THREE.Mesh(
          new THREE.PlaneGeometry(def.footprint, def.footprint),
          new THREE.MeshBasicMaterial({
            color: valid ? 0x52cc72 : 0xe04636,
            transparent: true,
            opacity: 0.46,
            side: THREE.DoubleSide,
          }),
        );
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(cx, LAND_ELEVATION + 0.09, cz);
        this.overlayGroup.add(pad);

        const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
        if (r) addRing(cx, cz, r, valid ? 0x88f2a2 : 0xff8070);

        if (overlay.selectedTool !== "road") {
          const ghost = buildBuilding3D(overlay.selectedTool, 1, this.mats, 0);
          ghost.group.position.set(cx, LAND_ELEVATION + 0.02, cz);
          this.overlayGroup.add(ghost.group);
        }
      }
    }
  }
}

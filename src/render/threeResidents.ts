import { uploadActive } from "./instanceUpdates.ts";
import * as THREE from "#island-scene";
import type { GameState } from "../engine/types.ts";
import type { StreetFrame } from "../mobility/types.ts";
import { DistantWalkers, StreetLife, type StreetCullPlanes } from "./threeStreetLife.ts";
import { LAND_ELEVATION } from "./threeTerrain.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import {
  createResidentGeometries,
  createRoughResidentGeometries,
  createResidentMaterials,
  disposeResidentGeometries,
  disposeResidentMaterials,
  HAIR_STYLE_COUNT,
  type ResidentGeometryBank,
  HAT_STYLE_COUNT,
  RESIDENT_RIG,
  TORSO_STYLE_COUNT,
} from "./threeResidentsGeo.ts";
import {
  computeResidentPose,
  MAX_RESIDENTS,
  type ResidentPose,
  ResidentSimulation,
} from "./threeResidentsSim.ts";

export interface ResidentCrowd {
  readonly agents: readonly import("./threeResidentsSim.ts").ResidentAgent[];
  readonly art: ResidentArt;
  enableWebGL(): void;
  /** Root Three.js group containing all instanced resident body-part meshes. */
  group: THREE.Group;
  /**
   * Advances the deterministic resident population and updates instanced GPU buffers.
   *
   * Coordinate conventions (matching `ThreeIslandRenderer` and `CarrierFleet`):
   * - Horizontal plane: World `X` = grid `x`, World `Z` = grid `y` (1 fine tile = 1.0 world unit).
   *   Integer tile `(tx, ty)` is centered at `(tx, ty)` spanning `[tx - 0.5, tx + 0.5] x [ty - 0.5, ty + 0.5]`.
   * - Vertical axis: World `Y` = up. `sampleHeight(x, z)` should return the walkable ground or road
   *   surface Y at world `(x, z)` — e.g. `(x, z) => this.sampleOverlayY(x, z, 0.05)` in `ThreeIslandRenderer`.
   *   Resident boots rest at local `y = 0`, so feet contact `sampleHeight(x, z)` directly without floating.
   * - Yaw orientation: `0` faces `+Z` (south), `+PI/2` faces `+X` (east).
   * - Time: `timeSec` is continuous deterministic island simulation time in seconds (`timeMs * 0.001`).
   *   `hour` is the island time of day in `[0, 24)` (`islandHour`).
   */
  update(
    state: GameState,
    timeSec: number,
    sampleHeight: (x: number, z: number) => number,
    hour: number,
    inView?: (x: number, y: number, z: number) => boolean,
    detailedShadows?: boolean,
    street?: StreetFrame | null,
    camera?: THREE.Vector3,
    cullPlanes?: StreetCullPlanes,
  ): void;
  /** Disposes all resident-owned geometries, materials, and instanced buffers (leaves `mats` intact). */
  dispose(): void;
}

const WHITE = new THREE.Color(0xffffff);

function makeInstancedPool(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  capacity: number,
  castShadow: boolean,
  receiveShadow: boolean,
  useInstanceColor: boolean,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (useInstanceColor) {
    // Prime instanceColor buffer once up front so WebGL shaders stay stable across frame updates
    mesh.setColorAt(0, WHITE);
    if (mesh.instanceColor) {
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
  }
  return mesh;
}

interface ResidentArt {
  readonly geos: ResidentGeometryBank;
  /** The same people with a quarter of the triangles, for a few steps further away. */
  readonly rough: ResidentGeometryBank;
  readonly matBank: ReturnType<typeof createResidentMaterials>;
}

/** WebGPU reads the model data directly. Allocate WebGL instance buffers
 * only when that driver takes over, keeping the same people and schedules. */
export function createResidents(mats: PaintedMaterialBank, webgl = true): ResidentCrowd {
  const group = new THREE.Group();
  group.name = "town-residents";

  const geos = createResidentGeometries(), rough = createRoughResidentGeometries();
  const matBank = createResidentMaterials(mats);
  const sim = new ResidentSimulation();
  const streetLife = new StreetLife();
  let agents = sim.agents;

  const art = { geos, rough, matBank };
  let disposed = false;
  let pools = webgl ? createWebGLPools(group, art, streetLife) : undefined;
  return {
    art,
    group,
    get agents() { return agents; },
    enableWebGL() {
      if (!disposed) pools ??= createWebGLPools(group, art, streetLife);
    },
    update(
      state: GameState,
      timeSec: number,
      sampleHeight: (x: number, z: number) => number,
      hour: number,
      inView?: (x: number, y: number, z: number) => boolean,
      detailedShadows = true,
      street?: StreetFrame | null,
      camera?: THREE.Vector3,
      cullPlanes?: StreetCullPlanes,
    ): void {
      if (disposed) return;

      const planned = street ? streetLife.plannedHomes(street) : undefined;
      sim.update(state, timeSec, hour, planned);
      agents = street ? streetLife.update(state, street, timeSec, hour, sim.agents, cullPlanes) : sim.agents;
      if (!group.visible) return;
      pools?.draw(state, agents, sampleHeight, inView, detailedShadows, street, camera);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pools?.dispose();
      group.clear();
      disposeResidentGeometries(geos);
      disposeResidentGeometries(rough);
      disposeResidentMaterials(matBank);
    },
  };
}

function createWebGLPools(group: THREE.Group, {geos, matBank}: ResidentArt, streetLife: StreetLife) {
  // Instanced pools: fixed bounded capacities suitable for iPad Safari
  const legs = makeInstancedPool("residents-legs", geos.leg, matBank.cloth, MAX_RESIDENTS * 2, true, false, true);
  const torsos: THREE.InstancedMesh[] = [];
  for (let i = 0; i < TORSO_STYLE_COUNT; i++) {
    torsos.push(
      makeInstancedPool(`residents-torso-${i}`, geos.torsos[i]!, matBank.cloth, MAX_RESIDENTS, true, true, true),
    );
  }
  const collars = makeInstancedPool("residents-collars", geos.collar, matBank.cloth, MAX_RESIDENTS, false, false, true);
  const sleeves = makeInstancedPool(
    "residents-sleeves",
    geos.sleeve,
    matBank.cloth,
    MAX_RESIDENTS * 2,
    true,
    false,
    true,
  );
  const hands = makeInstancedPool(
    "residents-hands",
    geos.hand,
    matBank.skin,
    MAX_RESIDENTS * 2,
    false,
    false,
    true,
  );
  const heads = makeInstancedPool("residents-heads", geos.head, matBank.skin, MAX_RESIDENTS, true, false, true);
  const hairs: THREE.InstancedMesh[] = [];
  for (let i = 0; i < HAIR_STYLE_COUNT; i++) {
    hairs.push(
      makeInstancedPool(`residents-hair-${i}`, geos.hairs[i]!, matBank.hair, MAX_RESIDENTS, true, false, true),
    );
  }
  const hats: THREE.InstancedMesh[] = [];
  for (let i = 0; i < HAT_STYLE_COUNT; i++) {
    hats.push(
      makeInstancedPool(`residents-hat-${i}`, geos.hats[i]!, matBank.cloth, MAX_RESIDENTS, true, false, true),
    );
  }
  const baskets = makeInstancedPool("residents-baskets", geos.basket, matBank.cloth, MAX_RESIDENTS, true, false, true);
  const sacks = makeInstancedPool("residents-sacks", geos.sack, matBank.cloth, MAX_RESIDENTS, true, false, true);
  const satchels = makeInstancedPool(
    "residents-satchels",
    geos.satchel,
    matBank.cloth,
    MAX_RESIDENTS,
    true,
    false,
    true,
  );
  // Uses shared mats.windowGlow so carried evening lanterns glow warmly in sync with the town's daylight cycle
  const lanterns = makeInstancedPool(
    "residents-lanterns",
    geos.lantern,
    matBank.lanternGlow,
    MAX_RESIDENTS,
    false,
    false,
    false,
  );
  const shadows = makeInstancedPool(
    "residents-shadows",
    geos.shadow,
    matBank.shadow,
    MAX_RESIDENTS,
    false,
    false,
    false,
  );
  shadows.renderOrder = 1;

  const allPools: THREE.InstancedMesh[] = [
    shadows,
    legs,
    ...torsos,
    collars,
    sleeves,
    hands,
    heads,
    ...hairs,
    ...hats,
    baskets,
    sacks,
    satchels,
    lanterns,
  ];
  for (let i = 0; i < allPools.length; i++) {
    group.add(allPools[i]!);
  }

  const casters = allPools.filter(pool => pool.castShadow);

  // Scratch math objects reused every frame (zero heap allocations in update())
  const rootMat = new THREE.Matrix4();
  const shadowMat = new THREE.Matrix4();
  const localMat = new THREE.Matrix4();
  const torsoMat = new THREE.Matrix4();
  const headMat = new THREE.Matrix4();
  const armMat = new THREE.Matrix4();
  const partMat = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const tmpColor = new THREE.Color();
  const pose: ResidentPose = {
    bobY: 0,
    torsoPitch: 0,
    torsoRoll: 0,
    torsoYaw: 0,
    leftLegX: 0,
    rightLegX: 0,
    leftArmX: 0,
    leftArmZ: 0,
    rightArmX: 0,
    rightArmZ: 0,
    headYaw: 0,
    headPitch: 0,
  };

  const composeLocal = (
    tx: number,
    ty: number,
    tz: number,
    rx: number,
    ry: number,
    rz: number,
  ): THREE.Matrix4 => {
    tmpPos.set(tx, ty, tz);
    tmpEuler.set(rx, ry, rz, "YXZ");
    tmpQuat.setFromEuler(tmpEuler);
    tmpScale.set(1, 1, 1);
    return localMat.compose(tmpPos, tmpQuat, tmpScale);
  };

  const pushInstance = (pool: THREE.InstancedMesh, matrix: THREE.Matrix4, colorHex?: number): void => {
    const idx = pool.count++;
    pool.setMatrixAt(idx, matrix);
    if (colorHex !== undefined) {
      tmpColor.setHex(colorHex);
      pool.setColorAt(idx, tmpColor);
    }
  };

  const distant = new DistantWalkers(group);
  return {
    draw(
      state: GameState,
      agents: ResidentCrowd["agents"],
      sampleHeight: (x: number, z: number) => number,
      inView?: (x: number, y: number, z: number) => boolean,
      detailedShadows = true,
      street?: StreetFrame | null,
      camera?: THREE.Vector3,
    ): void {
      // The ground contact discs remain visible at overview scale.
      for (const pool of casters) pool.castShadow = detailedShadows;

      for (let i = 0; i < allPools.length; i++) {
        allPools[i]!.count = 0;
      }

      distant.begin();
      // A dense market may exhaust the detailed rigs before the person in
      // the brass ring. Give that person the first slot, even on a long pan.
      const focused = street ? streetLife.focusIndex : -1;
      // The lower street camera sees along entire avenues. Keep the distant
      // end of the crowd in the single silhouette draw during a tour.
      const detailRangeSq = street?.focus ? 14 ** 2 : 22 ** 2;
      for (let order = focused < 0 ? 0 : -1; order < agents.length; order++) {
        if (order === focused && order >= 0) continue;
        const i = order < 0 ? focused : order;
        const a = agents[i]!;
        if (!a.active || a.activity === "indoors") continue;

        const scheduled = i >= MAX_RESIDENTS;
        const sampledY = sampleHeight(a.x, a.z);
        const groundY = Number.isFinite(sampledY) ? sampledY : LAND_ELEVATION + 0.05;
        // Movement and conversations continue beyond the camera. Only
        // assemble a pose when it or its shadow can enter the picture.
        if (inView && !inView(a.x, groundY, a.z)) continue;
        if (heads.count >= MAX_RESIDENTS || (scheduled && i !== focused && camera &&
            (camera.x-a.x)**2 + (camera.z-a.z)**2 + (camera.y-groundY)**2 > detailRangeSq)) {
          distant.add(a,groundY);
          continue;
        }
        const app = a.appearance;
        const width = app.buildScale * (scheduled ? .58 : 1);

        computeResidentPose(a, pose, state.trader);

        // Ground contact shadow stays anchored to ground plane without stride bounce
        tmpPos.set(a.x, groundY, a.z);
        tmpEuler.set(0, a.yaw, 0, "YXZ");
        tmpQuat.setFromEuler(tmpEuler);
        tmpScale.set(width, 1, width);
        shadowMat.compose(tmpPos, tmpQuat, tmpScale);
        pushInstance(shadows, shadowMat);

        // Root character transform (feet planted at y = 0 in local space)
        tmpScale.set(width, app.heightScale * (scheduled ? .64 : 1), width);
        rootMat.compose(tmpPos, tmpQuat, tmpScale);

        const hipY = RESIDENT_RIG.hipY + pose.bobY;

        // Left & right hip-pivoted booted legs
        composeLocal(-RESIDENT_RIG.hipHalfWidth, hipY, 0, pose.leftLegX, 0, 0);
        partMat.multiplyMatrices(rootMat, localMat);
        pushInstance(legs, partMat, app.legColor);

        composeLocal(RESIDENT_RIG.hipHalfWidth, hipY, 0, pose.rightLegX, 0, 0);
        partMat.multiplyMatrices(rootMat, localMat);
        pushInstance(legs, partMat, app.legColor);

        // Articulated upper torso (leans, sways, and counter-rotates against hip stride)
        composeLocal(0, hipY, 0, pose.torsoPitch, pose.torsoYaw, pose.torsoRoll);
        torsoMat.multiplyMatrices(rootMat, localMat);
        pushInstance(torsos[app.torsoStyle]!, torsoMat, app.garmentColor);

        // Crisp collar / kerchief accent
        composeLocal(0, RESIDENT_RIG.collarY, 0, 0, 0, 0);
        partMat.multiplyMatrices(torsoMat, localMat);
        pushInstance(collars, partMat, app.collarColor);

        // Left sleeve & hand
        composeLocal(-RESIDENT_RIG.shoulderX, RESIDENT_RIG.shoulderY, 0, pose.leftArmX, 0, pose.leftArmZ);
        armMat.multiplyMatrices(torsoMat, localMat);
        pushInstance(sleeves, armMat, app.garmentColor);
        pushInstance(hands, armMat, app.skinColor);

        // Right sleeve & hand
        composeLocal(RESIDENT_RIG.shoulderX, RESIDENT_RIG.shoulderY, 0, pose.rightArmX, 0, pose.rightArmZ);
        armMat.multiplyMatrices(torsoMat, localMat);
        pushInstance(sleeves, armMat, app.garmentColor);
        pushInstance(hands, armMat, app.skinColor);

        // Carried bundle / market basket / satchel / glowing evening lantern
        if (a.prop === "basket") {
          // Pivot at the handle so a full basket hangs below the hand.
          const tilt = -pose.rightArmX * .82;
          composeLocal(.022, RESIDENT_RIG.handOffsetY - .056 * Math.cos(tilt),
            RESIDENT_RIG.handOffsetZ - .056 * Math.sin(tilt), tilt, 0, .14);
          partMat.multiplyMatrices(armMat, localMat);
          pushInstance(baskets, partMat, app.propColor);
        } else if (a.prop === "sack") {
          composeLocal(0.115, 0.165, 0.038, 0.14, 0.18, -0.22);
          partMat.multiplyMatrices(torsoMat, localMat);
          pushInstance(sacks, partMat, app.propColor);
        } else if (a.prop === "satchel") {
          composeLocal(0.032, RESIDENT_RIG.handOffsetY + 0.008, RESIDENT_RIG.handOffsetZ, -pose.rightArmX * 0.5, 0, 0);
          partMat.multiplyMatrices(armMat, localMat);
          pushInstance(satchels, partMat, app.propColor);
        } else if (a.prop === "lantern") {
          composeLocal(0, RESIDENT_RIG.handOffsetY, RESIDENT_RIG.handOffsetZ + 0.014, -pose.rightArmX * 0.85, 0, 0);
          partMat.multiplyMatrices(armMat, localMat);
          pushInstance(lanterns, partMat);
        }

        // Articulated head (independent glance yaw & nod pitch)
        composeLocal(0, RESIDENT_RIG.neckY, RESIDENT_RIG.neckZ, pose.headPitch, pose.headYaw, 0);
        headMat.multiplyMatrices(torsoMat, localMat);
        pushInstance(heads, headMat, app.skinColor);

        // Hair style follows head orientation
        pushInstance(hairs[app.hairStyle]!, headMat, app.hairColor);

        // Optional headgear (straw hat, Hanseatic beret, linen coif, mariner cap)
        if (app.hatStyle !== null) {
          pushInstance(hats[app.hatStyle]!, headMat, app.hatColor);
        }
      }

      distant.end();
      for (let i = 0; i < allPools.length; i++) {
        const pool = allPools[i]!;
        pool.visible = pool.count > 0;
        if (pool.visible) {
          uploadActive(pool.instanceMatrix, pool.count);
          if (pool.instanceColor) {
            uploadActive(pool.instanceColor, pool.count);
          }
        }
      }
    },

    dispose(): void {
      distant.dispose();
      for (const pool of allPools) pool.dispose();
    },
  };
}

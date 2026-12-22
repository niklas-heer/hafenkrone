import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import * as THREE from "three";
import { createServer } from "vite";
import {
  CART_INPUT_FLOATS,
  CART_TRANSFORM_FLOATS,
  CHARACTER_KEY_BASE,
  WALKER_INPUT_FLOATS,
  WALKER_TRANSFORM_FLOATS,
  cartPivots,
  createCharacters,
  linearRgbFromHex,
  packCartRig,
  packRig,
  splitRichGeometryByUndyed,
} from "./characters.mjs";
import { FigureBuffer, packLiveCarts, packLiveWalkers } from "./pack.mjs";

let server, mats, residentsMod, residentsGeo, residentsSim, fleetMod, referenceFleet;

before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  const textures = await server.ssrLoadModule("/src/render/threeTextures.ts");
  residentsMod = await server.ssrLoadModule("/src/render/threeResidents.ts");
  residentsGeo = await server.ssrLoadModule("/src/render/threeResidentsGeo.ts");
  residentsSim = await server.ssrLoadModule("/src/render/threeResidentsSim.ts");
  fleetMod = await server.ssrLoadModule("/src/render/threeFleet.ts");
  mats = textures.createPaintedMaterialBank();
  referenceFleet = new fleetMod.CarrierFleet(mats);
});

after(() => server.close());

const rootMat = new THREE.Matrix4();
const localMat = new THREE.Matrix4();
const torsoMat = new THREE.Matrix4();
const armMat = new THREE.Matrix4();
const partMat = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");

function composeLocal(tx, ty, tz, rx, ry, rz) {
  tmpPos.set(tx, ty, tz);
  tmpEuler.set(rx, ry, rz, "YXZ");
  tmpQuat.setFromEuler(tmpEuler);
  tmpScale.set(1, 1, 1);
  return localMat.compose(tmpPos, tmpQuat, tmpScale);
}

/** Three.js reference for Rust's `pose_walkers`: same inputs, same output layout. */
function composeWalkers(inputs, rig) {
  const [hip, hipHalfWidth, shoulderX, shoulderY, neckY, neckZ, collarY, handY, handZ] = rig;
  const walkers = inputs.length / WALKER_INPUT_FLOATS;
  const out = new Float32Array(walkers * WALKER_TRANSFORM_FLOATS);
  for (let w = 0; w < walkers; w++) {
    const i = w * WALKER_INPUT_FLOATS;
    const o = w * WALKER_TRANSFORM_FLOATS;
    const width = inputs[i + 4];
    const hipY = hip + inputs[i + 6];
    const rightArmX = inputs[i + 14];

    tmpPos.set(inputs[i], inputs[i + 1], inputs[i + 2]);
    tmpEuler.set(0, inputs[i + 3], 0, "YXZ");
    tmpQuat.setFromEuler(tmpEuler);
    tmpScale.set(width, inputs[i + 5], width);
    rootMat.compose(tmpPos, tmpQuat, tmpScale);

    // Left & right hip-pivoted booted legs
    composeLocal(-hipHalfWidth, hipY, 0, inputs[i + 10], 0, 0);
    partMat.multiplyMatrices(rootMat, localMat).toArray(out, o + 0 * 16);
    composeLocal(hipHalfWidth, hipY, 0, inputs[i + 11], 0, 0);
    partMat.multiplyMatrices(rootMat, localMat).toArray(out, o + 1 * 16);

    // Articulated upper torso with collar, arms and head hanging off it
    composeLocal(0, hipY, 0, inputs[i + 7], inputs[i + 9], inputs[i + 8]);
    torsoMat.multiplyMatrices(rootMat, localMat).toArray(out, o + 2 * 16);
    composeLocal(0, collarY, 0, 0, 0, 0);
    partMat.multiplyMatrices(torsoMat, localMat).toArray(out, o + 3 * 16);
    composeLocal(-shoulderX, shoulderY, 0, inputs[i + 12], 0, inputs[i + 13]);
    partMat.multiplyMatrices(torsoMat, localMat).toArray(out, o + 4 * 16);
    composeLocal(shoulderX, shoulderY, 0, rightArmX, 0, inputs[i + 15]);
    armMat.multiplyMatrices(torsoMat, localMat).toArray(out, o + 5 * 16);
    composeLocal(0, neckY, neckZ, inputs[i + 17], inputs[i + 16], 0);
    partMat.multiplyMatrices(torsoMat, localMat).toArray(out, o + 6 * 16);

    // Carried prop: 1 basket, 2 sack, 3 satchel, 4 evening lantern
    let parent = armMat;
    switch (inputs[i + 18]) {
      case 1: {
        const tilt = -rightArmX * 0.82;
        composeLocal(0.022, handY - 0.056 * Math.cos(tilt), handZ - 0.056 * Math.sin(tilt), tilt, 0, 0.14);
        break;
      }
      case 2:
        composeLocal(0.115, 0.165, 0.038, 0.14, 0.18, -0.22);
        parent = torsoMat;
        break;
      case 3:
        composeLocal(0.032, handY + 0.008, handZ, -rightArmX * 0.5, 0, 0);
        break;
      case 4:
        composeLocal(0, handY, handZ + 0.014, -rightArmX * 0.85, 0, 0);
        break;
      default:
        continue;
    }
    partMat.multiplyMatrices(parent, localMat).toArray(out, o + 7 * 16);
  }
  return out;
}

/** Three.js reference for Rust's `pose_carts`, posed by the game's own cart rig. */
function composeCarts(inputs) {
  const { rig } = referenceFleet;
  const carts = inputs.length / CART_INPUT_FLOATS;
  const out = new Float32Array(carts * CART_TRANSFORM_FLOATS);
  const pivots = cartPivots(rig.group);
  const carrierGroup = rig.group.children.filter(child => !child.geometry)[3];
  for (let c = 0; c < carts; c++) {
    const [x, y, z, yaw, scale, time, moving, carrierLift = 0] = inputs.subarray(c * CART_INPUT_FLOATS);
    rig.group.position.set(x, y, z);
    rig.group.scale.setScalar(scale);
    rig.group.rotation.y = yaw;
    carrierGroup.position.y = carrierLift / Math.max(scale, 1e-4);
    rig.animate(time, moving !== 0);
    rig.group.updateMatrixWorld(true);
    pivots.forEach((pivot, part) => pivot.matrixWorld.toArray(out, c * CART_TRANSFORM_FLOATS + part * 16));
  }
  carrierGroup.position.y = 0;
  return out;
}

function makeViewer(withBulk = true) {
  const chunks = new Map();
  const viewer = {
    chunks,
    pose_walkers: composeWalkers,
    pose_carts: composeCarts,
    uploads: 0,
    bulkCalls: 0,
    singleUpdates: 0,
    removes: 0,
    upload_instanced(key, verts, indices, data) {
      assert.ok(key >= CHARACTER_KEY_BASE, `key ${key} must be >= CHARACTER_KEY_BASE`);
      assert.equal(verts.length % 12, 0);
      assert.equal(indices.length % 3, 0);
      assert.equal(data.length % 20, 0);
      chunks.set(key, {
        verts: verts.slice(),
        indices: indices.slice(),
        data: data.slice(),
        count: data.length / 20,
      });
      viewer.uploads++;
    },
    update_instances(key, data) {
      assert.ok(chunks.has(key), `unknown key ${key}`);
      assert.equal(data.length % 20, 0);
      const c = chunks.get(key);
      c.data = data.slice();
      c.count = data.length / 20;
      viewer.singleUpdates++;
    },
    remove_instanced(key) {
      assert.ok(chunks.delete(key));
      viewer.removes++;
    },
  };
  if (withBulk) {
    viewer.update_character_batches = (ranges, poses) => {
      assert.equal(ranges.length % 2, 0);
      assert.equal(poses.length % 20, 0);
      let offset = 0;
      for (let i = 0; i < ranges.length; i += 2) {
        const key = ranges[i];
        const count = ranges[i + 1];
        assert.ok(chunks.has(key), `bulk unknown key ${key}`);
        const c = chunks.get(key);
        c.count = count;
        c.data = poses.slice(offset * 20, (offset + count) * 20);
        offset += count;
      }
      assert.equal(offset * 20, poses.length);
      viewer.bulkCalls++;
    };
  }
  return viewer;
}

test("splitRichGeometryByUndyed preserves every triangle and separates dyed cloth from undyed trim", () => {
  const crowd = residentsMod.createResidents(mats);
  try {
    const namesWithUndyed = [
      "residents-legs",
      "residents-torso-0",
      "residents-torso-1",
      "residents-torso-2",
      "residents-torso-3",
      "residents-sleeves",
      "residents-hat-0",
      "residents-hat-1",
      "residents-hat-3",
      "residents-baskets",
      "residents-satchels",
    ];
    for (const name of namesWithUndyed) {
      const mesh = crowd.group.getObjectByName(name);
      assert.ok(mesh, `missing ${name}`);
      const totalTris = (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
      const split = splitRichGeometryByUndyed(mesh, () => 0);
      assert.ok(split.dyed && split.undyed, `${name} should split into dyed and undyed sub-meshes`);
      assert.equal(
        (split.dyed.indices.length + split.undyed.indices.length) / 3,
        totalTris,
        `${name} triangle count mismatch`,
      );
      for (const sub of [split.dyed, split.undyed]) {
        const vCount = sub.verts.length / 12;
        for (const idx of sub.indices) assert.ok(idx < vCount);
        for (let i = 0; i < sub.verts.length; i += 12) {
          for (let k = 0; k < 11; k++) assert.ok(Number.isFinite(sub.verts[i + k]));
        }
      }
    }

    // Lantern glass vertices get emissive mask = 100 while dark metal cap/base stay 0 even at midday.
    const lantern = crowd.group.getObjectByName("residents-lanterns");
    mats.windowGlow.emissiveIntensity = 0;
    const lanternSplit = splitRichGeometryByUndyed(lantern, () => 0, { emissiveGlass: true });
    assert.ok(lanternSplit.dyed);
    const u32 = new Uint32Array(
      lanternSplit.dyed.verts.buffer,
      lanternSplit.dyed.verts.byteOffset,
      lanternSplit.dyed.verts.length,
    );
    let emissiveVerts = 0;
    let darkVerts = 0;
    for (let i = 0; i < u32.length; i += 12) {
      const e = (u32[i + 11] >>> 16) & 0xff;
      if (e === 100) emissiveVerts++;
      else if (e === 0 || e >= 230) darkVerts++;
      else assert.fail(`unexpected lantern emissive byte ${e}`);
    }
    assert.ok(emissiveVerts > 0 && darkVerts > 0, "lantern should separate emissive glass from dark frame");
  } finally {
    crowd.dispose();
  }
});

test("near walkers match Three.js resident transforms, dyed tints and undyed trim across all styles", () => {
  const crowd = residentsMod.createResidents(mats);
  const viewer = makeViewer(true);
  const chars = createCharacters(viewer, () => 0, {
    computeResidentPose: residentsSim.computeResidentPose,
    rig: residentsGeo.RESIDENT_RIG,
  });

  try {
    const props = ["none", "basket", "sack", "satchel", "lantern"];
    const agents = [];
    for (let i = 0; i < 8; i++) {
      const a = residentsSim.ResidentSimulation.createBlankAgent(i);
      a.active = true;
      a.activity = i % 2 === 0 ? "walking" : "dwelling";
      a.gesture = i === 1 ? "chat" : i === 3 ? "cheer" : i === 5 ? "browse" : "none";
      a.x = 10 + (i % 4) * 1.4;
      a.z = 10 + Math.floor(i / 4) * 1.4;
      a.yaw = i * 0.7;
      a.speed = a.activity === "walking" ? 1.4 : 0;
      a.baseSpeed = 1.4;
      a.gaitPhase = 0.6 + i * 0.9;
      a.idleTime = 2.5 + i * 0.4;
      a.headYaw = (i - 3.5) * 0.12;
      a.headPitch = 0.05;
      a.prop = props[i % props.length];
      a.appearance = {
        ...residentsGeo.generateResidentAppearance(100 + i * 17, (i % 3) + 1),
        torsoStyle: i % 4,
        hairStyle: i % 5,
        hatStyle: i < 4 ? i : null,
      };
      agents.push(a);
    }

    const r = {
      crowd,
      pedestrians: agents,
      camera: { position: new THREE.Vector3(12, 5, 18) },
      walkingHeight: () => 0.45,
    };
    const walkers = new FigureBuffer(32);

    chars.begin(r);
    packLiveWalkers(r, walkers, null, chars);
    const stats = chars.commit();

    assert.equal(stats.walkers, 8);
    assert.equal(walkers.count, 0, "all near walkers should render via detailed rigs without duplicates");
    assert.ok(stats.draws >= 18, `expected multi-part resident batches, got ${stats.draws}`);
    assert.ok(stats.uploadBytes > 0);

    // Every uploaded matrix and linear tint must be finite, and undyed trim batches must use white (1,1,1) tint.
    let undyedChecked = 0;
    for (const chunk of viewer.chunks.values()) {
      assert.ok(chunk.count > 0);
      for (let i = 0; i < chunk.data.length; i++) {
        assert.ok(Number.isFinite(chunk.data[i]));
      }
      // Verify at least one chunk carries white tint (1,1,1) for undyed trim / lantern.
      if (chunk.data[16] === 1 && chunk.data[17] === 1 && chunk.data[18] === 1) {
        undyedChecked++;
      }
    }
    assert.ok(undyedChecked >= 4, `expected undyed trim batches with white tint, got ${undyedChecked}`);

    // Moving camera far away (overview distance 56) clears every detailed batch cleanly and switches to FigureBuffer.
    r.camera.position.set(12, 49, 45);
    walkers.reset();
    chars.begin(r);
    packLiveWalkers(r, walkers, null, chars);
    const far1 = chars.commit();
    assert.equal(far1.walkers, 0);
    assert.equal(far1.uploadBytes, 0);
    assert.equal(walkers.count, 8);
    assert.equal(viewer.bulkCalls, 1, "transition to overview should clear batches in one bulk call");
    for (const chunk of viewer.chunks.values()) {
      assert.equal(chunk.count, 0);
    }

    // Second overview frame makes zero Wasm calls.
    walkers.reset();
    chars.begin(r);
    packLiveWalkers(r, walkers, null, chars);
    const far2 = chars.commit();
    assert.equal(far2.walkers, 0);
    assert.equal(far2.uploadBytes, 0);
    assert.equal(viewer.bulkCalls, 1);

    chars.dispose();
    assert.equal(viewer.chunks.size, 0);
  } finally {
    crowd.dispose();
  }
});

test("near carts reuse CarrierFleet rig across cargo types and match Three.js matrices", () => {
  const fleet = new fleetMod.CarrierFleet(mats);
  const viewer = makeViewer(true);
  const chars = createCharacters(viewer, () => 0);

  const goods = [null, "wood", "fish", "wool", "cloth", "tools", "grain", "flour", "bread", "ore", "apples", "cider"];
  const streetCarts = [];
  const carrierEntries = new Map();
  for (let i = 0; i < goods.length; i++) {
    const id = i + 1;
    streetCarts.push({ id, cargo: goods[i], stationary: i % 3 === 0, arrived: false });
    carrierEntries.set(id, {
      displayX: 10 + (i % 4) * 2,
      displayZ: 10 + Math.floor(i / 4) * 2,
      displayYaw: (i % 4) * (Math.PI / 2),
      moveElapsed: 1.5 + i * 0.4,
    });
  }
  // Add one distant cart beyond detail range
  streetCarts.push({ id: 99, cargo: "wool", stationary: false, arrived: false });
  carrierEntries.set(99, { displayX: 80, displayZ: 80, displayYaw: 0, moveElapsed: 2 });

  const r = {
    fleet,
    street: { cartFraction: 0.5, carts: streetCarts },
    carrierEntries,
    camera: { position: new THREE.Vector3(12, 12, 20) },
    sampleOverlayY: () => 0.5,
  };
  const carts = new FigureBuffer(16);

  chars.begin(r);
  packLiveCarts(r, { carts: [] }, 0, carts, new Map(), chars);
  const stats = chars.commit();

  assert.equal(stats.carts, goods.length);
  assert.equal(carts.count, 1, "only the distant cart should fall back to FigureBuffer");
  assert.ok(stats.draws >= 15, `expected chassis, wheels, pusher and all 11 cargo batches, got ${stats.draws}`);

  // Verify the second frame updates via bulk call (not re-uploading geometry) and produces identical world matrices to CarrierFleet.
  const uploadsBefore = viewer.uploads;
  chars.begin(r);
  carts.reset();
  packLiveCarts(r, { carts: [] }, 0, carts, new Map(), chars);
  const stats2 = chars.commit();
  assert.equal(viewer.uploads, uploadsBefore);
  assert.equal(viewer.bulkCalls, 1);
  assert.equal(stats2.carts, goods.length);

  // Compare total instance count against CarrierFleet directly for the exact same 12 near carts.
  fleet.begin(goods.length);
  for (let i = 0; i < goods.length; i++) {
    const c = streetCarts[i];
    const e = carrierEntries.get(c.id);
    const yaw = e.displayYaw;
    fleet.add(
      e.displayX + Math.sin(yaw) * 0.075,
      0.5,
      e.displayZ + Math.cos(yaw) * 0.075,
      yaw,
      c.cargo,
      e.moveElapsed,
      0.78,
      !c.stationary,
    );
  }
  let threeInstances = 0;
  for (const child of fleet.group.children) threeInstances += child.count;
  assert.equal(stats2.instances, threeInstances, "wgpu near cart slot count must match CarrierFleet exactly");

  // Both sides number their batches in `batchDefs` order. Every mesh must sit exactly where the fleet puts it.
  fleet.group.children.forEach((mesh, b) => {
    const chunk = viewer.chunks.get(CHARACTER_KEY_BASE + b);
    assert.equal(chunk?.count ?? 0, mesh.count);
    for (let i = 0; i < mesh.count; i++) {
      assert.deepEqual(chunk.data.slice(i * 20, i * 20 + 16), mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16));
      assert.deepEqual([...chunk.data.slice(i * 20 + 16, i * 20 + 20)], [1, 1, 1, 0]);
    }
  });

  // Verify fallback path when viewer lacks update_character_batches.
  const legacyViewer = makeViewer(false);
  const legacyChars = createCharacters(legacyViewer, () => 0);
  legacyChars.begin(r);
  packLiveCarts(r, { carts: [] }, 0, new FigureBuffer(16), new Map(), legacyChars);
  legacyChars.commit();
  legacyChars.begin(r);
  packLiveCarts(r, { carts: [] }, 0, new FigureBuffer(16), new Map(), legacyChars);
  legacyChars.commit();
  assert.ok(legacyViewer.singleUpdates > 0);

  chars.dispose();
  legacyChars.dispose();
});

// Solves real agents across speeds, gestures, props and idle times into `pose_walkers` rows.
function poseRows() {
  const rows = [];
  const pose = {};
  const props = ["none", "basket", "sack", "satchel", "lantern"];
  let slot = 0;
  for (const gesture of ["none", "chat", "browse", "cheer"]) {
    for (const speed of [0, 0.5, 1.4]) {
      for (let prop = 0; prop < props.length; prop++) {
        const a = residentsSim.ResidentSimulation.createBlankAgent(slot);
        Object.assign(a, {
          gesture, speed, baseSpeed: 1.4, prop: props[prop],
          gaitPhase: slot * 1.37, idleTime: 400 + slot * 0.61,
          headYaw: Math.sin(slot) * 0.7, headPitch: Math.cos(slot) * 0.2,
        });
        residentsSim.computeResidentPose(a, pose);
        rows.push(
          slot * 1.9, 0.4 + (slot % 5) * 0.3, 113 - slot * 1.7, slot * 0.83 - 20,
          0.58 + (slot % 7) * 0.08, 0.64 + (slot % 4) * 0.13,
          pose.bobY, pose.torsoPitch, pose.torsoRoll, pose.torsoYaw, pose.leftLegX, pose.rightLegX,
          pose.leftArmX, pose.leftArmZ, pose.rightArmX, pose.rightArmZ, pose.headYaw, pose.headPitch, prop,
        );
        slot++;
      }
    }
  }
  return Float64Array.from(rows);
}

test("one pose batch per frame drives every walker matrix", () => {
  const crowd = residentsMod.createResidents(mats, false);
  assert.equal(crowd.group.children.length, 0);
  const options = { computeResidentPose: residentsSim.computeResidentPose, rig: residentsGeo.RESIDENT_RIG };
  const roomyViewer = makeViewer(true);
  const growingViewer = makeViewer(true);
  const calls = [];
  growingViewer.pose_walkers = (inputs, rig) => {
    calls.push(inputs.length / WALKER_INPUT_FLOATS);
    return composeWalkers(inputs, rig);
  };
  const runs = [
    createCharacters(roomyViewer, () => 0, { ...options, maxWalkers: 64 }),
    createCharacters(growingViewer, () => 0, { ...options, maxWalkers: 8 }),
  ];
  try {
    const frame = (chars, walkers) => {
      chars.begin({ crowd });
      // Past `maxWalkers`, so input rows and part batches both have to grow.
      for (let i = 0; i < walkers; i++) {
        const a = residentsSim.ResidentSimulation.createBlankAgent(i);
        Object.assign(a, { x: i, z: -i, yaw: i, prop: ["none", "basket", "sack", "satchel", "lantern"][i % 5] });
        a.appearance = residentsGeo.generateResidentAppearance(i * 31, 1 + (i % 3));
        assert.ok(chars.addWalker(a, 0.5, i % 4 === 0));
      }
      return chars.commit();
    };
    for (const walkers of [40, 3]) {
      for (const chars of runs) assert.equal(frame(chars, walkers).walkers, walkers);
      assert.deepEqual([...growingViewer.chunks], [...roomyViewer.chunks]);
    }
    for (const chars of runs) frame(chars, 0);
    assert.deepEqual(calls, [40, 3], "one call per frame with near walkers, none without");

    // Every part stays at its own walker, not a neighbour's.
    const rows = poseRows();
    const transforms = composeWalkers(rows, packRig(residentsGeo.RESIDENT_RIG));
    assert.equal(transforms.length / WALKER_TRANSFORM_FLOATS, rows.length / WALKER_INPUT_FLOATS);
    for (let w = 0; w < rows.length / WALKER_INPUT_FLOATS; w++) {
      for (let part = 0; part < 7; part++) {
        const at = w * WALKER_TRANSFORM_FLOATS + part * 16 + 12;
        const dx = transforms[at] - rows[w * WALKER_INPUT_FLOATS];
        const dz = transforms[at + 2] - rows[w * WALKER_INPUT_FLOATS + 2];
        assert.ok(Math.hypot(dx, dz) < 0.3, `walker ${w} part ${part} left its body`);
      }
    }
  } finally {
    for (const chars of runs) chars.dispose();
    crowd.dispose();
  }
});

test("a Wasm build without the pose methods leaves everyone to the compact figures", () => {
  const crowd = residentsMod.createResidents(mats);
  const viewer = makeViewer(true);
  delete viewer.pose_walkers;
  delete viewer.pose_carts;
  const chars = createCharacters(viewer, () => 0, { computeResidentPose: residentsSim.computeResidentPose });
  try {
    chars.begin({ crowd, fleet: referenceFleet });
    assert.equal(chars.canAddWalker(), false);
    assert.equal(chars.canAddCart(), false);
    assert.equal(chars.commit().draws, 0);
    assert.equal(viewer.chunks.size, 0);
  } finally {
    chars.dispose();
    crowd.dispose();
  }
});

test("clothing colours convert to linear exactly like Three.js", () => {
  const color = new THREE.Color();
  for (let c = 0; c < 256; c++) {
    const hex = (c << 16) | ((255 - c) << 8) | ((c * 7) & 255);
    assert.deepEqual(linearRgbFromHex(hex), color.setHex(hex).toArray());
  }
});

// Moving and resting carts across headings, scales and long play sessions.
function cartRows() {
  const rows = [];
  for (let i = 0; i < 60; i++) {
    const time = i < 40 ? i * 0.37 : 5000 + i * 13.7;
    const carrierLift = ((i % 7) - 3) * 0.024;
    rows.push(i * 1.9, 0.4 + (i % 5) * 0.3, 113 - i * 1.7, i * 0.83 - 20, i % 3 ? 0.78 : 1, time, i % 2, carrierLift);
  }
  return Float64Array.from(rows);
}

async function loadWasm(t, method) {
  const pkg = process.env.HAFENKRONE_RENDERER_PKG
    ? pathToFileURL(`${process.env.HAFENKRONE_RENDERER_PKG}/`)
    : new URL("../../../.lab/renderer/pkg/", import.meta.url);
  const glue = new URL("renderer_webgpu.js", pkg);
  const wasm = existsSync(glue) ? await import(glue.href) : {};
  if (!wasm[method] || !wasm.Viewer.prototype[method]) {
    t.skip("rebuild first: node tools/build-renderer.mjs");
    return null;
  }
  wasm.initSync({ module: readFileSync(new URL("renderer_webgpu_bg.wasm", pkg)) });
  return wasm;
}

function assertTransformsMatch(t, actual, expected, stride) {
  assert.ok(actual instanceof Float32Array);
  assert.equal(actual.length, expected.length);
  let worst = 0;
  for (let i = 0; i < expected.length; i++) {
    const error = Math.abs(actual[i] - expected[i]);
    assert.ok(error <= 1e-5, `row ${Math.floor(i / stride)} float ${i % stride}: ${actual[i]} != ${expected[i]}`);
    worst = Math.max(worst, error);
  }
  t.diagnostic(`${expected.length / stride} rows, largest difference ${worst}`);
}

test("real Wasm pose_walkers matches the Three.js matrices", async t => {
  const wasm = await loadWasm(t, "pose_walkers");
  if (!wasm) return;
  const rig = packRig(residentsGeo.RESIDENT_RIG);
  const rows = poseRows();
  assertTransformsMatch(t, wasm.pose_walkers(rows, rig), composeWalkers(rows, rig), WALKER_TRANSFORM_FLOATS);
  assert.equal(wasm.pose_walkers(new Float64Array(0), rig).length, 0);
  assert.throws(() => wasm.pose_walkers(rows.subarray(1), rig), /invalid walker pose stride/);
  assert.throws(() => wasm.pose_walkers(rows, rig.subarray(1)), /invalid walker rig/);
});

test("real Wasm pose_carts matches the game's Three.js cart rig", async t => {
  const wasm = await loadWasm(t, "pose_carts");
  if (!wasm) return;
  const rig = packCartRig(referenceFleet.rig);
  const rows = cartRows();
  assertTransformsMatch(t, wasm.pose_carts(rows, rig), composeCarts(rows), CART_TRANSFORM_FLOATS);
  assert.equal(wasm.pose_carts(new Float64Array(0), rig).length, 0);
  assert.throws(() => wasm.pose_carts(rows.subarray(1), rig), /invalid cart pose stride/);
  assert.throws(() => wasm.pose_carts(rows, rig.subarray(1)), /invalid cart rig/);
});

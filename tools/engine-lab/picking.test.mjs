import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { createServer } from "vite";
import { BEACON_PICK_KEY, createBuildingPicker, extractPickGeometry } from "./picking.mjs";

/**
 * Faithful JS test harness implementing the exact Rust `Viewer` picking contract
 * (`pick_clear`, `pick_remove`, `pick_upsert`, `pick_building`, `pick_stats`)
 * so we can test real Three.js building models, construction sites, Kontor beacon,
 * edits, reloads, and touch viewports end-to-end without requiring a WebGPU device.
 */
function createMockRustViewer() {
  const targets = new Map();
  let queries = 0;
  let hits = 0;
  let upserts = 0;
  let removes = 0;
  let clears = 0;

  function intersectTri(ox, oy, oz, dx, dy, dz, ax, ay, az, bx, by, bz, cx, cy, cz, doubleSided, bestT) {
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (doubleSided) {
      if (Math.abs(det) <= 1e-12) return null;
      const inv = 1 / det;
      const tx = ox - ax, ty = oy - ay, tz = oz - az;
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < 0 || u > 1) return null;
      const qx = ty * e1z - tz * e1y;
      const qy = tz * e1x - tx * e1z;
      const qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < 0 || u + v > 1) return null;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      return t >= 0 && t < bestT ? t : null;
    }
    if (det <= 1e-12) return null;
    const tx = ox - ax, ty = oy - ay, tz = oz - az;
    const u = tx * px + ty * py + tz * pz;
    if (u < 0 || u > det) return null;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const v = dx * qx + dy * qy + dz * qz;
    if (v < 0 || u + v > det) return null;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    return t >= 0 && t < bestT ? t : null;
  }

  function mulMat4Point(m, x, y, z) {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    const inv = 1 / w;
    return [
      (m[0] * x + m[4] * y + m[8] * z + m[12]) * inv,
      (m[1] * x + m[5] * y + m[9] * z + m[13]) * inv,
      (m[2] * x + m[6] * y + m[10] * z + m[14]) * inv,
    ];
  }

  return {
    targets,
    counters: () => ({ upserts, removes, clears, queries, hits }),
    pick_clear() {
      clears++;
      targets.clear();
    },
    pick_remove(key) {
      removes++;
      targets.delete(key);
    },
    pick_upsert(key, buildingId, positions, indices, frontIndexCount) {
      upserts++;
      assert.equal(positions.length % 3, 0);
      assert.equal(indices.length % 3, 0);
      assert.equal(frontIndexCount % 3, 0);
      assert.ok(frontIndexCount <= indices.length);
      const vertCount = positions.length / 3;
      for (let i = 0; i < indices.length; i++) {
        assert.ok(indices[i] < vertCount, `index ${indices[i]} out of bounds (${vertCount})`);
      }
      targets.set(key, {
        buildingId,
        positions: positions.slice(),
        indices: indices.slice(),
        frontIndexCount,
      });
    },
    pick_building(ndcX, ndcY, projInv, camWorld) {
      queries++;
      const ox = camWorld[12], oy = camWorld[13], oz = camWorld[14];
      const v = mulMat4Point(projInv, ndcX, ndcY, 0.5);
      const w = mulMat4Point(camWorld, v[0], v[1], v[2]);
      let dx = w[0] - ox, dy = w[1] - oy, dz = w[2] - oz;
      const len = Math.hypot(dx, dy, dz);
      if (!Number.isFinite(len) || len < 1e-12) return undefined;
      dx /= len; dy /= len; dz /= len;

      let bestT = Infinity;
      let bestId = undefined;
      for (const target of targets.values()) {
        const { positions: p, indices: idx, frontIndexCount: front, buildingId } = target;
        for (let i = 0; i < idx.length; i += 3) {
          const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
          const t = intersectTri(
            ox, oy, oz, dx, dy, dz,
            p[a], p[a + 1], p[a + 2],
            p[b], p[b + 1], p[b + 2],
            p[c], p[c + 1], p[c + 2],
            i >= front,
            bestT,
          );
          if (t !== null) {
            bestT = t;
            bestId = buildingId;
          }
        }
      }
      if (bestId !== undefined) hits++;
      return bestId;
    },
    pick_stats() {
      let tris = 0;
      for (const t of targets.values()) tris += t.indices.length / 3;
      return [targets.size, tris, targets.size ? 1 : 0, queries, hits, targets.size ? 1 : 0];
    },
  };
}

/** Reference Three.js Raycaster picking matching ThreeIslandRenderer.screenToBuildingId. */
function threeRaycasterPick(r, clientX, clientY, viewportW, viewportH, cam) {
  if (viewportW <= 0 || viewportH <= 0) return null;
  r.syncCamera(cam);
  const aspect = Math.max(0.1, viewportW / Math.max(1, viewportH));
  if (Math.abs(r.camera.aspect - aspect) > 1e-4) {
    r.camera.aspect = aspect;
    r.camera.updateProjectionMatrix();
  }
  const raycaster = new THREE.Raycaster();
  raycaster.layers.enable(1);
  raycaster.setFromCamera(
    new THREE.Vector2((clientX / viewportW) * 2 - 1, -(clientY / viewportH) * 2 + 1),
    r.camera,
  );
  const candidates = [];
  const restored = [];
  for (const entry of r.buildingEntries.values()) {
    const g = entry.model.group;
    if (!g.visible) {
      restored.push({ obj: g, prev: g.visible });
      g.visible = true;
    }
    g.updateMatrixWorld(true);
    candidates.push(g);
  }
  if (r.kontorBeacon) {
    r.kontorBeacon.wrapper.updateMatrixWorld(true);
    candidates.push(r.kontorBeacon.wrapper);
  }
  let picked = null;
  if (candidates.length > 0) {
    const hits = raycaster.intersectObjects(candidates, true);
    for (const hit of hits) {
      const obj = hit.object;
      if (!obj.visible || obj.userData?.ignorePick) continue;
      let cur = obj;
      while (cur) {
        if (typeof cur.userData?.buildingId === "number") {
          picked = cur.userData.buildingId;
          break;
        }
        cur = cur.parent;
      }
      if (picked !== null) break;
    }
  }
  for (const item of restored) item.obj.visible = item.prev;
  return picked;
}

function projectToScreen(camera, point, w, h) {
  const ndc = point.clone().project(camera);
  return { x: ((ndc.x + 1) * 0.5) * w, y: ((1 - ndc.y) * 0.5) * h };
}

function makeHostRenderer(entries = new Map(), kontorBeacon = null) {
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.35, 920);
  const r = {
    camera,
    buildingEntries: entries,
    kontorBeacon,
    terrainRig: { id: "island-1" },
    syncCamera(cam) {
      const horiz = Math.cos(cam.pitch) * cam.distance;
      const vert = Math.sin(cam.pitch) * cam.distance;
      camera.position.set(
        cam.targetX + Math.sin(cam.yaw) * horiz,
        0.5 + vert,
        cam.targetZ + Math.cos(cam.yaw) * horiz,
      );
      camera.lookAt(cam.targetX, 0.9, cam.targetZ);
      camera.updateMatrixWorld();
    },
  };
  return r;
}

let server, models, industries, batch, mats;
before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  models = await server.ssrLoadModule("/src/render/threeModels.ts");
  industries = await server.ssrLoadModule("/src/render/threeIndustries.ts");
  batch = await server.ssrLoadModule("/src/render/threeBatch.ts");
  const { createPaintedMaterialBank } = await server.ssrLoadModule("/src/render/threeTextures.ts");
  mats = createPaintedMaterialBank();
});
after(() => server.close());

test("extractPickGeometry honors visibility, ignorePick, layers, sides, drawRange and mirrored scales", () => {
  const root = new THREE.Group();
  root.visible = false; // Hidden root (e.g. mergedTown) must still be pickable.

  const frontMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ side: THREE.FrontSide }));
  frontMesh.layers.set(1); // Batched building source layer 1 must be included.
  root.add(frontMesh);

  const hiddenChild = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  hiddenChild.visible = false;
  root.add(hiddenChild);

  const ignored = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  ignored.userData.ignorePick = true;
  root.add(ignored);

  const layer2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  layer2.layers.set(2);
  root.add(layer2);

  const doubleMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
  );
  root.add(doubleMesh);

  const mirrored = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ side: THREE.FrontSide }),
  );
  mirrored.scale.x = -1;
  root.add(mirrored);

  const extracted = extractPickGeometry(root);
  // Box = 12 front tris (36 indices), mirrored Plane = 2 front tris (6 indices) -> 42 front indices.
  // doubleMesh Plane = 2 double tris (6 indices).
  assert.equal(extracted.frontIndexCount, 42);
  assert.equal(extracted.indices.length, 48);

  // Verify mirrored FrontSide plane is still hit from +Z (same as Three.js Mesh.raycast).
  const viewer = createMockRustViewer();
  const soloRoot = new THREE.Group();
  const mirrorPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({ side: THREE.FrontSide }),
  );
  mirrorPlane.scale.x = -1;
  soloRoot.add(mirrorPlane);
  const g = extractPickGeometry(soloRoot);
  viewer.pick_upsert(1, 99, g.positions, g.indices, g.frontIndexCount);
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  cam.position.set(0, 0, 5);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  assert.equal(
    viewer.pick_building(0, 0, new Float32Array(cam.projectionMatrixInverse.elements), new Float32Array(cam.matrixWorld.elements)),
    99,
  );
});

test("matches Three Raycaster across real Kontor, houses, windmill, beacon, edits, construction, reload and touch viewports", () => {
  const viewer = createMockRustViewer();
  const picker = createBuildingPicker(viewer);
  const entries = new Map();

  const kontor = models.buildBuilding3D("kontor", 1, mats, 1);
  batch.batchArchitecture(kontor, { splitDetail: true });
  kontor.group.position.set(0, 0.35, 0);
  kontor.group.userData.buildingId = 1;
  kontor.group.visible = false; // Simulates mergedTown hiding source group.
  entries.set(1, { model: kontor, isSite: false, cx: 0, cz: 0, groundY: 0.35, boundRadius: 5 });

  const house = models.buildBuilding3D("house", 2, mats, 2);
  batch.batchArchitecture(house, { splitDetail: true });
  house.group.position.set(4, 0.5, -1);
  house.group.userData.buildingId = 2;
  entries.set(2, { model: house, isSite: false, cx: 4, cz: -1, groundY: 0.5, boundRadius: 4 });

  const site = models.buildConstructionSite3D(mats, 2);
  site.setProgress(25);
  site.group.position.set(-4, 0.5, 0.5);
  site.group.userData.buildingId = 3;
  entries.set(3, {
    model: { group: site.group, animate: site.animate },
    setProgress: site.setProgress,
    isSite: true,
    cx: -4,
    cz: 0.5,
    groundY: 0.5,
    boundRadius: 4,
  });

  // Kontor coastal lighthouse beacon extension (with ignorePick volumetric cones).
  const beaconModel = models.buildBeacon3D(mats);
  batch.batchArchitecture(beaconModel);
  const beaconWrapper = new THREE.Group();
  beaconWrapper.userData.buildingId = 1;
  beaconWrapper.position.set(0, 0.35, 0);
  beaconModel.group.position.set(-1.5, 0, 5.0);
  beaconWrapper.add(beaconModel.group);

  const r = makeHostRenderer(entries, { key: "1:0,0", wrapper: beaconWrapper });
  const cam = { targetX: 0, targetZ: 0.5, distance: 16, yaw: 0.35, pitch: 0.62 };

  // 1. Parity grid on desktop landscape (1280x720) AND iPad portrait touch (820x1180).
  for (const [vw, vh] of [[1280, 720], [820, 1180]]) {
    let hitCount = 0;
    for (let gy = 1; gy <= 9; gy++) {
      for (let gx = 1; gx <= 9; gx++) {
        const sx = (gx / 10) * vw;
        const sy = (gy / 10) * vh;
        const expected = threeRaycasterPick(r, sx, sy, vw, vh, cam);
        const actual = picker.screenToBuildingId(r, sx, sy, vw, vh, cam);
        assert.equal(actual, expected, `parity mismatch at (${sx.toFixed(1)}, ${sy.toFixed(1)}) on ${vw}x${vh}`);
        if (actual !== null) hitCount++;
      }
    }
    assert.ok(hitCount > 0, `expected building hits on ${vw}x${vh}`);
  }

  // Steady-state repeated picks must not re-upload any geometry.
  const uploadsAfterInitial = viewer.counters().upserts;
  assert.equal(uploadsAfterInitial, 4, "3 buildings + 1 beacon uploaded once");
  picker.screenToBuildingId(r, 640, 360, 1280, 720, cam);
  assert.equal(viewer.counters().upserts, uploadsAfterInitial, "steady-state pick uploads nothing");

  // 2. Beacon lighthouse tower picks as Kontor (id 1); volumetric cones do not intercept.
  r.syncCamera(cam);
  r.camera.aspect = 1280 / 720;
  r.camera.updateProjectionMatrix();
  const beaconPt = projectToScreen(r.camera, new THREE.Vector3(-1.5, 2.2, 5.0), 1280, 720);
  assert.equal(picker.screenToBuildingId(r, beaconPt.x, beaconPt.y, 1280, 720, cam), 1);

  // Removing beacon removes only BEACON_PICK_KEY while Kontor stays pickable.
  r.kontorBeacon = null;
  assert.equal(picker.screenToBuildingId(r, beaconPt.x, beaconPt.y, 1280, 720, cam), null);
  assert.ok(!viewer.targets.has(BEACON_PICK_KEY));
  const kontorRoof = projectToScreen(r.camera, new THREE.Vector3(0, 1.9, 0), 1280, 720);
  assert.equal(picker.screenToBuildingId(r, kontorRoof.x, kontorRoof.y, 1280, 720, cam), 1);

  // 3. Construction progress scales scaffolding up and re-uploads ONLY the site.
  const uploadsBeforeProgress = viewer.counters().upserts;
  const ridgeHigh = projectToScreen(r.camera, new THREE.Vector3(-4, 2.22, 0.5), 1280, 720);
  assert.equal(picker.screenToBuildingId(r, ridgeHigh.x, ridgeHigh.y, 1280, 720, cam), null, "ridge not built at 25%");
  site.setProgress(98);
  assert.equal(
    picker.screenToBuildingId(r, ridgeHigh.x, ridgeHigh.y, 1280, 720, cam),
    threeRaycasterPick(r, ridgeHigh.x, ridgeHigh.y, 1280, 720, cam),
  );
  assert.equal(viewer.counters().upserts, uploadsBeforeProgress + 1, "only construction site re-uploaded");

  // 4. Construction finishes -> replaced with real windmill model.
  const windmill = industries.buildIndustry3D("windmill", mats, 3);
  batch.batchArchitecture(windmill, { splitDetail: true });
  windmill.group.position.set(-4, 0.5, 0.5);
  windmill.group.userData.buildingId = 3;
  entries.set(3, { model: windmill, isSite: false, cx: -4, cz: 0.5, groundY: 0.5, boundRadius: 5 });
  const millTop = projectToScreen(r.camera, new THREE.Vector3(-4, 2.2, 0.5), 1280, 720);
  assert.equal(
    picker.screenToBuildingId(r, millTop.x, millTop.y, 1280, 720, cam),
    threeRaycasterPick(r, millTop.x, millTop.y, 1280, 720, cam),
  );
  assert.equal(picker.screenToBuildingId(r, millTop.x, millTop.y, 1280, 720, cam), 3);

  // 5. Rotating a building in-place triggers incremental update for that building only.
  const uploadsBeforeRotate = viewer.counters().upserts;
  house.group.rotation.y += Math.PI / 2;
  const housePt = projectToScreen(r.camera, new THREE.Vector3(4, 1.2, -1), 1280, 720);
  assert.equal(picker.screenToBuildingId(r, housePt.x, housePt.y, 1280, 720, cam), 2);
  assert.equal(viewer.counters().upserts, uploadsBeforeRotate + 1, "only rotated house re-uploaded");

  // 6. Demolishing removes the target immediately.
  entries.delete(2);
  assert.equal(picker.screenToBuildingId(r, housePt.x, housePt.y, 1280, 720, cam), null);
  assert.ok(!viewer.targets.has(2));

  // 7. Island reload clears stale geometry via onFrame and rebuilds cleanly.
  const clearsBeforeReload = viewer.counters().clears;
  const freshEntries = new Map();
  const freshHouse = models.buildBuilding3D("house", 1, mats, 9);
  batch.batchArchitecture(freshHouse, { splitDetail: true });
  freshHouse.group.position.set(0, 0.5, 0);
  freshHouse.group.userData.buildingId = 9;
  freshEntries.set(9, { model: freshHouse, isSite: false, cx: 0, cz: 0, groundY: 0.5, boundRadius: 4 });
  r.terrainRig = { id: "island-2" };
  r.buildingEntries = freshEntries;
  picker.onFrame(r);
  assert.equal(viewer.counters().clears, clearsBeforeReload + 1, "onFrame clears stale island targets");
  assert.equal(viewer.targets.size, 0);
  const centerPt = projectToScreen(r.camera, new THREE.Vector3(0, 1.2, 0), 1280, 720);
  assert.equal(picker.screenToBuildingId(r, centerPt.x, centerPt.y, 1280, 720, cam), 9);

  // 8. Guard against degenerate / invalid viewport inputs.
  assert.equal(picker.screenToBuildingId(r, 100, 100, 0, 720, cam), null);
  assert.equal(picker.screenToBuildingId(r, Number.NaN, 100, 1280, 720, cam), null);

  picker.dispose();
});

test("picking.mjs contains no developer lab hooks or Three raycaster usage", () => {
  const src = readFileSync(new URL("./picking.mjs", import.meta.url), "utf8");
  assert.ok(!/__hk|__setCamera|hafenkrone\.lab|window\.engineLab|new\s+.*Raycaster|THREE\.Raycaster/.test(src));
});

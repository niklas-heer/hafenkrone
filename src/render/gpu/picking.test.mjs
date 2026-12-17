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
  const landmarkTargets = new Map();
  let traderTarget = null;
  let queries = 0;
  let hits = 0;
  let upserts = 0;
  let removes = 0;
  let clears = 0;
  let landmarkUpserts = 0;
  let landmarkRemoves = 0;
  let landmarkQueries = 0;
  let traderSets = 0;
  let traderQueries = 0;
  let planeQueries = 0;
  let projectQueries = 0;
  let candidateQueries = 0;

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
    if (!Number.isFinite(w) || Math.abs(w) < 1e-12) return null;
    const inv = 1 / w;
    const ox = (m[0] * x + m[4] * y + m[8] * z + m[12]) * inv;
    const oy = (m[1] * x + m[5] * y + m[9] * z + m[13]) * inv;
    const oz = (m[2] * x + m[6] * y + m[10] * z + m[14]) * inv;
    return Number.isFinite(ox) && Number.isFinite(oy) && Number.isFinite(oz) ? [ox, oy, oz] : null;
  }

  function rayFromNdc(ndcX, ndcY, projInv, camWorld) {
    if (projInv.length !== 16 || camWorld.length !== 16 || !Number.isFinite(ndcX) || !Number.isFinite(ndcY)) {
      return null;
    }
    const ox = camWorld[12], oy = camWorld[13], oz = camWorld[14];
    const v = mulMat4Point(projInv, ndcX, ndcY, 0.5);
    if (!v) return null;
    const w = mulMat4Point(camWorld, v[0], v[1], v[2]);
    if (!w) return null;
    const dx = w[0] - ox, dy = w[1] - oy, dz = w[2] - oz;
    const len = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(len) || len < 1e-12) return null;
    return { ox, oy, oz, dx: dx / len, dy: dy / len, dz: dz / len };
  }

  function validateMesh(positions, indices, frontIndexCount) {
    assert.equal(positions.length % 3, 0);
    assert.equal(indices.length % 3, 0);
    assert.equal(frontIndexCount % 3, 0);
    assert.ok(frontIndexCount <= indices.length);
    const vertCount = positions.length / 3;
    for (let i = 0; i < indices.length; i++) {
      assert.ok(indices[i] < vertCount, `index ${indices[i]} out of bounds (${vertCount})`);
    }
  }

  function pickTargetMap(map, ndcX, ndcY, projInv, camWorld) {
    const ray = rayFromNdc(ndcX, ndcY, projInv, camWorld);
    if (!ray) return undefined;
    let bestT = Infinity;
    let bestId = undefined;
    for (const target of map.values()) {
      const { positions: p, indices: idx, frontIndexCount: front, buildingId } = target;
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
        const t = intersectTri(
          ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz,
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
    return bestId;
  }

  return {
    targets,
    landmarkTargets,
    counters: () => ({
      upserts,
      removes,
      clears,
      queries,
      hits,
      landmarkUpserts,
      landmarkRemoves,
      landmarkQueries,
      traderSets,
      traderQueries,
      planeQueries,
      projectQueries,
      candidateQueries,
    }),
    pick_candidates(ndcX, ndcY, projInv, camWorld, spheres) {
      candidateQueries++;
      const ray = rayFromNdc(ndcX, ndcY, projInv, camWorld);
      if (!ray) return new Uint8Array(0);
      const count = Math.floor(spheres.length / 4);
      const out = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        const sx = spheres[i * 4], sy = spheres[i * 4 + 1], sz = spheres[i * 4 + 2], sr = spheres[i * 4 + 3];
        if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz) || !Number.isFinite(sr)) {
          out[i] = 1;
          continue;
        }
        const dx = sx - ray.ox, dy = sy - ray.oy, dz = sz - ray.oz;
        const along = Math.max(0, dx * ray.dx + dy * ray.dy + dz * ray.dz);
        const rx = dx - ray.dx * along, ry = dy - ray.dy * along, rz = dz - ray.dz * along;
        out[i] = rx * rx + ry * ry + rz * rz <= (sr + 0.001) ** 2 ? 1 : 0;
      }
      return out;
    },
    pick_clear() {
      clears++;
      targets.clear();
      landmarkTargets.clear();
      traderTarget = null;
    },
    pick_remove(key) {
      removes++;
      targets.delete(key);
    },
    pick_upsert(key, buildingId, positions, indices, frontIndexCount) {
      upserts++;
      validateMesh(positions, indices, frontIndexCount);
      targets.set(key, {
        buildingId,
        positions: positions.slice(),
        indices: indices.slice(),
        frontIndexCount,
      });
    },
    pick_building(ndcX, ndcY, projInv, camWorld) {
      queries++;
      const bestId = pickTargetMap(targets, ndcX, ndcY, projInv, camWorld);
      if (bestId !== undefined) hits++;
      return bestId;
    },
    pick_plane(ndcX, ndcY, projInv, camWorld, planeY) {
      planeQueries++;
      if (!Number.isFinite(planeY)) return new Float64Array(0);
      const ray = rayFromNdc(ndcX, ndcY, projInv, camWorld);
      if (!ray) return new Float64Array(0);
      let t;
      if (ray.dy === 0) {
        if (ray.oy === planeY) t = 0;
        else return new Float64Array(0);
      } else {
        t = (planeY - ray.oy) / ray.dy;
        if (!Number.isFinite(t) || t < 0) return new Float64Array(0);
      }
      const x = ray.ox + ray.dx * t;
      const z = ray.oz + ray.dz * t;
      return Number.isFinite(x) && Number.isFinite(z) ? new Float64Array([x, z]) : new Float64Array(0);
    },
    project_world_point(wx, wy, wz, proj, projInv, camWorld, camWorldInv) {
      projectQueries++;
      if (proj.length !== 16 || projInv.length !== 16 || camWorld.length !== 16 || camWorldInv.length !== 16) {
        return new Float64Array(0);
      }
      const view = mulMat4Point(camWorldInv, wx, wy, wz);
      if (!view) return new Float64Array(0);
      const ndc = mulMat4Point(proj, view[0], view[1], view[2]);
      if (!ndc) return new Float64Array(0);
      const dist = Math.hypot(wx - camWorld[12], wy - camWorld[13], wz - camWorld[14]);
      const minV = mulMat4Point(projInv, -1, -1, 0.5);
      const maxV = mulMat4Point(projInv, 1, 1, 0.5);
      if (!minV || !maxV || Math.abs(minV[2]) < 1e-12 || Math.abs(maxV[2]) < 1e-12) {
        return new Float64Array(0);
      }
      const viewH = maxV[1] * (-dist / maxV[2]) - minV[1] * (-dist / minV[2]);
      return Number.isFinite(viewH) ? new Float64Array([ndc[0], ndc[1], ndc[2], viewH]) : new Float64Array(0);
    },
    pick_landmark_clear() {
      landmarkTargets.clear();
    },
    pick_landmark_remove(key) {
      landmarkRemoves++;
      landmarkTargets.delete(key);
    },
    pick_landmark_upsert(key, landmarkId, positions, indices, frontIndexCount) {
      landmarkUpserts++;
      validateMesh(positions, indices, frontIndexCount);
      landmarkTargets.set(key, {
        buildingId: landmarkId,
        positions: positions.slice(),
        indices: indices.slice(),
        frontIndexCount,
      });
    },
    pick_landmark(ndcX, ndcY, projInv, camWorld) {
      landmarkQueries++;
      return pickTargetMap(landmarkTargets, ndcX, ndcY, projInv, camWorld);
    },
    pick_trader_clear() {
      traderTarget = null;
    },
    pick_trader_set(positions, indices, frontIndexCount) {
      traderSets++;
      validateMesh(positions, indices, frontIndexCount);
      traderTarget = {
        buildingId: 1,
        positions: positions.slice(),
        indices: indices.slice(),
        frontIndexCount,
      };
    },
    pick_trader(ndcX, ndcY, projInv, camWorld) {
      traderQueries++;
      if (!traderTarget) return false;
      const m = new Map([[0, traderTarget]]);
      return pickTargetMap(m, ndcX, ndcY, projInv, camWorld) !== undefined;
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

let server, models, industries, batch, council, terrain, mats;
before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: "mock-webgl-for-node",
        enforce: "pre",
        load(id) {
          if (id.endsWith("/src/render/webgl.ts")) {
            return "export { Raycaster } from 'three';\nexport function createWebGL() { return undefined; }\nexport function createOcean() { return undefined; }\n";
          }
        },
      },
    ],
  });
  models = await server.ssrLoadModule("/src/render/threeModels.ts");
  industries = await server.ssrLoadModule("/src/render/threeIndustries.ts");
  batch = await server.ssrLoadModule("/src/render/threeBatch.ts");
  council = await server.ssrLoadModule("/src/render/threeCouncil.ts");
  terrain = await server.ssrLoadModule("/src/render/threeTerrain.ts");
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
  picker.screenToBuildingId(r, 640, 360, 1280, 720, cam);
  const uploadsBeforeSteady = viewer.counters().upserts;
  picker.screenToBuildingId(r, 640, 360, 1280, 720, cam);
  assert.equal(viewer.counters().upserts, uploadsBeforeSteady, "steady-state pick uploads nothing");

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

test("screenToGrid, framePoint, and frameFacing match Three.js raycaster and projection exactly", () => {
  const viewer = createMockRustViewer();
  const picker = createBuildingPicker(viewer);
  const r = makeHostRenderer();
  r.groundElevation = terrain.LAND_ELEVATION;

  const threeGroundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -terrain.LAND_ELEVATION);
  const threeRaycaster = new THREE.Raycaster();
  const threeSetRay = (cx, cy, vw, vh, cam) => {
    r.syncCamera(cam);
    const aspect = Math.max(0.1, vw / Math.max(1, vh));
    if (Math.abs(r.camera.aspect - aspect) > 1e-4) {
      r.camera.aspect = aspect;
      r.camera.updateProjectionMatrix();
    }
    threeRaycaster.setFromCamera(new THREE.Vector2((cx / vw) * 2 - 1, -(cy / vh) * 2 + 1), r.camera);
  };
  const threeScreenToGrid = (cx, cy, vw, vh, cam) => {
    if (vw <= 0 || vh <= 0) return { x: -1, y: -1 };
    threeSetRay(cx, cy, vw, vh, cam);
    const hit = new THREE.Vector3();
    return threeRaycaster.ray.intersectPlane(threeGroundPlane, hit)
      ? { x: Math.round(hit.x), y: Math.round(hit.z) }
      : { x: -1, y: -1 };
  };
  const threeFramePoint = (pos, cam, w, h, aimX, aimY) => {
    threeSetRay(aimX, aimY, w, h, cam);
    const hit = threeRaycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.6), new THREE.Vector3());
    return hit && { x: cam.targetX + pos.x - hit.x, y: cam.targetZ + pos.y - hit.z };
  };
  const threeFrameFacing = (pos, footprint, cam, w, h, panel, sidePanel) => {
    r.syncCamera(cam);
    const offset = (footprint - 1) / 2;
    const center = new THREE.Vector3(pos.x + offset, 0.6, pos.y + offset);
    const ndc = center.clone().project(r.camera);
    const x = ((1 + ndc.x) * w) / 2;
    const y = ((1 - ndc.y) * h) / 2;
    const view = r.camera.getViewSize(center.distanceTo(r.camera.position), new THREE.Vector2());
    const radius = ((footprint / 2 + 0.65) * h) / view.y + 32;
    if (x + radius < panel.left || x - radius > panel.right || y + radius < panel.top) return null;
    const aimX = sidePanel ? Math.max(panel.left / 2, panel.left - radius) : x;
    const aimY = sidePanel ? y : Math.max(panel.top / 2, panel.top - radius);
    if (aimX >= x && aimY >= y) return null;
    return threeFramePoint({ x: center.x, y: center.z }, cam, w, h, aimX, aimY);
  };

  // 1. screenToGrid parity across landscape & portrait viewports and multiple camera angles.
  const cams = [
    { targetX: 24, targetZ: 24, distance: 14, yaw: 0.42, pitch: 0.62 },
    { targetX: 40, targetZ: 18, distance: 32, yaw: 2.35, pitch: 0.48 },
    { targetX: 12, targetZ: 31, distance: 8, yaw: -1.1, pitch: 0.88 },
  ];
  for (const [vw, vh] of [[1180, 820], [820, 1180], [390, 844]]) {
    for (const cam of cams) {
      for (let gy = 1; gy <= 9; gy += 2) {
        for (let gx = 1; gx <= 9; gx += 2) {
          const sx = (gx / 10) * vw;
          const sy = (gy / 10) * vh;
          const expected = threeScreenToGrid(sx, sy, vw, vh, cam);
          const actual = picker.screenToGrid(r, sx, sy, vw, vh, cam);
          assert.deepEqual(actual, expected, `screenToGrid mismatch at (${sx}, ${sy}) on ${vw}x${vh}`);
        }
      }
    }
  }
  assert.deepEqual(picker.screenToGrid(r, 100, 100, 0, 720, cams[0]), { x: -1, y: -1 });
  assert.deepEqual(picker.screenToGrid(r, Number.NaN, 100, 1280, 720, cams[0]), { x: -1, y: -1 });

  // 2. framePoint parity (exact f64 precision).
  for (const [vw, vh, aimX, aimY] of [
    [1180, 820, 420, 410],
    [1280, 720, 908.8, 381.6],
    [390, 844, 195, 253.2],
  ]) {
    const cam = cams[0];
    const pos = { x: 23.5, y: 24.5 };
    const expected = threeFramePoint(pos, cam, vw, vh, aimX, aimY);
    const actual = picker.framePoint(r, pos, cam, vw, vh, aimX, aimY);
    assert.ok(expected && actual);
    assert.ok(Math.abs(actual.x - expected.x) < 1e-10, `framePoint x drift: ${actual.x} vs ${expected.x}`);
    assert.ok(Math.abs(actual.y - expected.y) < 1e-10, `framePoint y drift: ${actual.y} vs ${expected.y}`);
  }
  assert.equal(picker.framePoint(r, { x: 24, y: 24 }, cams[0], 0, 820, 400, 400), null);

  // 3. frameFacing parity (side panel, bottom panel, clear view, and exact boundary re-check).
  const pos = { x: 23, y: 23 };
  const closeCam = { targetX: 24, targetZ: 24, distance: 11, yaw: 0.44, pitch: 0.62 };
  r.camera.aspect = 1180 / 820;
  r.camera.updateProjectionMatrix();
  const side = { left: 735, right: 1105, top: 295 };
  const expectedSide = threeFrameFacing(pos, 3, closeCam, 1180, 820, side, true);
  const actualSide = picker.frameFacing(r, pos, 3, closeCam, 1180, 820, side, true);
  assert.ok(expectedSide && actualSide);
  assert.ok(Math.abs(actualSide.x - expectedSide.x) < 1e-10);
  assert.ok(Math.abs(actualSide.y - expectedSide.y) < 1e-10);
  // After moving camera to target, marker must be clear of the panel -> null!
  const adjusted = { ...closeCam, targetX: actualSide.x, targetZ: actualSide.y };
  assert.equal(picker.frameFacing(r, pos, 3, adjusted, 1180, 820, side, true), null);
  // Zoomed-out camera already clears the panel -> null!
  assert.equal(picker.frameFacing(r, pos, 3, { ...closeCam, distance: 25 }, 1180, 820, side, true), null);

  r.camera.aspect = 390 / 844;
  r.camera.updateProjectionMatrix();
  const bottom = { left: 5, right: 385, top: 506 };
  const expectedBottom = threeFrameFacing(pos, 3, closeCam, 390, 844, bottom, false);
  const actualBottom = picker.frameFacing(r, pos, 3, closeCam, 390, 844, bottom, false);
  assert.ok(expectedBottom && actualBottom);
  assert.ok(Math.abs(actualBottom.x - expectedBottom.x) < 1e-10);
  assert.ok(Math.abs(actualBottom.y - expectedBottom.y) < 1e-10);
  assert.ok(viewer.counters().planeQueries > 0 && viewer.counters().projectQueries > 0);

  picker.dispose();
});

test("pickLandmark matches Three Raycaster across real council landmarks, upgrades, misses, and reloads", () => {
  const viewer = createMockRustViewer();
  const picker = createBuildingPicker(viewer);

  const garden = council.buildCouncilLandmark(mats, "garden", 2, 0);
  garden.group.position.set(-3.5, terrain.WATER_LEVEL, 0);
  garden.group.updateMatrixWorld(true);

  const craft = council.buildCouncilLandmark(mats, "craft", 3, 1);
  craft.group.position.set(0.5, terrain.WATER_LEVEL, -1.5);
  craft.group.updateMatrixWorld(true);

  const sail = council.buildCouncilLandmark(mats, "sail", 4, 0);
  sail.group.position.set(4.5, terrain.WATER_LEVEL, 1.0);
  sail.group.updateMatrixWorld(true);

  const landmarks = new Map([
    ["garden", { model: garden, stage: 2, neighbor: false }],
    ["craft", { model: craft, stage: 3, neighbor: true }],
    ["sail", { model: sail, stage: 4, neighbor: true }],
  ]);

  const r = makeHostRenderer();
  r.landmarks = landmarks;
  const cam = { targetX: 0.5, targetZ: 0, distance: 15, yaw: 0.3, pitch: 0.55 };

  const threePickLandmark = (x, y, w, h) => {
    r.syncCamera(cam);
    const aspect = Math.max(0.1, w / Math.max(1, h));
    if (Math.abs(r.camera.aspect - aspect) > 1e-4) {
      r.camera.aspect = aspect;
      r.camera.updateProjectionMatrix();
    }
    const rc = new THREE.Raycaster();
    rc.layers.enable(1);
    rc.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1), r.camera);
    let dist = Infinity;
    let hit = null;
    for (const [thread, { model }] of r.landmarks) {
      model.group.updateMatrixWorld(true);
      const first = rc.intersectObject(model.group, true)[0];
      if (first && first.distance < dist) {
        dist = first.distance;
        hit = thread;
      }
    }
    return hit;
  };

  // Tap far away in open water -> conservative sphere skips ALL geometry extraction/uploads.
  r.syncCamera(cam);
  r.camera.aspect = 1280 / 720;
  r.camera.updateProjectionMatrix();
  const farWater = projectToScreen(r.camera, new THREE.Vector3(-12, 0.2, 8), 1280, 720);
  assert.equal(picker.pickLandmark(r, farWater.x, farWater.y, 1280, 720, cam), null);
  assert.equal(viewer.counters().landmarkUpserts, 0, "miss outside spheres uploads zero landmark meshes");

  // Full parity grid across all 3 real council landmarks on desktop + portrait iPad.
  for (const [vw, vh] of [[1280, 720], [820, 1180]]) {
    const seen = new Set();
    for (let gy = 2; gy <= 8; gy++) {
      for (let gx = 1; gx <= 9; gx++) {
        const sx = (gx / 10) * vw;
        const sy = (gy / 10) * vh;
        const expected = threePickLandmark(sx, sy, vw, vh);
        const actual = picker.pickLandmark(r, sx, sy, vw, vh, cam);
        assert.equal(actual, expected, `landmark mismatch at (${sx.toFixed(1)}, ${sy.toFixed(1)}) on ${vw}x${vh}`);
        if (actual) seen.add(actual);
      }
    }
    assert.ok(seen.size >= 2, `expected multiple landmark hits on ${vw}x${vh}, saw ${[...seen]}`);
  }

  // Steady-state repeated hit on craft uploads nothing.
  r.syncCamera(cam);
  r.camera.aspect = 1280 / 720;
  r.camera.updateProjectionMatrix();
  const craftPt = projectToScreen(r.camera, new THREE.Vector3(0.5, 1.4, -1.5), 1280, 720);
  assert.equal(picker.pickLandmark(r, craftPt.x, craftPt.y, 1280, 720, cam), "craft");
  const upsertsBeforeSteady = viewer.counters().landmarkUpserts;
  assert.equal(picker.pickLandmark(r, craftPt.x, craftPt.y, 1280, 720, cam), "craft");
  assert.equal(viewer.counters().landmarkUpserts, upsertsBeforeSteady, "steady-state landmark tap uploads nothing");

  // Upgrading garden landmark to stage 4 replaces its mesh cleanly.
  const garden4 = council.buildCouncilLandmark(mats, "garden", 4, 1);
  garden4.group.position.set(-3.5, terrain.WATER_LEVEL, 0);
  garden4.group.updateMatrixWorld(true);
  landmarks.set("garden", { model: garden4, stage: 4, neighbor: false });
  const gardenPt = projectToScreen(r.camera, new THREE.Vector3(-3.5, 1.5, 0), 1280, 720);
  assert.equal(picker.pickLandmark(r, gardenPt.x, gardenPt.y, 1280, 720, cam), threePickLandmark(gardenPt.x, gardenPt.y, 1280, 720));

  // Island reload clears landmark targets via onFrame.
  r.terrainRig = { id: "island-reload" };
  r.landmarks = new Map();
  picker.onFrame(r);
  assert.equal(viewer.landmarkTargets.size, 0);
  assert.equal(picker.pickLandmark(r, craftPt.x, craftPt.y, 1280, 720, cam), null);

  picker.dispose();
});

test("screenHitsTrader matches Three Raycaster across real trader ship, sail reefing, stowed/deployed mooring, and away state", () => {
  const viewer = createMockRustViewer();
  const picker = createBuildingPicker(viewer);

  const ship = models.buildTraderShip3D(mats);
  batch.batchArchitecture(ship);
  ship.group.position.set(20, 0, 24);
  ship.group.rotation.y = 0;
  ship.trimSails(false, 0, true); // Full billowed sails
  ship.animate(1.5);
  ship.moor(false, 21, 21, 0.38); // Gangplank and mooring lines stowed (hidden!)

  const r = makeHostRenderer();
  r.traderShip = ship;
  const cam = { targetX: 20, targetZ: 23, distance: 12, yaw: 0.35, pitch: 0.55 };

  const threeHitsTrader = (cx, cy, vw, vh) => {
    if (!ship.group.visible || vw <= 0 || vh <= 0) return false;
    r.syncCamera(cam);
    ship.group.updateMatrixWorld(true);
    const aspect = Math.max(0.1, vw / Math.max(1, vh));
    if (Math.abs(r.camera.aspect - aspect) > 1e-4) {
      r.camera.aspect = aspect;
      r.camera.updateProjectionMatrix();
    }
    const rc = new THREE.Raycaster();
    rc.layers.enable(1);
    rc.setFromCamera(new THREE.Vector2((cx / vw) * 2 - 1, -(cy / vh) * 2 + 1), r.camera);
    const hits = rc.intersectObject(ship.group, true);
    return hits.some(({ object }) => {
      for (let part = object; part; part = part.parent) {
        if (!part.visible) return false;
      }
      return true;
    });
  };

  // 1. Tap far open sea -> sphere pre-filter rejects with ZERO trader uploads.
  r.syncCamera(cam);
  r.camera.aspect = 1280 / 720;
  r.camera.updateProjectionMatrix();
  const openSea = projectToScreen(r.camera, new THREE.Vector3(10, 0.2, 32), 1280, 720);
  assert.equal(picker.screenHitsTrader(r, openSea.x, openSea.y, 1280, 720, cam), false);
  assert.equal(viewer.counters().traderSets, 0, "miss outside trader sphere extracts zero geometry");

  // 2. Full parity grid across ship hull, sails, mast, and surrounding water (stowed mooring).
  let hitCount = 0;
  for (let gy = 2; gy <= 8; gy++) {
    for (let gx = 2; gx <= 8; gx++) {
      const sx = (gx / 10) * 1280;
      const sy = (gy / 10) * 720;
      const expected = threeHitsTrader(sx, sy, 1280, 720);
      const actual = picker.screenHitsTrader(r, sx, sy, 1280, 720, cam);
      assert.equal(actual, expected, `trader parity mismatch at (${sx.toFixed(1)}, ${sy.toFixed(1)})`);
      if (actual) hitCount++;
    }
  }
  assert.ok(hitCount > 0, "expected trader hits across screen grid");

  // Steady-state repeated hit on mast uploads nothing.
  const mastPt = projectToScreen(r.camera, new THREE.Vector3(20.16, 1.9, 24), 1280, 720);
  assert.equal(picker.screenHitsTrader(r, mastPt.x, mastPt.y, 1280, 720, cam), true);
  const setsBeforeSteady = viewer.counters().traderSets;
  assert.equal(picker.screenHitsTrader(r, mastPt.x, mastPt.y, 1280, 720, cam), true);
  assert.equal(viewer.counters().traderSets, setsBeforeSteady, "steady-state trader hit uploads nothing");

  // 3. Stowed gangplank must NOT be pickable; deployed mooring gangplank MUST be pickable!
  // Place quay well clear of the hull so the gangplank spans open water from above.
  const mooringCam = { targetX: 20, targetZ: 22.5, distance: 12, yaw: 0.2, pitch: 0.95 };
  r.syncCamera(mooringCam);
  r.camera.aspect = 1280 / 720;
  r.camera.updateProjectionMatrix();
  ship.moor(true, 21, 19.5, 0.38);
  ship.group.updateMatrixWorld(true);
  const berth = ship.group.getObjectByName("trader-mooring");
  assert.ok(berth && berth.visible);
  const plankTip = berth.children[0].localToWorld(new THREE.Vector3(0, 0, -0.8));
  const plankScreen = projectToScreen(r.camera, plankTip, 1280, 720);
  const threeHitsAtCam = (cx, cy, c) => {
    r.syncCamera(c);
    ship.group.updateMatrixWorld(true);
    const rc = new THREE.Raycaster();
    rc.layers.enable(1);
    rc.setFromCamera(new THREE.Vector2((cx / 1280) * 2 - 1, -(cy / 720) * 2 + 1), r.camera);
    return rc.intersectObject(ship.group, true).some(({ object }) => {
      for (let part = object; part; part = part.parent) if (!part.visible) return false;
      return true;
    });
  };
  assert.equal(threeHitsAtCam(plankScreen.x, plankScreen.y, mooringCam), true);
  assert.equal(picker.screenHitsTrader(r, plankScreen.x, plankScreen.y, 1280, 720, mooringCam), true);

  // Stow mooring again -> exact same screen point over open water must miss!
  ship.moor(false, 21, 19.5, 0.38);
  assert.equal(threeHitsAtCam(plankScreen.x, plankScreen.y, mooringCam), false);
  assert.equal(picker.screenHitsTrader(r, plankScreen.x, plankScreen.y, 1280, 720, mooringCam), false);

  // 4. Gathering sails in port (in-place BufferAttribute mutation) updates pick mesh via pos.version!
  const lowerSailPt = projectToScreen(r.camera, new THREE.Vector3(20.24, 1.45, 24.55), 1280, 720);
  assert.equal(picker.screenHitsTrader(r, lowerSailPt.x, lowerSailPt.y, 1280, 720, cam), threeHitsTrader(lowerSailPt.x, lowerSailPt.y, 1280, 720));
  ship.trimSails(true, 0, true);
  assert.equal(picker.screenHitsTrader(r, lowerSailPt.x, lowerSailPt.y, 1280, 720, cam), threeHitsTrader(lowerSailPt.x, lowerSailPt.y, 1280, 720));

  // 5. Trader away (group.visible = false) -> always false with zero extra uploads.
  const setsBeforeAway = viewer.counters().traderSets;
  ship.group.visible = false;
  assert.equal(picker.screenHitsTrader(r, mastPt.x, mastPt.y, 1280, 720, cam), false);
  assert.equal(viewer.counters().traderSets, setsBeforeAway);

  picker.dispose();
});

test("ThreeIslandRenderer keeps THREE.Raycaster lazy on active WebGPU presenter and restores fallback on detach", async () => {
  const { ThreeIslandRenderer } = await server.ssrLoadModule("/src/render/threeRenderer.ts");
  const { createInitialState, getKontor } = await server.ssrLoadModule("/src/engine/simulation.ts");
  const { buildingCenter } = await server.ssrLoadModule("/src/engine/pathfinding.ts");
  const { createNeighborhood } = await server.ssrLoadModule("/src/engine/neighborhood.ts");
  const { councilQuay } = await server.ssrLoadModule("/src/render/councilQuay.ts");

  const canvas = {
    width: 1180,
    height: 820,
    clientWidth: 1180,
    clientHeight: 820,
    style: {},
    getContext: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const renderer = new ThreeIslandRenderer(canvas, { classicSea: true });
  // Constructor must NOT allocate THREE.Raycaster eagerly!
  assert.equal(renderer.raycaster, undefined, "Raycaster must not be allocated at construction");

  const viewer = createMockRustViewer();
  const picker = createBuildingPicker(viewer);
  renderer.setPresenter({
    pickBuilding: (...args) => picker.screenToBuildingId(renderer, ...args),
    screenToGrid: (...args) => picker.screenToGrid(renderer, ...args),
    framePoint: (...args) => picker.framePoint(renderer, ...args),
    frameFacing: (...args) => picker.frameFacing(renderer, ...args),
    pickLandmark: (...args) => picker.pickLandmark(renderer, ...args),
    screenHitsTrader: (...args) => picker.screenHitsTrader(renderer, ...args),
    draw() {},
    dispose() { picker.dispose(); },
  });

  const state = createInitialState(1492);
  const kontor = getKontor(state);
  const kc = buildingCenter(kontor);
  state.neighborhood = createNeighborhood();
  state.neighborhood.picks.garden.push({ option: 0, tick: 0 });
  const quay = councilQuay(state, "garden");
  state.trader.phase = "docked";
  state.trader.x = kc.x - 1.5;
  state.trader.y = kc.y + 3.6;
  const cam = { targetX: kc.x, targetZ: kc.y, distance: 14, yaw: 0.44, pitchOffset: 0 };
  renderer.resize(1180, 820);
  renderer.render(state, cam, { selectedTool: null, previewPos: null, selectedBuildingId: null }, 1000);

  // Exercise every picking and projection method through the WebGPU presenter.
  const grid = renderer.screenToGrid(590, 410, 1180, 820, cam);
  assert.ok(grid.x >= 0 && grid.y >= 0);
  const framed = renderer.framePoint({ x: kc.x, y: kc.y }, cam, 1180, 820, 420, 410);
  assert.ok(framed && Number.isFinite(framed.x) && Number.isFinite(framed.y));
  const facingTarget = renderer.frameFacing(
    { x: Math.round(kc.x), y: Math.round(kc.y) },
    3,
    cam,
    1180,
    820,
    { left: 500, right: 1105, top: 200 },
    true,
  );
  assert.ok(facingTarget === null || Number.isFinite(facingTarget.x));
  const bHit = renderer.screenToBuildingId(590, 410, 1180, 820, cam);
  assert.equal(bHit, kontor.id);
  const landmarkCam = { targetX: quay.x, targetZ: quay.y, distance: 12, yaw: 0.3, pitchOffset: 0 };
  renderer.syncCamera(landmarkCam);
  const landmarkPt = projectToScreen(renderer.camera, new THREE.Vector3(quay.x, 0.35, quay.y), 1180, 820);
  assert.equal(renderer.pickLandmark(landmarkPt.x, landmarkPt.y, 1180, 820, landmarkCam), "garden");
  renderer.syncCamera(cam);
  const traderPt = projectToScreen(renderer.camera, new THREE.Vector3(state.trader.x + 0.2, 1.9, state.trader.y), 1180, 820);
  assert.equal(renderer.screenHitsTrader(traderPt.x, traderPt.y, 1180, 820, cam), true);

  // THREE.Raycaster must STILL be unallocated after all WebGPU picking/projection calls!
  assert.equal(renderer.raycaster, undefined, "WebGPU picking/projection must never allocate THREE.Raycaster");

  // Detach presenter (simulating WebGL fallback): lazy Raycaster allocates and matches results!
  renderer.setPresenter(undefined);
  const fallbackGrid = renderer.screenToGrid(590, 410, 1180, 820, cam);
  assert.deepEqual(fallbackGrid, grid);
  assert.ok(renderer.raycaster instanceof THREE.Raycaster, "WebGL fallback lazily allocates THREE.Raycaster");
  assert.equal(renderer.screenToBuildingId(590, 410, 1180, 820, cam), bHit);
  assert.equal(renderer.pickLandmark(landmarkPt.x, landmarkPt.y, 1180, 820, landmarkCam), "garden");
  assert.equal(renderer.screenHitsTrader(traderPt.x, traderPt.y, 1180, 820, cam), true);
  const fallbackFramed = renderer.framePoint({ x: kc.x, y: kc.y }, cam, 1180, 820, 420, 410);
  assert.ok(Math.abs(fallbackFramed.x - framed.x) < 1e-10);
  assert.ok(Math.abs(fallbackFramed.y - framed.y) < 1e-10);

  picker.dispose();
  renderer.dispose();
});

test("picking.mjs contains no developer lab hooks or Three raycaster/vector usage", () => {
  const src = readFileSync(new URL("./picking.mjs", import.meta.url), "utf8");
  assert.ok(!/__hk|__setCamera|hafenkrone\.lab|window\.engineLab|new\s+.*Raycaster|THREE\.Raycaster|THREE\.Vector|THREE\.Plane/.test(src));
});

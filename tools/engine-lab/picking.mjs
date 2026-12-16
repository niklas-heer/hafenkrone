import { product } from "./transforms.mjs";

// Rust-backed 3D picking and screen projection for wgpu-streets and preview.
// Reuses placed building, construction site, Kontor beacon, council landmark,
// and trader ship geometries in Rust without Three.js raycasting.

export const BEACON_PICK_KEY = 0xffff_fffe;

const LAND_ELEVATION_DEFAULT = 0.52;
const MARKER_PLANE_Y = 0.6;
const THREE_BACK_SIDE = 1;
const THREE_DOUBLE_SIDE = 2;

function growFloat32(buf, needed) {
  let next = Math.max(256, buf.length);
  while (next < needed) next *= 2;
  const out = new Float32Array(next);
  out.set(buf);
  return out;
}

function growUint32(buf, needed) {
  let next = Math.max(256, buf.length);
  while (next < needed) next *= 2;
  const out = new Uint32Array(next);
  out.set(buf);
  return out;
}

function matrixDet3x3(m) {
  const m0 = m[0], m1 = m[1], m2 = m[2];
  const m4 = m[4], m5 = m[5], m6 = m[6];
  const m8 = m[8], m9 = m[9], m10 = m[10];
  return m0 * (m5 * m10 - m6 * m9) - m4 * (m1 * m10 - m2 * m9) + m8 * (m1 * m6 - m2 * m5);
}

export function createPickScratch() {
  return {
    positions: new Float32Array(1024 * 3),
    front: new Uint32Array(1024 * 3),
    double: new Uint32Array(256 * 3),
    indices: new Uint32Array(1024 * 3),
    instMat: new Float32Array(16),
    projInv: new Float32Array(16),
    camWorld: new Float32Array(16),
    proj64: new Float64Array(16),
    projInv64: new Float64Array(16),
    camWorld64: new Float64Array(16),
    camWorldInv64: new Float64Array(16),
    traderSphere: new Float32Array(4),
  };
}

/**
 * Extracts world-space triangulated pick geometry from a scene subtree:
 * - `visibility: "mesh"` (default, buildings/beacon): traverses all descendants even when
 *   root/intermediate groups are hidden; keeps meshes with `(obj === root || obj.visible)`.
 * - `visibility: "all"` (landmarks): traverses all descendants and keeps all meshes.
 * - `visibility: "ancestors"` (trader): requires every node from root down (and ancestors)
 *   to have `visible === true`.
 * - Respects `respectIgnorePick`, layers 0/1, drawRange, material.side, and negative-scale winding.
 */
export function extractPickGeometry(root, scratch = createPickScratch(), options = {}) {
  const visibility = options.visibility ?? "mesh";
  const respectIgnorePick = options.respectIgnorePick ?? true;
  if (visibility === "ancestors") {
    for (let p = root; p; p = p.parent) {
      if (!p.visible) {
        return {
          positions: scratch.positions.subarray(0, 0),
          indices: scratch.indices.subarray(0, 0),
          frontIndexCount: 0,
        };
      }
    }
  }
  if (!options.skipMatrixUpdate) root.updateMatrixWorld(true);
  let vertCount = 0;
  let frontLen = 0;
  let doubleLen = 0;

  const pushTri = (a, b, c, side, negativeDet) => {
    if (side === THREE_DOUBLE_SIDE) {
      if (doubleLen + 3 > scratch.double.length) {
        scratch.double = growUint32(scratch.double, doubleLen + 3);
      }
      scratch.double[doubleLen++] = a;
      scratch.double[doubleLen++] = b;
      scratch.double[doubleLen++] = c;
      return;
    }
    if (frontLen + 3 > scratch.front.length) {
      scratch.front = growUint32(scratch.front, frontLen + 3);
    }
    const flip = (side === THREE_BACK_SIDE) !== negativeDet;
    scratch.front[frontLen++] = a;
    if (flip) {
      scratch.front[frontLen++] = c;
      scratch.front[frontLen++] = b;
    } else {
      scratch.front[frontLen++] = b;
      scratch.front[frontLen++] = c;
    }
  };

  const emitRange = (idxArr, baseVert, start, end, side, negativeDet) => {
    const limit = end - 2;
    if (idxArr) {
      for (let i = start; i < limit; i += 3) {
        pushTri(
          baseVert + idxArr[i],
          baseVert + idxArr[i + 1],
          baseVert + idxArr[i + 2],
          side,
          negativeDet,
        );
      }
    } else {
      for (let i = start; i < limit; i += 3) {
        pushTri(baseVert + i, baseVert + i + 1, baseVert + i + 2, side, negativeDet);
      }
    }
  };

  const appendMeshWithMatrix = (obj, m) => {
    const geom = obj.geometry;
    const pos = geom?.attributes?.position;
    if (!pos || pos.count === 0) return;
    const idxAttr = geom.index;
    const idxArr = idxAttr ? idxAttr.array : null;
    const totalCount = idxAttr ? idxAttr.count : pos.count;
    const drawStart = Math.max(0, geom.drawRange?.start ?? 0);
    const drawCount = geom.drawRange?.count ?? Infinity;
    const drawEnd = Math.min(totalCount, drawStart + drawCount);
    if (drawEnd - drawStart < 3) return;

    const baseVert = vertCount;
    const count = pos.count;
    const neededPos = (baseVert + count) * 3;
    if (neededPos > scratch.positions.length) {
      scratch.positions = growFloat32(scratch.positions, neededPos);
    }
    const out = scratch.positions;
    const m0 = m[0], m1 = m[1], m2 = m[2];
    const m4 = m[4], m5 = m[5], m6 = m[6];
    const m8 = m[8], m9 = m[9], m10 = m[10];
    const m12 = m[12], m13 = m[13], m14 = m[14];
    let o = baseVert * 3;
    if (!pos.isInterleavedBufferAttribute && pos.itemSize >= 3 && pos.array) {
      const src = pos.array;
      const stride = pos.itemSize;
      for (let i = 0, s = 0; i < count; i++, s += stride) {
        const x = src[s], y = src[s + 1], z = src[s + 2];
        out[o++] = m0 * x + m4 * y + m8 * z + m12;
        out[o++] = m1 * x + m5 * y + m9 * z + m13;
        out[o++] = m2 * x + m6 * y + m10 * z + m14;
      }
    } else {
      for (let i = 0; i < count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        out[o++] = m0 * x + m4 * y + m8 * z + m12;
        out[o++] = m1 * x + m5 * y + m9 * z + m13;
        out[o++] = m2 * x + m6 * y + m10 * z + m14;
      }
    }
    vertCount += count;

    const negativeDet = matrixDet3x3(m) < 0;
    const mat = obj.material;
    if (Array.isArray(mat)) {
      const groups = geom.groups;
      if (groups && groups.length > 0) {
        for (let g = 0; g < groups.length; g++) {
          const grp = groups[g];
          const gm = mat[grp.materialIndex];
          if (!gm) continue;
          const s = Math.max(drawStart, grp.start);
          const e = Math.min(drawEnd, grp.start + grp.count);
          if (e - s >= 3) emitRange(idxArr, baseVert, s, e, gm.side ?? 0, negativeDet);
        }
      }
    } else {
      emitRange(idxArr, baseVert, drawStart, drawEnd, mat.side ?? 0, negativeDet);
    }
  };

  const walk = obj => {
    if (visibility === "ancestors" && !obj.visible) return;
    const meshVisible = visibility === "all" || visibility === "ancestors" || obj === root || obj.visible;
    if (
      obj.isMesh &&
      meshVisible &&
      (!respectIgnorePick || !obj.userData?.ignorePick) &&
      obj.material &&
      obj.geometry &&
      (((obj.layers?.mask ?? 1) & 3) !== 0)
    ) {
      if (obj.isInstancedMesh) {
        const instAttr = obj.instanceMatrix;
        const instCount = obj.count ?? 0;
        if (instAttr?.array && instCount > 0) {
          const wm = obj.matrixWorld.elements;
          for (let i = 0; i < instCount; i++) {
            appendMeshWithMatrix(obj, product(scratch.instMat, wm, instAttr.array, 0, i * 16));
          }
        }
      } else {
        appendMeshWithMatrix(obj, obj.matrixWorld.elements);
      }
    }
    const children = obj.children;
    if (children) {
      for (let i = 0; i < children.length; i++) walk(children[i]);
    }
  };

  walk(root);

  const totalIndices = frontLen + doubleLen;
  if (totalIndices > scratch.indices.length) {
    scratch.indices = growUint32(scratch.indices, totalIndices);
  }
  if (frontLen > 0) scratch.indices.set(scratch.front.subarray(0, frontLen), 0);
  if (doubleLen > 0) scratch.indices.set(scratch.double.subarray(0, doubleLen), frontLen);

  return {
    positions: scratch.positions.subarray(0, vertCount * 3),
    indices: scratch.indices.subarray(0, totalIndices),
    frontIndexCount: frontLen,
  };
}

/**
 * Lightweight signature for construction sites whose child scaffolding scales
 * vertically in place as buildProgress increases.
 */
function siteScaleSignature(group) {
  const children = group.children;
  if (!children) return 0;
  let sig = children.length;
  for (let i = 0; i < children.length; i++) {
    const s = children[i].scale;
    if (s) sig = sig * 31 + s.y * 1000;
  }
  return sig;
}

/**
 * Computes a conservative world-space bounding sphere `[cx, cy, cz, radius]` for
 * a pickable group from its meshes' cached `geometry.boundingSphere`s without
 * touching vertex buffers.
 */
function computeGroupSphere(root, visibility) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let unknown = false;
  const walk = obj => {
    if (unknown) return;
    if (visibility === "ancestors" && !obj.visible) return;
    const meshVisible = visibility === "all" || visibility === "ancestors" || obj === root || obj.visible;
    if (obj.isMesh && meshVisible && obj.material && obj.geometry && (((obj.layers?.mask ?? 1) & 3) !== 0)) {
      if (obj.isInstancedMesh) {
        unknown = true;
        return;
      }
      const geom = obj.geometry;
      if (!geom.boundingSphere && typeof geom.computeBoundingSphere === "function") {
        geom.computeBoundingSphere();
      }
      const bs = geom.boundingSphere;
      if (bs && Number.isFinite(bs.radius)) {
        const m = obj.matrixWorld.elements;
        const cx = bs.center.x, cy = bs.center.y, cz = bs.center.z;
        const wx = m[0] * cx + m[4] * cy + m[8] * cz + m[12];
        const wy = m[1] * cx + m[5] * cy + m[9] * cz + m[13];
        const wz = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
        const sx = Math.hypot(m[0], m[1], m[2]);
        const sy = Math.hypot(m[4], m[5], m[6]);
        const sz = Math.hypot(m[8], m[9], m[10]);
        const r = bs.radius * Math.max(sx, sy, sz);
        if (Number.isFinite(wx) && Number.isFinite(wy) && Number.isFinite(wz) && Number.isFinite(r)) {
          if (wx - r < minX) minX = wx - r;
          if (wy - r < minY) minY = wy - r;
          if (wz - r < minZ) minZ = wz - r;
          if (wx + r > maxX) maxX = wx + r;
          if (wy + r > maxY) maxY = wy + r;
          if (wz + r > maxZ) maxZ = wz + r;
        }
      } else {
        unknown = true;
        return;
      }
    }
    const children = obj.children;
    if (children) {
      for (let i = 0; i < children.length; i++) walk(children[i]);
    }
  };
  walk(root);
  if (unknown) return [Number.NaN, 0, 0, 1];
  if (minX === Infinity) return null;
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const cz = 0.5 * (minZ + maxZ);
  const radius = 0.5 * Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) + 0.05;
  return [cx, cy, cz, radius];
}

/**
 * Lightweight signature over a pickable subtree's world transforms, visibility,
 * and geometry attribute versions (catches sail trimming, mooring, bobbing, and
 * animated landmark parts without scanning vertex arrays).
 */
function geometryStateSignature(root, visibility) {
  let h = 2166136261;
  let meshCount = 0;
  const mixInt = iv => {
    h = Math.imul(h ^ (iv | 0), 16777619) | 0;
  };
  const walk = obj => {
    if (visibility === "ancestors" && !obj.visible) {
      mixInt(0x55aa);
      return;
    }
    const meshVisible = visibility === "all" || visibility === "ancestors" || obj === root || obj.visible;
    mixInt(meshVisible ? 1 : 0);
    if (obj.isMesh && meshVisible && obj.material && obj.geometry && (((obj.layers?.mask ?? 1) & 3) !== 0)) {
      meshCount++;
      const m = obj.matrixWorld.elements;
      for (let i = 0; i < 16; i++) mixInt(Math.round(m[i] * 1e4));
      const pos = obj.geometry.attributes?.position;
      if (pos) {
        mixInt(pos.version ?? 0);
        mixInt(pos.count ?? 0);
      }
      const dr = obj.geometry.drawRange;
      if (dr) {
        mixInt(dr.start ?? 0);
        mixInt(Number.isFinite(dr.count) ? dr.count : -1);
      }
    }
    const children = obj.children;
    if (children) {
      for (let i = 0; i < children.length; i++) walk(children[i]);
    }
  };
  walk(root);
  return `${meshCount}:${h >>> 0}`;
}

function syncCameraViewport(r, viewportW, viewportH, cam) {
  r.syncCamera(cam);
  const aspect = Math.max(0.1, viewportW / Math.max(1, viewportH));
  if (Math.abs(r.camera.aspect - aspect) > 1e-4) {
    r.camera.aspect = aspect;
    r.camera.updateProjectionMatrix();
  }
}

export function createBuildingPicker(viewer) {
  const synced = new Map();
  const landmarkSynced = new Map();
  const landmarkIds = new Map();
  const idToLandmark = new Map();
  let nextLandmarkId = 1;
  let traderSynced = null;
  const scratch = createPickScratch();
  let beaconSynced = null;
  let lastTerrainRig = null;
  let gen = 0;
  let syncUploads = 0;

  function reset() {
    viewer.pick_clear();
    synced.clear();
    landmarkSynced.clear();
    landmarkIds.clear();
    idToLandmark.clear();
    nextLandmarkId = 1;
    traderSynced = null;
    beaconSynced = null;
    lastTerrainRig = null;
  }

  function ensureTerrainEpoch(r) {
    if (r.terrainRig !== lastTerrainRig) {
      if (lastTerrainRig !== null) reset();
      lastTerrainRig = r.terrainRig ?? null;
    }
  }

  /** Cheap per-frame hook to drop stale geometry immediately on island reload. */
  function onFrame(r) {
    if (lastTerrainRig !== null && r.terrainRig !== lastTerrainRig) {
      reset();
    }
  }

  let spheres = new Float32Array(0);
  let landmarkSpheres = new Float32Array(0);
  function sync(r, candidates) {
    ensureTerrainEpoch(r);

    const entries = r.buildingEntries;
    if (entries) {
      gen += 1;
      let slot = 0;
      for (const [id, entry] of entries) {
        if (candidates && !candidates[slot++]) continue;
        const g = entry.model?.group;
        if (!g) continue;
        const px = g.position.x;
        const py = g.position.y;
        const pz = g.position.z;
        const rotY = g.rotation.y;
        const isSite = Boolean(entry.isSite);
        const siteSig = isSite ? siteScaleSignature(g) : 0;
        const fireMesh = entry.fireMesh ?? null;
        const rec = synced.get(id);
        if (
          rec &&
          rec.group === g &&
          rec.px === px &&
          rec.py === py &&
          rec.pz === pz &&
          rec.rotY === rotY &&
          rec.isSite === isSite &&
          rec.siteSig === siteSig &&
          rec.fireMesh === fireMesh
        ) {
          rec.gen = gen;
          continue;
        }
        const { positions, indices, frontIndexCount } = extractPickGeometry(g, scratch);
        if (indices.length > 0) {
          viewer.pick_upsert(id, id, positions, indices, frontIndexCount);
        } else {
          viewer.pick_remove(id);
        }
        syncUploads += 1;
        synced.set(id, { group: g, px, py, pz, rotY, isSite, siteSig, fireMesh, gen });
      }

      if (synced.size) {
        for (const [id, rec] of synced) {
          if (rec.gen !== gen) {
            viewer.pick_remove(id);
            synced.delete(id);
          }
        }
      }
    } else if (synced.size > 0) {
      for (const id of synced.keys()) viewer.pick_remove(id);
      synced.clear();
    }

    const beacon = r.kontorBeacon ?? null;
    if (!beacon) {
      if (beaconSynced) {
        viewer.pick_remove(BEACON_PICK_KEY);
        beaconSynced = null;
      }
    } else {
      const wrapper = beacon.wrapper;
      const buildingId = wrapper?.userData?.buildingId;
      if (typeof buildingId === "number") {
        if (
          !beaconSynced ||
          beaconSynced.wrapper !== wrapper ||
          beaconSynced.key !== beacon.key ||
          beaconSynced.buildingId !== buildingId
        ) {
          const { positions, indices, frontIndexCount } = extractPickGeometry(wrapper, scratch);
          if (indices.length > 0) {
            viewer.pick_upsert(BEACON_PICK_KEY, buildingId, positions, indices, frontIndexCount);
          } else {
            viewer.pick_remove(BEACON_PICK_KEY);
          }
          syncUploads += 1;
          beaconSynced = { wrapper, key: beacon.key, buildingId };
        }
      } else if (beaconSynced) {
        viewer.pick_remove(BEACON_PICK_KEY);
        beaconSynced = null;
      }
    }
  }

  function screenToBuildingId(r, clientX, clientY, viewportW, viewportH, cam) {
    if (
      viewportW <= 0 ||
      viewportH <= 0 ||
      !Number.isFinite(clientX) ||
      !Number.isFinite(clientY) ||
      !Number.isFinite(viewportW) ||
      !Number.isFinite(viewportH)
    ) {
      return null;
    }
    syncCameraViewport(r, viewportW, viewportH, cam);
    const ndcX = (clientX / viewportW) * 2 - 1;
    const ndcY = -(clientY / viewportH) * 2 + 1;
    scratch.projInv.set(r.camera.projectionMatrixInverse.elements);
    scratch.camWorld.set(r.camera.matrixWorld.elements);
    const count = r.buildingEntries?.size ?? 0;
    let candidates;
    if (count && viewer.pick_candidates) {
      if (spheres.length < count * 4) spheres = growFloat32(spheres, count * 4);
      let i = 0;
      for (const e of r.buildingEntries.values()) {
        spheres[i++] = e.cx;
        spheres[i++] = e.groundY + 1.4;
        spheres[i++] = e.cz;
        spheres[i++] = e.boundRadius + 1.2;
      }
      candidates = viewer.pick_candidates(ndcX, ndcY, scratch.projInv, scratch.camWorld, spheres.subarray(0, i));
    }
    sync(r, candidates);
    const hit = viewer.pick_building(ndcX, ndcY, scratch.projInv, scratch.camWorld);
    return hit === undefined || hit === null ? null : hit;
  }

  function pickHorizontalPlane(r, clientX, clientY, viewportW, viewportH, cam, planeY) {
    if (
      viewportW <= 0 ||
      viewportH <= 0 ||
      !Number.isFinite(clientX) ||
      !Number.isFinite(clientY) ||
      !Number.isFinite(viewportW) ||
      !Number.isFinite(viewportH) ||
      !Number.isFinite(planeY)
    ) {
      return null;
    }
    syncCameraViewport(r, viewportW, viewportH, cam);
    const ndcX = (clientX / viewportW) * 2 - 1;
    const ndcY = -(clientY / viewportH) * 2 + 1;
    scratch.projInv64.set(r.camera.projectionMatrixInverse.elements);
    scratch.camWorld64.set(r.camera.matrixWorld.elements);
    const hit = viewer.pick_plane(ndcX, ndcY, scratch.projInv64, scratch.camWorld64, planeY);
    return hit && hit.length >= 2 ? hit : null;
  }

  function screenToGrid(r, clientX, clientY, viewportW, viewportH, cam) {
    const planeY = typeof r.groundElevation === "number" ? r.groundElevation : LAND_ELEVATION_DEFAULT;
    const hit = pickHorizontalPlane(r, clientX, clientY, viewportW, viewportH, cam, planeY);
    return hit ? { x: Math.round(hit[0]), y: Math.round(hit[1]) } : { x: -1, y: -1 };
  }

  function framePoint(r, pos, cam, width, height, aimX, aimY) {
    const hit = pickHorizontalPlane(r, aimX, aimY, width, height, cam, MARKER_PLANE_Y);
    return hit ? { x: cam.targetX + pos.x - hit[0], y: cam.targetZ + pos.y - hit[1] } : null;
  }

  function frameFacing(r, pos, footprint, cam, width, height, panel, sidePanel) {
    if (width <= 0 || height <= 0 || !Number.isFinite(width) || !Number.isFinite(height)) {
      return null;
    }
    r.syncCamera(cam);
    const offset = (footprint - 1) / 2;
    const cx = pos.x + offset;
    const cz = pos.y + offset;
    scratch.proj64.set(r.camera.projectionMatrix.elements);
    scratch.projInv64.set(r.camera.projectionMatrixInverse.elements);
    scratch.camWorld64.set(r.camera.matrixWorld.elements);
    scratch.camWorldInv64.set(r.camera.matrixWorldInverse.elements);
    const projected = viewer.project_world_point(
      cx,
      MARKER_PLANE_Y,
      cz,
      scratch.proj64,
      scratch.projInv64,
      scratch.camWorld64,
      scratch.camWorldInv64,
    );
    if (!projected || projected.length < 4) return null;
    const x = ((1 + projected[0]) * width) / 2;
    const y = ((1 - projected[1]) * height) / 2;
    const viewY = projected[3];
    const radius = ((footprint / 2 + 0.65) * height) / viewY + 32;
    if (x + radius < panel.left || x - radius > panel.right || y + radius < panel.top) return null;
    const aimX = sidePanel ? Math.max(panel.left / 2, panel.left - radius) : x;
    const aimY = sidePanel ? y : Math.max(panel.top / 2, panel.top - radius);
    if (aimX >= x && aimY >= y) return null;
    return framePoint(r, { x: cx, y: cz }, cam, width, height, aimX, aimY);
  }

  function pickLandmark(r, x, y, w, h, cam) {
    const landmarks = r.landmarks;
    if (
      !landmarks?.size ||
      w <= 0 ||
      h <= 0 ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(w) ||
      !Number.isFinite(h)
    ) {
      return null;
    }
    ensureTerrainEpoch(r);

    // Drop stale landmarks whose thread was removed or whose stage model was replaced.
    for (const [thread, rec] of landmarkSynced) {
      const entry = landmarks.get(thread);
      if (!entry || entry.model?.group !== rec.group || entry.stage !== rec.stage || entry.neighbor !== rec.neighbor) {
        viewer.pick_landmark_remove(rec.id);
        landmarkSynced.delete(thread);
      }
    }

    syncCameraViewport(r, w, h, cam);
    const ndcX = (x / w) * 2 - 1;
    const ndcY = -(y / h) * 2 + 1;
    scratch.projInv.set(r.camera.projectionMatrixInverse.elements);
    scratch.camWorld.set(r.camera.matrixWorld.elements);

    const active = [];
    if (landmarkSpheres.length < landmarks.size * 4) {
      landmarkSpheres = growFloat32(landmarkSpheres, landmarks.size * 4);
    }
    let sphereLen = 0;
    for (const [thread, entry] of landmarks) {
      const g = entry.model?.group;
      if (!g) continue;
      g.updateMatrixWorld(true);
      const s = computeGroupSphere(g, "all");
      if (!s) continue;
      active.push([thread, entry, g]);
      landmarkSpheres[sphereLen++] = s[0];
      landmarkSpheres[sphereLen++] = s[1];
      landmarkSpheres[sphereLen++] = s[2];
      landmarkSpheres[sphereLen++] = s[3];
    }
    if (active.length === 0) return null;

    let candidates = null;
    if (viewer.pick_candidates) {
      candidates = viewer.pick_candidates(
        ndcX,
        ndcY,
        scratch.projInv,
        scratch.camWorld,
        landmarkSpheres.subarray(0, sphereLen),
      );
      let anyHit = false;
      for (let i = 0; i < candidates.length; i++) {
        if (candidates[i]) {
          anyHit = true;
          break;
        }
      }
      if (!anyHit) return null;
    }

    for (let i = 0; i < active.length; i++) {
      const [thread, entry, g] = active[i];
      const rec = landmarkSynced.get(thread);
      if (candidates && !candidates[i]) {
        // Ensure a moved landmark whose new sphere was missed cannot leave stale triangles behind.
        if (rec && rec.sig !== geometryStateSignature(g, "all")) {
          viewer.pick_landmark_remove(rec.id);
          landmarkSynced.delete(thread);
        }
        continue;
      }
      let id = landmarkIds.get(thread);
      if (id === undefined) {
        id = nextLandmarkId++;
        landmarkIds.set(thread, id);
        idToLandmark.set(id, thread);
      }
      const sig = geometryStateSignature(g, "all");
      if (rec && rec.group === g && rec.stage === entry.stage && rec.neighbor === entry.neighbor && rec.sig === sig) {
        continue;
      }
      const { positions, indices, frontIndexCount } = extractPickGeometry(g, scratch, {
        visibility: "all",
        respectIgnorePick: false,
        skipMatrixUpdate: true,
      });
      if (indices.length > 0) {
        viewer.pick_landmark_upsert(id, id, positions, indices, frontIndexCount);
      } else {
        viewer.pick_landmark_remove(id);
      }
      syncUploads += 1;
      landmarkSynced.set(thread, { id, group: g, stage: entry.stage, neighbor: entry.neighbor, sig });
    }

    const hitId = viewer.pick_landmark(ndcX, ndcY, scratch.projInv, scratch.camWorld);
    return hitId === undefined || hitId === null ? null : (idToLandmark.get(hitId) ?? null);
  }

  function screenHitsTrader(r, clientX, clientY, viewportW, viewportH, cam) {
    const g = r.traderShip?.group;
    if (
      !g?.visible ||
      viewportW <= 0 ||
      viewportH <= 0 ||
      !Number.isFinite(clientX) ||
      !Number.isFinite(clientY) ||
      !Number.isFinite(viewportW) ||
      !Number.isFinite(viewportH)
    ) {
      return false;
    }
    for (let p = g; p; p = p.parent) {
      if (!p.visible) return false;
    }
    ensureTerrainEpoch(r);

    syncCameraViewport(r, viewportW, viewportH, cam);
    g.updateMatrixWorld(true);
    const ndcX = (clientX / viewportW) * 2 - 1;
    const ndcY = -(clientY / viewportH) * 2 + 1;
    scratch.projInv.set(r.camera.projectionMatrixInverse.elements);
    scratch.camWorld.set(r.camera.matrixWorld.elements);

    const sphere = computeGroupSphere(g, "ancestors");
    if (!sphere) return false;
    if (viewer.pick_candidates) {
      scratch.traderSphere[0] = sphere[0];
      scratch.traderSphere[1] = sphere[1];
      scratch.traderSphere[2] = sphere[2];
      scratch.traderSphere[3] = sphere[3];
      const hit = viewer.pick_candidates(ndcX, ndcY, scratch.projInv, scratch.camWorld, scratch.traderSphere);
      if (!hit[0]) return false;
    }

    const sig = geometryStateSignature(g, "ancestors");
    if (!traderSynced || traderSynced.group !== g || traderSynced.sig !== sig) {
      const { positions, indices, frontIndexCount } = extractPickGeometry(g, scratch, {
        visibility: "ancestors",
        respectIgnorePick: false,
        skipMatrixUpdate: true,
      });
      if (indices.length > 0) {
        viewer.pick_trader_set(positions, indices, frontIndexCount);
      } else {
        viewer.pick_trader_clear();
      }
      syncUploads += 1;
      traderSynced = { group: g, sig };
    }
    return Boolean(viewer.pick_trader(ndcX, ndcY, scratch.projInv, scratch.camWorld));
  }

  function stats() {
    const [targets = 0, triangles = 0, bvhNodes = 0, queries = 0, hits = 0, bvhRebuilds = 0] =
      typeof viewer.pick_stats === "function" ? viewer.pick_stats() : [];
    return { targets, triangles, bvhNodes, queries, hits, bvhRebuilds, uploads: syncUploads };
  }

  function dispose() {
    synced.clear();
    landmarkSynced.clear();
    landmarkIds.clear();
    idToLandmark.clear();
    traderSynced = null;
    beaconSynced = null;
    lastTerrainRig = null;
  }

  return {
    onFrame,
    sync,
    reset,
    screenToBuildingId,
    screenToGrid,
    framePoint,
    frameFacing,
    pickLandmark,
    screenHitsTrader,
    stats,
    dispose,
  };
}

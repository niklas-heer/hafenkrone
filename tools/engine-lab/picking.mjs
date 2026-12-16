// Rust-backed 3D building picking for wgpu-streets and preview.
// Reuses the placed building, construction site, and Kontor beacon geometries
// in Rust without Three.js raycasting.

export const BEACON_PICK_KEY = 0xffff_fffe;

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

function mulMat4(a, b, out) {
  for (let col = 0; col < 4; col++) {
    const o = col * 4;
    const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
    out[o] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[o + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[o + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[o + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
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
  };
}

/**
 * Extracts world-space triangulated pick geometry from a building or beacon root,
 * matching ThreeIslandRenderer.screenToBuildingId filtering:
 * - Traverses all descendants (even when root or an intermediate group is hidden)
 * - Keeps meshes with visible === true, !userData.ignorePick, and layers 0 or 1
 * - Respects drawRange, material.side (FrontSide/BackSide/DoubleSide), and negative-scale winding
 */
export function extractPickGeometry(root, scratch = createPickScratch()) {
  root.updateMatrixWorld(true);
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
    if (
      obj.isMesh &&
      (obj === root || obj.visible) &&
      !obj.userData?.ignorePick &&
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
            const sub = instAttr.array.subarray(i * 16, i * 16 + 16);
            appendMeshWithMatrix(obj, mulMat4(wm, sub, scratch.instMat));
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

export function createBuildingPicker(viewer) {
  const synced = new Map();
  const scratch = createPickScratch();
  let beaconSynced = null;
  let lastTerrainRig = null;
  let gen = 0;
  let syncUploads = 0;

  function reset() {
    viewer.pick_clear();
    synced.clear();
    beaconSynced = null;
    lastTerrainRig = null;
  }

  /** Cheap per-frame hook to drop stale geometry immediately on island reload. */
  function onFrame(r) {
    if (lastTerrainRig !== null && r.terrainRig !== lastTerrainRig) {
      reset();
    }
  }

  let spheres = new Float32Array(0);
  function sync(r, candidates) {
    if (r.terrainRig !== lastTerrainRig) {
      if (lastTerrainRig !== null) reset();
      lastTerrainRig = r.terrainRig ?? null;
    }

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
    r.syncCamera(cam);
    const aspect = Math.max(0.1, viewportW / Math.max(1, viewportH));
    if (Math.abs(r.camera.aspect - aspect) > 1e-4) {
      r.camera.aspect = aspect;
      r.camera.updateProjectionMatrix();
    }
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

  function stats() {
    const [targets = 0, triangles = 0, bvhNodes = 0, queries = 0, hits = 0, bvhRebuilds = 0] =
      typeof viewer.pick_stats === "function" ? viewer.pick_stats() : [];
    return { targets, triangles, bvhNodes, queries, hits, bvhRebuilds, uploads: syncUploads };
  }

  function dispose() {
    synced.clear();
    beaconSynced = null;
    lastTerrainRig = null;
  }

  return {
    onFrame,
    sync,
    reset,
    screenToBuildingId,
    stats,
    dispose,
  };
}

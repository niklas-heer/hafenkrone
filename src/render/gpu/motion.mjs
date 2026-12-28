// Moving parts of finished buildings and construction sites. The Three models
// keep their own rigs and clocks. Parts that share one rigid motion become one
// mesh, and equal meshes on different buildings share one instanced draw.
import { identity, product, sphereInPlanes } from "./transforms.mjs";

export const MOTION_KEY_BASE = 0x40000000;
// The leaf cards of a moving crown share the poses of the crown itself.
const LEAF_KEY_OFFSET = 0x08000000;
const FLOATS = 20;
// Long and unrelated phases, so slow hoists, pauses and clocks show their movement.
const PHASES = [0, 0.37, 1.371, 2.9, 5.3, 9.7, 17.1, 31.3, 53.9, 97.7];
const HOURS = [2.3, 7.15, 12.6, 18.85, 22.4];
// Yard residents stay crisp up close and give way to street walkers further out.
const RESIDENT_DISTANCE = 26;
// Workers show their finest clothes when the camera is about this close to their building.
const CLOSE_SQ = 9 * 9;
const RESIDENT_DISTANCE_SQ = RESIDENT_DISTANCE * RESIDENT_DISTANCE;
// Keep casters just outside the view, because their shadows can reach into it.
const SHADOW_MARGIN = 4;

/** The council's houses and the exhibition stand in the bay without belonging to `state.buildings`.
 * Three.js poses them every frame, so they count as paused here. Their pieces show at any distance. */
const HARBOR = { type: "harbor", buildProgress: 100, paused: true };
export function harborModels(r) {
  const models = [];
  for (const [thread, { model }] of r.landmarks ?? []) models.push([`council-${thread}`, model, 3.2]);
  if (r.exhibition) models.push(["exhibition", r.exhibition, 4.2]);
  return models;
}

const opaque = mesh => mesh.isMesh && !mesh.isInstancedMesh && !mesh.isSkinnedMesh &&
  mesh.material && !Array.isArray(mesh.material) && !mesh.material.transparent &&
  !mesh.userData.architecture && !mesh.userData.transient && mesh.geometry?.attributes.position?.count > 0;

/** Split a model into rigid parts. Each part follows the matrix of `frame`,
 * and is drawn while all of its `gates` are visible. */
export function rigidParts(model, setProgress) {
  const root = model.group;
  const nodes = [];
  // Architecture is already merged into the town blocks.
  const collect = (node, villager) => {
    if (node.userData.architecture) return;
    villager ||= Boolean(node.userData.isVillager);
    nodes.push({ node, villager, matrix: null, visible: node.visible, moves: false,
      // The villager batch hides the group and draws its limbs, so ignore this flag.
      gated: !node.visible && !node.userData.isVillager });
    for (const child of node.children) collect(child, villager);
  };
  for (const child of root.children) collect(child, false);

  for (const [i, time] of PHASES.entries()) {
    setProgress?.(20 + 8 * i);
    model.animate(time, HOURS[i % HOURS.length]);
    for (const item of nodes) {
      const { node } = item;
      if (node.matrixAutoUpdate) node.updateMatrix();
      if (!item.matrix) item.matrix = node.matrix.elements.slice();
      else if (item.matrix.some((x,i) => x !== node.matrix.elements[i])) item.moves = true;
      if (node.visible !== item.visible && !node.userData.isVillager) item.gated = true;
    }
  }

  const info = new Map(nodes.map(item => [item.node, item]));
  const parts = new Map();
  for (const { node, villager } of nodes) {
    if (!opaque(node)) continue;
    const offset = { elements: identity() };
    const gates = [];
    let frame = null;
    for (let at = node; at !== root; at = at.parent) {
      const { moves, gated } = info.get(at);
      if (gated) gates.push(at);
      if (!frame && (moves || gated)) frame = at;
      if (!frame) product(offset.elements, at.matrix.elements, offset.elements);
    }
    // Fixed parts stay in the static mesh. Limbs and sheep on the second layer
    // are missing from it, so draw them here even when they never move.
    if (!frame && node.layers.mask & 1) continue;
    frame ??= root;
    let part = parts.get(frame);
    if (!part) parts.set(frame, part = { frame, gates, villager, meshes: [] });
    part.meshes.push([node, offset]);
  }
  return [...parts.values()];
}

function hash(verts, indices) {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (const words of [new Uint32Array(verts.buffer, verts.byteOffset, verts.length), indices]) {
    for (let i = 0; i < words.length; i++) {
      a = Math.imul(a ^ words[i], 16777619);
      b = Math.imul(b ^ (words[i] + i), 0x85ebca6b) ^ (b >>> 13);
    }
  }
  return `${verts.length}:${indices.length}:${a >>> 0}:${b >>> 0}`;
}

function bake(part, richGeometry, textureLayer) {
  return richGeometry(part.meshes.map(([mesh, worldMatrix]) =>
    [mesh, mesh.geometry.index?.array ?? null, { worldMatrix }]), textureLayer);
}

// Everyone in the same clothes shares the function that sculpts them.
const outfits = new WeakMap();
let outfitCount = 0;
function outfitOf(part) {
  const names = [];
  for (const [{ geometry }, { elements }] of part.meshes) {
    const { fine } = geometry.userData ?? {};
    if (!fine) return null;
    if (!outfits.has(fine)) outfits.set(fine, ++outfitCount);
    names.push(outfits.get(fine), ...elements);
  }
  return names.join();
}

/** The same limb from the finely sculpted figure. */
function bakeFine(part, richGeometry, textureLayer) {
  return richGeometry(part.meshes.map(([mesh, worldMatrix]) => {
    const geometry = mesh.geometry.userData.fine();
    const { material, userData, name, parent } = mesh;
    return [{ geometry, material, userData, name, parent }, geometry.index?.array ?? null, { worldMatrix }];
  }), textureLayer);
}

export function createMotion(viewer, richGeometry, textureLayer, stats = {}, leavesOn = null) {
  const CELL_SIZE = 10;
  const records = new Map();
  const batches = new Map();
  const cells = new Map();
  const freeKeys = [];
  let nextKey = MOTION_KEY_BASE;
  const bulk = typeof viewer.update_motion === "function";
  let ranges = new Uint32Array(512), poses = new Float32Array(512*FLOATS);
  const claimed = new WeakSet();
  const sphere = { center: {x:0, y:0, z:0}, radius:0 };
  const cellSphere = { center: {x:0, y:0, z:0}, radius:0 };

  function setMemberActive(member, on) {
    const active = member.batch.active;
    if (on) {
      if (member.activeIndex >= 0) return;
      member.activeIndex = active.length;
      active.push(member);
    } else if (member.activeIndex >= 0) {
      const last = active.pop();
      if (last !== member) {
        last.activeIndex = member.activeIndex;
        active[member.activeIndex] = last;
      }
      member.activeIndex = -1;
    }
  }

  function syncRecordActive(record) {
    const parts = record.parts;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      setMemberActive(part, record.visible && (!part.villager || record.resident) &&
        (part.close === undefined || part.close === record.close));
      part.batch.dirty = true;
    }
  }

  function cellKey(x, z) {
    return `${Math.floor(x / CELL_SIZE)},${Math.floor(z / CELL_SIZE)}`;
  }

  function attachCell(record) {
    const key = cellKey(record.entry.cx, record.entry.cz);
    let cell = cells.get(key);
    if (!cell) {
      cell = { key, records: [], dirtyBounds: true, hadVisible: false, cx: 0, cy: 0, cz: 0, radius: 0 };
      cells.set(key, cell);
    }
    record.cell = cell;
    record.cellIndex = cell.records.length;
    cell.records.push(record);
    cell.dirtyBounds = true;
  }

  function detachCell(record) {
    const cell = record.cell;
    if (!cell) return;
    const list = cell.records;
    const last = list.pop();
    if (last !== record) {
      last.cellIndex = record.cellIndex;
      list[record.cellIndex] = last;
    }
    record.cell = null;
    record.cellIndex = -1;
    if (!list.length) cells.delete(cell.key);
    else cell.dirtyBounds = true;
  }

  function refreshCellBounds(cell) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const list = cell.records;
    cell.far = false;
    for (let i = 0; i < list.length; i++) {
      const e = list[i].entry;
      if (e.reach) cell.far = true;
      const r = e.boundRadius + SHADOW_MARGIN;
      const x = e.cx, y = e.groundY + 1.4, z = e.cz;
      if (x - r < minX) minX = x - r;
      if (x + r > maxX) maxX = x + r;
      if (y - r < minY) minY = y - r;
      if (y + r > maxY) maxY = y + r;
      if (z - r < minZ) minZ = z - r;
      if (z + r > maxZ) maxZ = z + r;
    }
    cell.cx = (minX + maxX) * 0.5;
    cell.cy = (minY + maxY) * 0.5;
    cell.cz = (minZ + maxZ) * 0.5;
    const hx = (maxX - minX) * 0.5;
    const hy = (maxY - minY) * 0.5;
    const hz = (maxZ - minZ) * 0.5;
    cell.radius = Math.sqrt(hx * hx + hy * hy + hz * hz);
    cell.dirtyBounds = false;
  }

  function add(id, entry, building) {
    const { model } = entry;
    const parts = rigidParts(model, entry.setProgress);
    entry.setProgress?.(building.buildProgress);
    // Paused workshops never animate, so leave them in their resting pose.
    model.animate(entry.lastPose ?? 0);
    const record = { id, group: model.group, entry, parts: [], chain: [], visible: false, resident: false, close: false,
      time: undefined, facing: undefined, progress: undefined, seen: true, cell: null, cellIndex: -1 };
    const inChain = new Set([model.group]);
    const chain = [];
    const addAncestors = (node) => {
      if (!node || inChain.has(node)) return;
      addAncestors(node.parent);
      inChain.add(node);
      chain.push(node);
    };
    for (const part of parts) {
      addAncestors(part.frame);
      for (const [mesh] of part.meshes) claimed.add(mesh);
      const outfit = part.villager && outfitOf(part);
      if (outfit) {
        enlist(record, { ...part, close: false }, `rough:${outfit}`, () => bake(part, richGeometry, textureLayer));
        enlist(record, { ...part, close: true }, `fine:${outfit}`, () => bakeFine(part, richGeometry, textureLayer));
      } else {
        const mesh = bake(part, richGeometry, textureLayer);
        if (mesh.indices.length) enlist(record, part, hash(mesh.verts, mesh.indices), () => mesh);
      }
    }
    record.chain = chain;
    record.onlyResidents = record.parts.every(part => part.villager);
    records.set(id, record);
    if (record.parts.length) attachCell(record);
    return record;
  }

  /** Joins a rigid part with the equal parts of other buildings. The mesh is made when it is first seen. */
  function enlist(record, part, batchId, mesh) {
    let batch = batches.get(batchId);
    if (!batch) {
      batch = { id: batchId, key: freeKeys.pop() ?? nextKey++, mesh, members: [], active: [],
        data: new Float32Array(FLOATS), count: 0, dirty: true, leaves: null };
      const crowns = leavesOn ? part.meshes.filter(([mesh]) => mesh.material.userData?.leaves) : [];
      if (crowns.length) batch.leaves = leavesOn(crowns.map(([mesh, worldMatrix]) =>
        [mesh, mesh.geometry.index?.array ?? null, { worldMatrix }]));
      batches.set(batchId, batch);
    }
    const member = { ...part, record, batch, index: batch.members.length, activeIndex: -1 };
    batch.members.push(member);
    batch.dirty = true;
    record.parts.push(member);
  }

  function remove(id, record) {
    detachCell(record);
    for (const part of record.parts) {
      setMemberActive(part, false);
      const members = part.batch.members;
      const last = members.pop();
      if (last !== part) {
        last.index = part.index;
        members[part.index] = last;
      }
      part.batch.dirty = true;
    }
    records.delete(id);
  }

  /** Register new models before the static mesh is built, so nothing is drawn twice. */
  function sync(r, state) {
    for (const record of records.values()) record.seen = false;
    for (const building of state.buildings) {
      const entry = r.buildingEntries.get(building.id);
      if (!entry) continue;
      let record = records.get(building.id);
      if (record && record.group !== entry.model.group) {
        remove(building.id, record);
        record = undefined;
      }
      record ??= add(building.id, entry, building);
      record.entry = entry;
      record.building = building;
      record.seen = true;
    }
    for (const [id, model, boundRadius] of harborModels(r)) {
      let record = records.get(id);
      if (record && record.group !== model.group) {
        remove(id, record);
        record = undefined;
      }
      const { x, y, z } = model.group.position;
      record ??= add(id, { model, cx: x, groundY: y, cz: z, boundRadius, reach: Infinity }, HARBOR);
      record.building = HARBOR;
      record.seen = true;
    }
    for (const [id, record] of records) if (!record.seen) remove(id, record);
  }

  function pose(r, time, hour) {
    const {camera, camFrustum} = r;
    const camX = camera.position.x, camY = camera.position.y, camZ = camera.position.z;
    const planes = camFrustum.planes;
    const external = Number.isFinite(time);
    let posed = 0;
    for (const cell of cells.values()) {
      if (cell.dirtyBounds) refreshCellBounds(cell);
      const cdx = cell.cx - camX, cdy = cell.cy - camY, cdz = cell.cz - camZ;
      const maxReach = (cell.far ? Infinity : 70) + cell.radius;
      cellSphere.center.x = cell.cx;
      cellSphere.center.y = cell.cy;
      cellSphere.center.z = cell.cz;
      cellSphere.radius = cell.radius;
      const cellVisible = cdx * cdx + cdy * cdy + cdz * cdz < maxReach * maxReach &&
        (sphereInPlanes(planes, cell.cx, cell.cy, cell.cz, -cell.radius) || Boolean(r.castsIntoView?.(cellSphere)));
      if (!cellVisible) {
        if (!cell.hadVisible) continue;
        const list = cell.records;
        for (let i = 0; i < list.length; i++) {
          const record = list[i];
          if (record.visible) {
            record.visible = false;
            record.resident = false;
            syncRecordActive(record);
          }
        }
        cell.hadVisible = false;
        continue;
      }
      let anyVisible = false;
      const list = cell.records;
      for (let i = 0; i < list.length; i++) {
        const record = list[i];
        const id = record.id;
        const { entry, building, group } = record;
        const x = sphere.center.x = entry.cx;
        const y = sphere.center.y = entry.groundY + 1.4;
        const z = sphere.center.z = entry.cz;
        const radius = sphere.radius = entry.boundRadius + SHADOW_MARGIN;
        const dx = x - camX, dy = y - camY, dz = z - camZ;
        const distSq = dx * dx + dy * dy + dz * dz;
        const isHouse = building.type === "house" && !entry.isSite;
        const resident = !isHouse || distSq < RESIDENT_DISTANCE_SQ;
        const visible = distSq < (entry.reach ?? 4900) && (resident || !record.onlyResidents) &&
          (sphereInPlanes(planes, x, y, z, -radius) || Boolean(r.castsIntoView?.(sphere)));
        // A little slack, so nobody changes back and forth at the border.
        const close = distSq < (record.close ? CLOSE_SQ * 1.2 : CLOSE_SQ);
        const visChanged = visible !== record.visible || resident !== record.resident || close !== record.close;
        const appeared = visible && !record.visible;
        record.visible = visible;
        record.resident = resident;
        record.close = close;
        if (visible) anyVisible = true;
        let dirty = visChanged;
        if (visible) {
          const moved = record.facing !== entry.facing || record.progress !== building.buildProgress;
          // Houses share instanced villager batches; step them on a shared clock
          // so unchanged frames skip rewriting and uploading all shared house batches.
          const slowQuality = (r.qualityLevel ?? 0) >= 2;
          const hz = slowQuality
            ? (isHouse ? 5 : (distSq > 256 ? 10 : 15))
            : isHouse
              ? (distSq > 196 ? 10 : 20)
              : (distSq > 1024 ? 15 : distSq > 256 ? 30 : 0);
          const phase = isHouse || entry.reach ? 0 : (id * 0.61803398875) % 1;
          const due = (time === record.time && hour !== record.hour) || time !== record.time && (!hz || entry.isSite || appeared || record.time === undefined ||
            Math.floor(time * hz + phase) !== Math.floor(record.time * hz + phase));
          // Without a clock, Three has already posed the model.
          if (moved || due || appeared) {
            if (external && due && !building.paused && !building.onFire) entry.model.animate(time, hour);
            if (moved || appeared || record.time === undefined) group.updateWorldMatrix(false, false);
            const chain = record.chain;
            for (let c = 0; c < chain.length; c++) {
              const node = chain[c];
              if (node.matrixAutoUpdate) node.updateMatrix();
              node.matrixWorld.multiplyMatrices(node.parent.matrixWorld, node.matrix);
            }
            record.time = external ? time : undefined;
            record.hour = hour;
            record.facing = entry.facing;
            record.progress = building.buildProgress;
            dirty = true;
            posed++;
          }
        }
        if (visChanged) {
          syncRecordActive(record);
        } else if (dirty) {
          const parts = record.parts;
          for (let p = 0; p < parts.length; p++) parts[p].batch.dirty = true;
        }
      }
      cell.hadVisible = anyVisible;
    }

    let instances = 0, draws = 0, changed = false;
    for (const batch of batches.values()) {
      if (batch.dirty) { changed = true; write(batch); }
      instances += batch.count;
      if (batch.count) draws++;
    }
    // A single queue write replaces hundreds of small GPU uploads. Repack
    // unchanged ranges too, since another batch may have grown or disappeared.
    if (bulk && changed) {
      if (ranges.length < batches.size*4) ranges = new Uint32Array(batches.size*8);
      if (poses.length < instances*FLOATS*2) poses = new Float32Array(instances*FLOATS*4);
      let i=0, offset=0;
      for (const batch of batches.values()) {
        if (!batch.uploaded) continue;
        const end = batch.count * FLOATS;
        ranges[i++] = batch.key;
        ranges[i++] = batch.count;
        if (end) {
          poses.set(batch.data.subarray(0, end), offset);
          offset += end;
        }
        if (batch.leaves) {
          ranges[i++] = batch.key + LEAF_KEY_OFFSET;
          ranges[i++] = batch.count;
          if (end) {
            poses.set(batch.data.subarray(0, end), offset);
            offset += end;
          }
        }
      }
      viewer.update_motion(ranges.subarray(0,i),poses.subarray(0,offset));
    }
    stats.motion = { buildings: records.size, posed, batches: batches.size, draws, instances };
  }

  function write(batch) {
    batch.dirty = false;
    const members = batch.members;
    if (!members.length) {
      if (batch.uploaded) viewer.remove_instanced(batch.key);
      if (batch.uploaded && batch.leaves) viewer.remove_instanced(batch.key + LEAF_KEY_OFFSET);
      freeKeys.push(batch.key);
      batches.delete(batch.id);
      return;
    }
    const active = batch.active;
    const activeCount = active.length;
    if (batch.data.length < activeCount * FLOATS) {
      batch.data = new Float32Array(activeCount * 2 * FLOATS);
    }
    let at = 0;
    const buf = batch.data;
    for (let m = 0; m < activeCount; m++) {
      const member = active[m];
      const gates = member.gates;
      // A hidden chip or spark shrinks to a point but keeps its place. The parts
      // behind it then stay where they are, and so does the recorded draw list.
      let shown = 1;
      for (let g = 0; g < gates.length; g++) if (!gates[g].visible) shown = 0;
      // Plain loops are faster here than set() with a JavaScript array.
      const elements = member.frame.matrixWorld.elements;
      for (let i = 0; i < 12; i++) buf[at + i] = elements[i] * shown;
      for (let i = 12; i < 16; i++) buf[at + i] = elements[i];
      buf[at + 16] = buf[at + 17] = buf[at + 18] = 1;
      buf[at + 19] = 0;
      at += FLOATS;
    }
    const before = batch.count;
    batch.count = at / FLOATS;
    const data = batch.data.subarray(0, at);
    if (batch.uploaded) {
      if (!bulk && (at || before)) {
        viewer.update_instances(batch.key, data);
        if (batch.leaves) viewer.update_instances(batch.key + LEAF_KEY_OFFSET, data);
      }
    } else if (at) {
      // Upload a mesh when it first comes into view, then only its transforms.
      const { verts, indices } = batch.mesh();
      viewer.upload_instanced(batch.key, verts, indices, data);
      if (batch.leaves) {
        viewer.upload_instanced(batch.key + LEAF_KEY_OFFSET, batch.leaves.verts, batch.leaves.indices, data);
        batch.leaves = true;
      }
      batch.mesh = null;
      batch.uploaded = true;
      stats.uploads++;
    }
  }

  return { sync, pose, claims: mesh => claimed.has(mesh) };
}

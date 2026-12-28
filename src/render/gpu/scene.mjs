// Stream the complete scene, including districts outside today's frustum.
// Repack on edits so retired districts don't reappear in the GPU renderer.
import { identity, product } from "./transforms.mjs";
import { leafCards, shrinkCore } from "./leaves.mjs";
import { createMotion, harborModels } from "./motion.mjs";
import { meadowSeason } from "../threeSeasons.ts";
import {
  KIND_FOAM,
  KIND_CORE,
  KIND_SHADE,
  KIND_RIPPLE,
  KIND_STANDARD,
  KIND_TERRAIN,
  KIND_WATER,
  machineryGeometry,
  packInstances,
  richGeometry,
  sidewalksRich,
} from "./geometry.mjs";
import {
  collectUnbatchedParts,
  splitInstances,
  splitWorldGeometry,
} from "./spatial.mjs";

export { machineryGeometry, richGeometry, splitInstances, splitWorldGeometry };

const ROLE_OPAQUE = 0;
const ROLE_TERRAIN = 1;
const ROLE_WATER = 2;
const ROLE_FOAM = 3;
const ROLE_ROAD = 4;
const ROLE_LEAVES = 5;

const TERRAIN_KEY_BASE = 0x10000000;
const ROAD_KEY_BASE = 0x20000000;
const UNBATCHED_KEY_BASE = 0x30000000;
const HARBOR_KEY_BASE = 0x38000000;
const FOREST_INST_KEY_BASE = 0x10000000;
const NATURE_INST_KEY_BASE = 0x20000000;
const NATURE_NO_SHADOW_KEY_BASE = 0x28000000;
// Leaf cards live in their own range, so the renderer can pick their pipeline.
const FOREST_LEAF_KEY_BASE = 0x2c000000;
const NATURE_LEAF_KEY_BASE = 0x2e000000;
const WORLD_LEAF_KEY_BASE = 0x50000000;

function objects(r, state, includeFallbackTrees = true, rotors = true) {
  const props = [], fixtures = [];
  if (includeFallbackTrees) {
    for (const tile of state.tiles) {
      if (tile.terrain !== "forest" || tile.buildingId !== null) continue;
      props.push(tile.x, r.walkingHeight(tile.x, tile.y), tile.y, 2);
    }
    fixtures.push(...props);
  }
  for (const entry of r.buildingEntries.values()) {
    const {cx, groundY, cz, model, type, isSite} = entry;
    props.push(cx, groundY, cz, 3);
    if (isSite && includeFallbackTrees) fixtures.push(cx, groundY+.04, cz, 3);
    if (!rotors || type !== "windmill" || isSite) continue;
    const rotor = model.group.getObjectByName("windmill-rotor");
    if (!rotor) continue;
    rotor.updateWorldMatrix(true, false);
    const m = rotor.matrixWorld.elements;
    fixtures.push(m[12], m[13], m[14], 20 + Math.atan2(m[8], m[10]));
  }
  if (!props.every(Number.isFinite)) throw Error("Invalid props");
  return {props: new Float32Array(props), fixtures};
}


export function stream(viewer, partition = true, animate = false, nativeCells = true) {
  function uploadTrees(key, keys, verts, indices, data) {
    // The Rust path shares the mesh and transforms across all spatial cells.
    if (partition && nativeCells && viewer.upload_tree_cells) {
      const count = viewer.upload_tree_cells(key, verts, indices, data);
      for (let i = 0; i < count; i++) keys.add(key + i);
      stats.uploads += count;
      return key + count;
    }
    for (const cell of partition ? splitInstances(data) : [data]) {
      keys.add(key);
      viewer.upload_instanced(key++, verts, indices, cell);
      stats.uploads++;
    }
    return key;
  }
  function leavesOn(parts) {
    const sets = [true, false].map(needle => {
      const own = parts.filter(([m]) => (m.material.userData.leaves === "needle") === needle);
      return own.length ? leafCards(richGeometry(own, textureLayer), { needle, size: .30, fill: 1.8 }) : null;
    }).filter(Boolean);
    const verts = new Float32Array(sets.reduce((n, s) => n + s.verts.length, 0));
    const indices = new Uint32Array(sets.reduce((n, s) => n + s.indices.length, 0));
    let v = 0, i = 0;
    for (const set of sets) {
      verts.set(set.verts, v);
      for (const index of set.indices) indices[i++] = index + v / 12;
      v += set.verts.length;
    }
    return { verts, indices };
  }

  let chunks = new Map();
  // The chunks of the frame in progress. Those it does not name are removed.
  let next = chunks;
  let preparedRef = null;
  const splitGroups = new Map();
  let forestKeys = new Set();
  let natureKeys = new Set();
  let layout, forestHash, occupancyHash, terrainRef, siteSig, fixtures;
  let roadVersion, honorMask, buildingChildren, districtMode, blockRevision;
  let lastSeasonR = NaN, lastSeasonG = NaN, lastSeasonB = NaN, lastSeasonF = NaN;
  const canopyVersions = [];
  let motionTick, motionState, planning;
  let shipRoot, sailPosition, mooring, sailVersion, tied;
  const traderInst = new Float32Array(20);
  traderInst[16] = traderInst[17] = traderInst[18] = 1;
  traderInst[19] = 0;

  // Texture atlas allocator (layer 0 = built-in solid white in Rust)
  const texSize = typeof viewer.texture_size === "function" ? viewer.texture_size() : 256;
  const texLayers = new WeakMap();
  const bumpCaches = new WeakMap();
  let nextLayer = 1;
  const texCanvas = document.createElement("canvas");
  texCanvas.width = texCanvas.height = texSize;
  const texCtx = texCanvas.getContext("2d", { willReadFrequently: true });
  texCtx.imageSmoothingQuality = "high";

  const stats = { draws: 0, uploads: 0, triangles: 0, textures: 0 };

  // Draws only what needs scaling. Artwork of the right size is read directly.
  function pixelsOf(image) {
    const own = image.width === texSize && image.height === texSize && image.getContext?.("2d", { willReadFrequently: true });
    if (own) return own.getImageData(0, 0, texSize, texSize).data;
    texCtx.clearRect(0, 0, texSize, texSize);
    texCtx.drawImage(image, 0, 0, texSize, texSize);
    return texCtx.getImageData(0, 0, texSize, texSize).data;
  }

  function textureLayer(tex, bumpTex = null) {
    const isDrawable = src =>
      (typeof HTMLCanvasElement !== "undefined" && src instanceof HTMLCanvasElement) ||
      (typeof HTMLImageElement !== "undefined" && src instanceof HTMLImageElement) ||
      (typeof ImageBitmap !== "undefined" && src instanceof ImageBitmap) ||
      (typeof OffscreenCanvas !== "undefined" && src instanceof OffscreenCanvas);

    const img = isDrawable(tex?.image) ? tex.image : null;
    const bumpImg = isDrawable(bumpTex?.image) ? bumpTex.image : null;
    if (!img && !bumpImg) return 0;

    if (!bumpImg) {
      const cached = texLayers.get(img);
      if (cached !== undefined) return cached;
      if (nextLayer >= 64) return 0;
      const pixels = pixelsOf(img);
      const layer = nextLayer++;
      viewer.upload_texture(layer, new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
      texLayers.set(img, layer);
      stats.textures++;
      return layer;
    }

    let entry = bumpCaches.get(bumpImg);
    if (!entry) {
      entry = { plain: undefined, maps: new WeakMap() };
      bumpCaches.set(bumpImg, entry);
    }
    const cached = img ? entry.maps.get(img) : entry.plain;
    if (cached !== undefined) return cached;
    if (nextLayer >= 64) return 0;

    const pixels = img ? pixelsOf(img) : new Uint8ClampedArray(texSize * texSize * 4).fill(255);
    const bumpPixels = pixelsOf(bumpImg);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i + 3] = bumpPixels[i];
    }
    const layer = nextLayer++;
    viewer.upload_texture(layer, new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
    if (img) entry.maps.set(img, layer);
    else entry.plain = layer;
    stats.textures++;
    return layer;
  }

  const motion = animate ? createMotion(viewer, machineryGeometry, textureLayer, stats, leavesOn) : null;
  // Effects then draws only the water and glass of the council's houses and the exhibition.
  stats.richHarbor = Boolean(motion);
  let harborSig;
  let lampKeys = [];

  function syncWorld(key, version, role, build) {
    let chunk = chunks.get(key);
    if (!chunk || chunk.version !== version) {
      const { verts, indices, overviewCount } = build();
      if (indices.length) {
        viewer.upload_world(key, verts, indices, role);
        if (overviewCount !== undefined && overviewCount < indices.length) {
          viewer.set_world_overview?.(key, overviewCount);
        }
      } else {
        viewer.remove_world(key);
      }
      chunk = { version, triangles: indices.length / 3 };
      stats.uploads++;
    }
    next.set(key, chunk);
  }

  /** All panes of a harbour building light its deck and guests, also those that move with a raft. */
  function syncHarborLamps(harbor) {
    if (!viewer.set_lamps || (lampKeys.length === harbor.length && harbor.every(([, model], i) => lampKeys[i] === model.group.id))) return;
    harbor.forEach(([, model], i) => {
      if (lampKeys[i] === model.group.id) return;
      const panes = [];
      collectUnbatchedParts(model.group, panes, false);
      // The colour tells a pane apart. Its brightness is almost zero at noon.
      const { verts, indices } = richGeometry(panes.filter(([m]) => m.material.emissive?.getHex()), textureLayer);
      viewer.set_lamps(HARBOR_KEY_BASE + i, verts, indices);
    });
    for (let i = harbor.length; i < lampKeys.length; i++) viewer.set_lamps(HARBOR_KEY_BASE + i, new Float32Array(), new Uint32Array());
    lampKeys = harbor.map(([, model]) => model.group.id);
  }

  function syncWorldSplit(baseKey, version, role, build) {
    const prev = splitGroups.get(baseKey);
    if (prev && prev.version === version) {
      for (const entry of prev.entries) next.set(entry.key, entry.chunk);
      return;
    }
    const { verts, indices } = build();
    const entries = [];
    function record(key, triangles) {
      const chunk = { version, triangles };
      next.set(key, chunk);
      entries.push({ key, chunk });
      stats.uploads++;
    }
    if (partition && nativeCells && viewer.upload_world_cells) {
      const counts = viewer.upload_world_cells(baseKey, verts, indices, role);
      for (let i = 0; i < counts.length; i++) record(baseKey+i, counts[i]);
    } else {
      const parts = partition ? splitWorldGeometry(verts, indices) : [{verts, indices}];
      for (const [i, part] of parts.entries()) {
        viewer.upload_world(baseKey+i, part.verts, part.indices, role);
        record(baseKey+i, part.indices.length/3);
      }
    }
    splitGroups.set(baseKey, { version, entries });
  }

  function syncTerrain(t) {
    // The shaders tint the meadow by season, so the mesh only changes with the island.
    syncWorldSplit(TERRAIN_KEY_BASE, t, ROLE_TERRAIN, () => {
      const full = t.terrainChunks?.fullIndices ?? t.terrainMesh.geometry.index.array;
      return richGeometry([[t.terrainMesh, full, { kind: KIND_TERRAIN }]], textureLayer);
    });
    // A plain deep floor carries the open sea beyond the sculpted shelf.
    if (t.seabedMesh) syncWorld(5, t, ROLE_TERRAIN, () =>
      richGeometry([[t.seabedMesh, t.seabedMesh.geometry.index.array, { kind: KIND_TERRAIN }]], textureLayer)
    );
    syncWorld(3, t, ROLE_WATER, () =>
      richGeometry([[t.waterMesh, t.waterMesh.geometry.index.array, { kind: KIND_WATER }]], textureLayer)
    );
    syncWorld(4, t, ROLE_FOAM, () => {
      const foamParts = [];
      if (t.foamMesh?.geometry?.index) {
        foamParts.push([
          t.foamMesh,
          t.foamMesh.geometry.index.array,
          { kind: KIND_FOAM, layer: textureLayer(t.foamTexture), baseOpacity: 0.66 },
        ]);
      }
      if (t.rippleMesh?.geometry?.index) {
        foamParts.push([
          t.rippleMesh,
          t.rippleMesh.geometry.index.array,
          { kind: KIND_RIPPLE, layer: textureLayer(t.rippleTexture), baseOpacity: 0.44 },
        ]);
      }
      return richGeometry(foamParts, textureLayer);
    });
  }

  function syncBlock(mesh) {
    const { children } = mesh;
    if (!children.length) return;
    syncWorld(mesh.id + 10, children[0], ROLE_OPAQUE, () =>
      richGeometry(children.map(m => [m, m.geometry.index.array, { sightline: true, splitOverview: true }]), textureLayer)
    );
    // Every tree, hedge and window box in the town wears the same leaves.
    const leafy = children.filter(m => m.material?.userData?.leaves);
    if (leafy.length) syncWorld(WORLD_LEAF_KEY_BASE + mesh.id, children[0], ROLE_LEAVES, () => leavesOn(leafy.map(m => [m, m.geometry.index.array])));
  }

  /** Uploads ground and town in steps, ahead of the first frame. */
  function* prepare(r) {
    const t = r.terrainRig;
    if (!t) return;
    splitGroups.clear();
    next = chunks;
    syncTerrain(t);
    preparedRef = t;
    const blocks = [...r.blocks.entries()];
    for (const [i, { mesh }] of blocks.entries()) {
      if (i % 4 === 0) yield i / blocks.length;
      next = chunks;
      syncBlock(mesh);
    }
  }

  function syncTrader(r) {
    // Keep the hull in local space. The same model changes shape when the
    // crew gathers the sails and attaches the gangplank at the quay.
    if (!r.traderShip?.group) return;
    const shipGroup = r.traderShip.group;
    if (shipGroup.visible && shipRoot !== shipGroup) {
      sailPosition = shipGroup.getObjectByName("trader-main")?.geometry.attributes.position;
      mooring = shipGroup.getObjectByName("trader-mooring");
    }
    if (!shipGroup.visible) {
      if (shipRoot) viewer.remove_instanced(900);
      shipRoot = undefined;
    } else if (shipRoot !== shipGroup || sailVersion !== sailPosition?.version || tied !== mooring?.visible) {
      shipGroup.updateMatrixWorld(true);
      const parts = [];
      shipGroup.traverseVisible(obj => {
        if (
          obj.isMesh &&
          !obj.isInstancedMesh &&
          obj.material &&
          !Array.isArray(obj.material) &&
          !obj.material.transparent
        ) {
          const localMat = { elements: identity() };
          for (let part = obj; part !== shipGroup; part = part.parent) {
            product(localMat.elements,part.matrix.elements,localMat.elements);
          }
          parts.push([obj, obj.geometry?.index?.array ?? null, { worldMatrix: localMat }]);
        }
      });
      const { verts, indices } = richGeometry(parts, textureLayer);
      if (indices.length) {
        traderInst.set(shipGroup.matrixWorld.elements, 0);
        viewer.upload_instanced(900, verts, indices, traderInst);
        shipRoot = shipGroup;
        sailVersion = sailPosition?.version;
        tied = mooring?.visible;
        stats.uploads++;
      }
    } else {
      shipGroup.updateMatrixWorld(true);
      const els = shipGroup.matrixWorld.elements;
      let moved = false;
      for (let i = 0; i < 16; i++) {
        if (traderInst[i] !== els[i]) {
          moved = true;
          break;
        }
      }
      if (moved) {
        traderInst.set(els, 0);
        viewer.update_instances(900, traderInst);
      }
    }
  }

  function update(r, state, frame, district) {
    const start = performance.now();
    const before = stats.uploads;
    const t = r.terrainRig;

    const season = meadowSeason(state.tick);
    if (
      season.red !== lastSeasonR ||
      season.green !== lastSeasonG ||
      season.blue !== lastSeasonB ||
      season.frost !== lastSeasonF
    ) {
      lastSeasonR = season.red;
      lastSeasonG = season.green;
      lastSeasonB = season.blue;
      lastSeasonF = season.frost;
      viewer.set_season(season.red, season.green, season.blue, season.frost);
    }

    const canopies = r.forestLayer?.canopyGroup?.children;
    const canopyCount = canopies?.length ?? 0;
    let canopyChanged = canopyVersions.length !== canopyCount;
    if (!canopyChanged) {
      for (let i = 0; i < canopyCount; i++) {
        if (canopyVersions[i] !== (canopies[i].geometry?.attributes?.color?.version ?? 0)) {
          canopyChanged = true;
          break;
        }
      }
    }

    const curBuildingChildren = r.buildingGroup?.children?.length ?? 0;
    const curBlockRevision = r.blocks?.revision ?? 0;
    const harbor = motion && (r.landmarks?.size || r.exhibition) ? harborModels(r) : [];
    const curHarborSig = harbor.length ? harbor.map(([, model]) => model.group.id).join() : "";
    const forestChanged =
      terrainRef !== t ||
      forestHash !== r.forestHash ||
      planning !== r.forestPlanning ||
      canopyChanged;
    const curNatureHash = r.natureHash ?? r.occupancyHash;
    const natureChanged = terrainRef !== t || occupancyHash !== curNatureHash;
    const staticUnchanged =
      fixtures !== undefined &&
      preparedRef === null &&
      terrainRef === t &&
      roadVersion === r.roadTopologyVersion &&
      layout === r.lastBuildingLayoutHash &&
      honorMask === r.honorMask &&
      buildingChildren === curBuildingChildren &&
      blockRevision === curBlockRevision &&
      districtMode === Boolean(district) &&
      harborSig === curHarborSig &&
      !r.hasConstructionSites &&
      (!motion || motionState === state) &&
      !forestChanged &&
      !natureChanged;

    if (staticUnchanged) {
      motion?.pose(r, r.crowdCacheTimeSec, r.crowdCacheHour);
      syncTrader(r);
      return fixtures;
    }

    next = new Map();
    // Two islands can have the same topology version and building layout.
    if (terrainRef !== t && preparedRef !== t) splitGroups.clear();
    preparedRef = null;

    // 1. Terrain, Water & Coastal Surf/Foam (synced on terrain rebuild or seasonal recolor)
    if (t) syncTerrain(t);

    // 2. Road networks (with real cobblestone/dirt textures; flat on terrain, never cast shadows)
    syncWorldSplit(ROAD_KEY_BASE, r.roadTopologyVersion, ROLE_ROAD, () => {
      const parts = [], all = { intersectsBox: () => true };
      const networks = new Set([...r.roadNetworks.values()].map(item => item.network));
      for (const net of networks) {
        net.cullToFrusta?.(all, all);
        for (const m of net.group.children) {
          const g = m.geometry;
          parts.push([m, g.index.array.subarray(0, g.drawRange.count)]);
        }
      }
      return richGeometry(parts, textureLayer);
    });

    // 3. District stone footways (textured with cobblestone; flat on terrain)
    if (district) {
      const cobbleLayer = textureLayer(r.mats?.cobble?.map);
      syncWorld(0xffffffff, r.roadTopologyVersion, ROLE_ROAD, () => sidewalksRich(state, r, cobbleLayer));
    }

    // 4. Incremental town blocks (unchanged blocks stay on the GPU)
    for (const { mesh } of r.blocks.entries()) syncBlock(mesh);
    const leafParts = [];

    // 5. Unbatched building meshes (construction sites, small buildings, piers, landmarks)
    if (motion && (harborSig !== curHarborSig || motionState !== state || terrainRef !== t || layout !== r.lastBuildingLayoutHash || r.hasConstructionSites)) {
      motion.sync(r, state);
      motionTick = state.tick;
      motionState = state;
      harborSig = curHarborSig;
    }
    let curSiteSig = `${r.lastBuildingLayoutHash}:${r.honorMask}:${curBuildingChildren}`;
    if (r.hasConstructionSites) {
      for (const entry of r.buildingEntries.values()) {
        if (entry.isSite) curSiteSig += `:${entry.x},${entry.y}`;
      }
    }
    syncWorldSplit(UNBATCHED_KEY_BASE, curSiteSig, ROLE_OPAQUE, () => {
      const parts = [];
      collectUnbatchedParts(r.buildingGroup, parts, true, motion?.claims);
      if (!stats.effects) collectUnbatchedParts(r.honors?.group, parts, false);
      return richGeometry(parts, textureLayer);
    });

    // Every house in the bay is its own chunk, so it drops its small fittings in the overview.
    harbor.forEach(([, model], i) => {
      const parts = [];
      // The leaves need the same parts, but only when the model changed.
      const standing = () => {
        if (!parts.length) collectUnbatchedParts(model.group, parts, false, motion.claims);
        return parts;
      };
      const leafy = () => standing().filter(([m]) => m.material?.userData?.leaves);
      syncWorld(HARBOR_KEY_BASE + i, model.group.id, ROLE_OPAQUE, () =>
        richGeometry(standing().map(([m, index, options]) => [m, index, { ...options, splitOverview: true }]), textureLayer));
      syncWorld(HARBOR_KEY_BASE + 8 + i, model.group.id, ROLE_LEAVES, () => leavesOn(leafy()));
    });
    syncHarborLamps(harbor);

    // The renderer stores the island clock of the current frame here. It stands
    // still on pause. With ?cpu=legacy it stays NaN and Three poses the models.
    motion?.pose(r, r.crowdCacheTimeSec, r.crowdCacheHour);

    syncWorldSplit(WORLD_LEAF_KEY_BASE - 0x1000000, curSiteSig, ROLE_LEAVES, () => {
      collectUnbatchedParts(r.buildingGroup, leafParts, true, motion?.claims);
      return leavesOn(leafParts.filter(([m]) => m.material?.userData?.leaves));
    });

    for (const key of chunks.keys()) {
      if (!next.has(key)) viewer.remove_world(key);
    }

    // 6. Ground wear (courtyard paving & worn earth around buildings)
    if (t?.groundWear?.image?.data && (terrainRef !== t || layout !== r.lastBuildingLayoutHash || siteSig !== curSiteSig)) {
      const gw = t.groundWear.image;
      viewer.upload_ground_wear(gw.width, gw.height, gw.data);
    }

    // 7. Real sculpted GPU-instanced forest trees & natural ground details
    if (forestChanged) {
      const all = { intersectsBox: () => true };
      const nextForest = new Set();
      let key = FOREST_INST_KEY_BASE;
      let leafKey = FOREST_LEAF_KEY_BASE;

      if (r.forestLayer) {
        r.forestLayer.cullToFrusta?.(all, all);
        const seen = new Set();
        const addForestGroup = (grp, isCanopy) => {
          if (!grp) return;
          grp.traverse(obj => {
            if (!obj.isInstancedMesh || seen.has(obj)) return;
            seen.add(obj);
            const crown = isCanopy || obj.name.includes("foliage");
            const sway = crown ? 0.024 : 0.0;
            const spruce = crown && /spruce/i.test(obj.name);
            const needle = spruce || (crown && /pine/i.test(obj.name));
            const kind = crown ? KIND_CORE : KIND_STANDARD;
            const mesh = richGeometry([[obj, obj.geometry.index?.array ?? null, { kind }]], textureLayer);
            if (!mesh.indices.length) return;
            const poses = packInstances(obj, sway);
            if (crown) {
              const cards = leafCards(mesh, spruce ? { needle, size: .27, fill: 2.3, droop: .62 } : needle ? { needle, size: .23, fill: 3.4, tuft: true } : { size: .44, fill: 1.9 });
              leafKey = uploadTrees(leafKey, nextForest, cards.verts, cards.indices, poses);
              shrinkCore(mesh, spruce ? .075 : needle ? .085 : .06);
            }
            key = uploadTrees(key, nextForest, mesh.verts, mesh.indices, poses);
          });
        };
        addForestGroup(r.forestLayer.group, false);
        addForestGroup(r.forestLayer.canopyGroup, true);
      }

      for (const oldKey of forestKeys) {
        if (!nextForest.has(oldKey)) viewer.remove_instanced(oldKey);
      }
      forestKeys = nextForest;
      forestHash = r.forestHash;
      planning = r.forestPlanning;
      canopyVersions.length = canopyCount;
      for (let i = 0; i < canopyCount; i++) {
        canopyVersions[i] = canopies[i].geometry?.attributes?.color?.version ?? 0;
      }
    }

    if (natureChanged) {
      const all = { intersectsBox: () => true };
      const nextNature = new Set();
      let shadowKey = NATURE_INST_KEY_BASE;
      let plainKey = NATURE_NO_SHADOW_KEY_BASE;
      let leafKey = NATURE_LEAF_KEY_BASE;

      if (r.natureLayer?.group) {
        r.natureLayer.cullToFrusta?.(all, all);
        const swaySet = new Set(r.natureLayer.swayMeshes ?? []);
        r.natureLayer.group.traverse(obj => {
          // The renderer grows its own grass and flowers on the terrain mesh.
          if (!obj.isInstancedMesh || swaySet.has(obj)) return;
          const leafy = obj.material.userData.leaves;
          const mesh = richGeometry([[obj, obj.geometry.index?.array ?? null, { kind: leafy ? KIND_CORE : KIND_STANDARD }]], textureLayer);
          if (!mesh.indices.length) return;
          const poses = packInstances(obj, 0);
          if (leafy) {
            const cards = leafCards(mesh, { size: .72, fill: 2.1 });
            leafKey = uploadTrees(leafKey, nextNature, cards.verts, cards.indices, poses);
            shrinkCore(mesh, .10);
          }
          if (obj.castShadow) {
            shadowKey = uploadTrees(shadowKey, nextNature, mesh.verts, mesh.indices, poses);
          } else {
            plainKey = uploadTrees(plainKey, nextNature, mesh.verts, mesh.indices, poses);
          }
        });
      }

      for (const oldKey of natureKeys) {
        if (!nextNature.has(oldKey)) viewer.remove_instanced(oldKey);
      }
      natureKeys = nextNature;
      occupancyHash = curNatureHash;
    }

    syncTrader(r);

    const changed = before !== stats.uploads || chunks.size !== next.size || terrainRef !== t;
    chunks = next;
    terrainRef = t;
    siteSig = curSiteSig;
    roadVersion = r.roadTopologyVersion;
    honorMask = r.honorMask;
    buildingChildren = curBuildingChildren;
    blockRevision = curBlockRevision;
    districtMode = Boolean(district);
    harborSig = curHarborSig;

    if (changed || layout !== r.lastBuildingLayoutHash || !fixtures) {
      fixtures = objects(r, state, !r.forestLayer, !motion).fixtures;
      layout = r.lastBuildingLayoutHash;
      stats.uploadMs = performance.now() - start;
      stats.triangles = [...chunks.values()].reduce((sum, c) => sum + c.triangles, 0);
    }

    return fixtures;
  }

  return { prepare, update, stats, textureLayer };
}

export function project(camera) {
  return product(new Array(16), camera.projectionMatrix.elements, camera.matrixWorldInverse.elements);
}

// Dev-only adapter. Read the CPU copies, including districts outside today's frustum.
// Repack on edits so retired districts don't reappear in the alternative renderer.
export function pack(r, state) {
  const t = r.terrainRig;
  const all = { intersectsBox: () => true };
  const networks = new Set([...r.roadNetworks.values()].map(item => item.network));
  for (const net of networks) net.cullToFrusta(all, all);
  r.mergedTown.cull(all, null);

  const waterStart = t.terrainMesh.geometry.attributes.position.count;
  const waterEnd = waterStart + t.waterMesh.geometry.attributes.position.count;
  const parts = [[t.terrainMesh, t.terrainChunks.fullIndices],
    [t.waterMesh, t.waterMesh.geometry.index.array]];
  const add = mesh => {
    const g = mesh.geometry;
    parts.push([mesh, g.index.array.subarray(0, g.drawRange.count)]);
  };
  for (const net of networks) net.group.children.forEach(add);
  const baseCount = parts.reduce((sum, [, indices]) => sum + indices.length, 0);
  r.mergedTown.group.children.forEach(add);

  return {...geometry(parts, t), ...objects(r, state), baseCount, waterStart, waterEnd};
}

const swatches = new WeakMap();
function geometry(parts, t) {
  const count = parts.reduce((sum, [m]) => sum + m.geometry.attributes.position.count, 0);
  const verts = new Float32Array(count * 6);
  const indices = new Uint32Array(parts.reduce((sum, [, idx]) => sum + idx.length, 0));
  let base = 0, at = 0;
  const swatch = document.createElement("canvas");
  swatch.width = swatch.height = 1;
  const ctx = swatch.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  for (const [m, idx] of parts) {
    const {position:p, normal:n, color:c} = m.geometry.attributes;
    const paint = m.material.color.clone();
    if (m.userData.tint !== undefined) paint.multiply(paint.clone().setHex(m.userData.tint));
    const image = m.material.map?.image;
    if (image && m !== t.terrainMesh && m !== t.waterMesh) {
      if (!swatches.has(image)) {
        ctx.clearRect(0,0,1,1);
        ctx.drawImage(image, 0,0,1,1);
        const [red,green,blue] = ctx.getImageData(0,0,1,1).data;
        swatches.set(image, paint.clone().setRGB(red/255,green/255,blue/255).convertSRGBToLinear());
      }
      paint.multiply(swatches.get(image));
    }
    for (let j = 0; j < p.count; j++) {
      const d = (base+j)*6;
      verts[d] = p.getX(j);
      verts[d+1] = p.getY(j);
      verts[d+2] = p.getZ(j);
      const shade = .49 + .58 * Math.max(0, -.42*n.getX(j)+.8*n.getY(j)+.42*n.getZ(j));
      verts[d+3] = shade * (c ? c.getX(j) : 1) * paint.r;
      verts[d+4] = shade * (c ? c.getY(j) : 1) * paint.g;
      verts[d+5] = shade * (c ? c.getZ(j) : 1) * paint.b;
    }
    for (const i of idx) indices[at++] = base+i;
    base += p.count;
  }
  for (let i=0; i<verts.length; i++) if (!Number.isFinite(verts[i])) throw Error("Invalid vertex");
  for (let i=0; i<indices.length; i++) if (indices[i]>=count) throw Error("Invalid index");
  return {verts, indices};
}

function objects(r, state) {

  const props = [], fixtures = [];
  for (const tile of state.tiles) {
    if (tile.terrain !== "forest" || tile.buildingId !== null) continue;
    props.push(tile.x, r.walkingHeight(tile.x, tile.y), tile.y, 2);
  }
  fixtures.push(...props);
  for (const entry of r.buildingEntries.values()) {
    const {cx, groundY, cz, model, type, isSite} = entry;
    props.push(cx, groundY, cz, 3);
    if (isSite) fixtures.push(cx, groundY+.04, cz, 3);
    if (type !== "windmill" || isSite) continue;
    const rotor = model.group.getObjectByName("windmill-rotor");
    rotor.updateWorldMatrix(true, false);
    const m = rotor.matrixWorld.elements;
    fixtures.push(m[12], m[13], m[14], 20 + Math.atan2(m[8], m[10]));
  }
  if (!props.every(Number.isFinite)) throw Error("Invalid props");
  return {props: new Float32Array(props), fixtures};
}

// A TownBlocks flush replaces the children of each changed 12x12 district.
// Keep other buffers alive, even when a construction site becomes a house.
export function stream(viewer) {
  let chunks = new Map(), layout, forest, fixtures;
  const stats = { draws:0, uploads:0, triangles:0 };
  function update(r, state, frame) {
    const start = performance.now();
    const before = stats.uploads;
    const t = r.terrainRig;
    const next = new Map();
    function sync(key, version, parts) {
      let chunk = chunks.get(key);
      if (!chunk || chunk.version !== version) {
        const {verts, indices} = geometry(parts(), t);
        if (indices.length) viewer.upload(key, verts, indices);
        else viewer.remove(key);
        chunk = {version, triangles:indices.length/3};
        stats.uploads++;
      }
      next.set(key,chunk);
    }
    sync(0, t, () => [[t.terrainMesh, t.terrainChunks.fullIndices],
      [t.waterMesh, t.waterMesh.geometry.index.array]]);
    frame[18] = t.terrainMesh.geometry.attributes.position.count;
    frame[19] = frame[18] + t.waterMesh.geometry.attributes.position.count;
    sync(1, r.roadTopologyVersion, () => {
      const parts = [], all = {intersectsBox: () => true};
      const networks = new Set([...r.roadNetworks.values()].map(item => item.network));
      for (const net of networks) {
        net.cullToFrusta(all,all);
        for (const m of net.group.children) {
          const g = m.geometry;
          parts.push([m, g.index.array.subarray(0,g.drawRange.count)]);
        }
      }
      return parts;
    });
    for (const {mesh} of r.blocks.entries()) {
      if (mesh.children.length) sync(mesh.id+2, mesh.children[0],
        () => mesh.children.map(m => [m,m.geometry.index.array]));
    }
    for (const key of chunks.keys()) if (!next.has(key)) viewer.remove(key);
    const changed = before !== stats.uploads || chunks.size !== next.size;
    chunks = next;
    if (changed || layout !== r.lastBuildingLayoutHash || forest !== r.forestHash) {
      fixtures = objects(r, state).fixtures;
      layout = r.lastBuildingLayoutHash;
      forest = r.forestHash;
      stats.uploadMs = performance.now()-start;
      stats.triangles = [...chunks.values()].reduce((sum,c) => sum+c.triangles,0);
    }
    return fixtures;
  }
  return {update,stats};
}

export function project(camera) {
  return camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).toArray();
}

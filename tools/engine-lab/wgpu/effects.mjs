import { AdditiveBlending, ConeGeometry, FrontSide, InstancedMesh, Matrix4, Sphere } from "three";

// The four procedural wake textures and the lantern pool have white RGB
// and a varying alpha mask. Store coverage in the shared sRGB atlas so the
// ordinary artwork's alpha channel remains available for material relief.
export function coveragePixels(data) {
  const pixels = new Uint8ClampedArray(data.length);
  for (let i=0; i<data.length; i+=4) {
    const x = data[i+3]/255;
    const value = 255*(x<=.0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055);
    pixels[i] = pixels[i+1] = pixels[i+2] = value;
    pixels[i+3] = 255;
  }
  return pixels;
}

const noIndices = new Uint32Array(0), noVertices = new Float32Array(0);
const STRIDE = 24, COMMAND = 6;
function grow(buffer, need) {
  if (need <= buffer.length) return buffer;
  const next = new buffer.constructor(Math.max(need,buffer.length*2));
  next.set(buffer);
  return next;
}

export function packVertices(g, buffer) {
  const {position:p, normal:n, uv, color:c} = g.attributes;
  for (let i=0, j=0; i<p.count; i++,j+=12) {
    buffer[j] = p.getX(i);
    buffer[j+1] = p.getY(i);
    buffer[j+2] = p.getZ(i);
    buffer[j+3] = n?.getX(i) ?? 0;
    buffer[j+4] = n?.getY(i) ?? 1;
    buffer[j+5] = n?.getZ(i) ?? 0;
    buffer[j+6] = uv?.getX(i) ?? 0;
    buffer[j+7] = uv?.getY(i) ?? 0;
    buffer[j+8] = c?.getX(i) ?? 1;
    buffer[j+9] = c?.getY(i) ?? 1;
    buffer[j+10] = c?.getZ(i) ?? 1;
    buffer[j+11] = c?.itemSize === 4 ? c.getW(i) : 1;
  }
  return buffer;
}

export function islandEffects(viewer, r, stats, textureLayer) {
  viewer.init_effects();
  const meshes = new Map(), masks = new WeakMap();
  const matrix = new Matrix4(), sphere = new Sphere();
  let poses = new Float32Array(512*STRIDE), draws = new Uint32Array(128*COMMAND);
  let count, commands;
  const objects = [];
  const lamp = new Float32Array(4);
  const info = stats.effects = {uploads:0, draws:0, instances:0, bytes:0, groups:{}};

  const fires = new InstancedMesh(new ConeGeometry(.42,1.1,7),r.fireMat,32);
  fires.name = "burning-buildings";
  fires.frustumCulled = false;
  function layer(map, transparent) {
    if (!map?.image) return 0;
    if (!map.isDataTexture && !(transparent && map.image instanceof HTMLCanvasElement)) return textureLayer(map);
    if (!masks.has(map)) {
      const {width,height} = map.image;
      const data = map.image.data ?? map.image.getContext("2d").getImageData(0,0,width,height).data;
      const image = document.createElement("canvas");
      image.width = width;
      image.height = height;
      image.getContext("2d").putImageData(new ImageData(coveragePixels(data),width,height),0,0);
      masks.set(map, -textureLayer({image}));
    }
    return masks.get(map);
  }

  function upload(g) {
    const {position, normal, color, uv} = g.attributes;
    const stamp = position.version + (normal?.version ?? 0) + (color?.version ?? 0) + (uv?.version ?? 0);
    let mesh = meshes.get(g);
    if (!mesh || mesh.index !== g.index || mesh.version !== g.index?.version || mesh.positions !== position) {
      const indices = g.index ? new Uint32Array(g.index.array) : Uint32Array.from({length:position.count},(_,i)=>i);
      mesh = {positions:position, index:g.index, version:g.index?.version, stamp,
        vertices:new Float32Array(position.count*12), size:indices.length};
      meshes.set(g,mesh);
      viewer.effect_mesh(g.id,packVertices(g,mesh.vertices),indices);
      info.uploads++;
    } else if (mesh.stamp !== stamp) {
      viewer.effect_mesh(g.id,packVertices(g,mesh.vertices),noIndices);
      mesh.stamp = stamp;
      info.uploads++;
    }
    mesh.last = stats.draws;
    return mesh.size;
  }

  function add(obj) {
    const g = obj.geometry, m = obj.material;
    if (!g?.attributes.position || !m?.visible || m.opacity <= 0 ||
        !(obj.isMesh || obj.isLineSegments || obj.isPoints) || (obj.isInstancedMesh && !obj.count)) return;
    if (obj.frustumCulled && !obj.isInstancedMesh && !obj.isLineSegments) {
      if (!g.boundingSphere) g.computeBoundingSphere();
      sphere.copy(g.boundingSphere).applyMatrix4(obj.matrixWorld);
      if (!r.camFrustum.intersectsSphere(sphere)) return;
    }
    objects.push(obj);
  }
  function collect(root, filter=add) {
    if (!root?.visible) return;
    root.updateWorldMatrix(true,true);
    root.traverseVisible(filter);
  }
  const beacon = obj => { if (obj.renderOrder > 4.5) add(obj); };
  const order = (a,b) => a.renderOrder-b.renderOrder || a.id-b.id;
  function submit(obj) {
    const g = obj.geometry, m = obj.material;
    const start = g.drawRange.start;
    const len = Math.min(g.drawRange.count,upload(g)-start);
    if (len <= 0) return;
    const size = obj.isInstancedMesh ? obj.count : 1;
    const colors = obj.instanceColor?.array;
    const opacity = g.attributes.aSmokeOpacity?.array;
    const lit = Number(Boolean(m.isMeshStandardMaterial || m.isMeshPhongMaterial));
    const additive = Number(m.blending === AdditiveBlending);
    const tex = layer(m.map,m.transparent);
    const name = obj.renderOrder === 4.7 ? "lighthouse-beam" :
      obj === r.terrainRig?.sparkleMesh ? "water-sparkles" : obj.name || obj.parent?.name || "details";
    info.groups[name] = (info.groups[name] ?? 0)+size;
    draws = grow(draws,(commands+1)*COMMAND);
    const j = commands++*COMMAND;
    draws[j] = g.id;
    draws[j+1] = obj.isPoints ? 3 : obj.isLineSegments ? 2 : m.transparent ? 1 : 0;
    draws[j+2] = count;
    draws[j+3] = size;
    draws[j+4] = start;
    draws[j+5] = len;
    poses = grow(poses,(count+size)*STRIDE);
    for (let i=0; i<size; i++) {
      const k = count++*STRIDE;
      if (obj.isInstancedMesh) {
        obj.getMatrixAt(i,matrix);
        matrix.premultiply(obj.matrixWorld);
        poses.set(matrix.elements,k);
      } else poses.set(obj.matrixWorld.elements,k);
      poses[k+16] = m.color.r*(colors?.[i*3] ?? 1);
      poses[k+17] = m.color.g*(colors?.[i*3+1] ?? 1);
      poses[k+18] = m.color.b*(colors?.[i*3+2] ?? 1);
      poses[k+19] = m.opacity*(opacity?.[i] ?? 1);
      poses[k+20] = tex;
      poses[k+21] = lit;
      poses[k+22] = opacity ? 1 : m.side === FrontSide && obj.isMesh ? -1 : 0;
      poses[k+23] = additive;
    }
  }

  return (state,time) => {
    count = commands = objects.length = 0;
    info.groups = {};
    collect(r.bay.group);
    for (const bird of r.seagulls) collect(bird.model.group);
    collect(r.kontorBeacon?.wrapper,beacon);
    collect(r.fleetShips.group);
    collect(r.festival.mesh);
    collect(r.life);
    collect(r.honors.group);
    collect(r.exhibition?.group);
    for (const entry of r.landmarks.values()) collect(entry.model.group);
    collect(r.lanterns);
    collect(r.followRing);
    collect(r.terrainRig?.starsMesh);
    collect(r.terrainRig?.sparkleMesh);
    collect(r.buildGridGroup);
    collect(r.siteGroup);
    collect(r.overlayGroup);
    collect(r.delivery);
    fires.count = 0;
    for (const b of state.buildings) {
      if (!b.onFire || fires.count >= fires.instanceMatrix.count) continue;
      const e = r.buildingEntries.get(b.id);
      if (!e) continue;
      matrix.makeScale(1,.85+.25*Math.sin(time*15+b.id),1).setPosition(e.cx,e.groundY+1.65,e.cz);
      fires.setMatrixAt(fires.count++,matrix);
    }
    if (fires.count) collect(fires);
    const smoke = r.smokePool.group.children[0];
    if (smoke?.visible) {
      smoke.renderOrder = 4.8;
      collect(smoke);
    }
    objects.sort(order);
    for (const obj of objects) submit(obj);
    if (stats.draws % 120 === 0) {
      for (const [g,mesh] of meshes) if (stats.draws-mesh.last >= 120) {
        viewer.effect_mesh(g.id,noVertices,noIndices);
        meshes.delete(g);
      }
    }
    info.draws = commands;
    info.instances = count;
    info.bytes = 4*(count*STRIDE+commands*COMMAND);
    const light = r.kontorBeacon?.nightRig.light;
    if (light) {
      const m = light.matrixWorld.elements;
      lamp[0] = m[12]; lamp[1] = m[13]; lamp[2] = m[14]; lamp[3] = light.intensity;
    } else lamp.fill(0);
    viewer.effect_frame(poses.subarray(0,count*STRIDE),draws.subarray(0,commands*COMMAND),lamp);
  };
}

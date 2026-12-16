import { identity, product, sphereInPlanes, worldSphere } from "../transforms.mjs";

// Numeric tags of the host material descriptors.
const AdditiveBlending = 2, FrontSide = 0;
// Geometry IDs from the scene grow from zero. Reserve the high end for
// effects that live entirely in the WebGPU renderer.
const FLAME = 0xffff_ffff;

function uploadFlame(viewer) {
  const vertices = new Float32Array(9*12);
  const indices = new Uint32Array(7*6);
  for (let i=0; i<9; i++) {
    const a = i * (2*Math.PI/7);
    const x = i<7 ? .42*Math.sin(a) : 0;
    const z = i<7 ? .42*Math.cos(a) : 0;
    vertices.set([x, i===7 ? .55 : -.55, z, 0,1,0, 0,0, 1,1,1,1], i*12);
    if (i<7) indices.set([i,(i+1)%7,7, (i+1)%7,i,8], i*6);
  }
  viewer.effect_mesh(FLAME,vertices,indices);
}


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
// The low two bits of a command kind select its pipeline. These flags match effects.rs.
const CASTS = 4, OFFSCREEN = 8;
function grow(buffer, need) {
  if (need <= buffer.length) return buffer;
  const next = new buffer.constructor(Math.max(need,buffer.length*2));
  next.set(buffer);
  return next;
}

// WebGPU points are always one pixel wide. Give each point four vertices whose
// normals hold the corner, and let the shader expand them in screen space.
export function packVertices(g, buffer, points=false) {
  const {position:p, normal:n, uv, color:c} = g.attributes;
  const copies = points ? 4 : 1;
  for (let v=0, j=0; v<p.count*copies; v++,j+=12) {
    const i = Math.floor(v/copies);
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
    if (points) {
      buffer[j+6] = v & 1;
      buffer[j+7] = (v >> 1) & 1;
      buffer[j+3] = buffer[j+6]*2-1;
      buffer[j+4] = buffer[j+7]*2-1;
      buffer[j+5] = 0;
    }
  }
  return buffer;
}

function pointIndices(count) {
  const indices = new Uint32Array(count*6);
  for (let i=0; i<count; i++) indices.set([4*i,4*i+1,4*i+2, 4*i+2,4*i+1,4*i+3],6*i);
  return indices;
}

export function islandEffects(viewer, r, stats, textureLayer) {
  viewer.init_effects();
  const meshes = new Map(), masks = new WeakMap(), sprites = new WeakMap();
  const sphere = { center: {x:0, y:0, z:0}, radius:0 };
  let poses = new Float32Array(512*STRIDE), draws = new Uint32Array(128*COMMAND);
  let count, commands;
  const objects = [], casts = new Set(), offscreen = new Set();
  const lamp = new Float32Array(4);
  const info = stats.effects = {uploads:0, draws:0, shadows:0, instances:0, bytes:0, groups:{}};

  const flame = identity();
  let fireUploaded = false;
  function submitFires(state, time) {
    const first = count;
    for (const b of state.buildings) {
      if (!b.onFire) continue;
      const e = r.buildingEntries.get(b.id);
      if (!e) continue;
      flame[5] = .85 + .25*Math.sin(time*15+b.id);
      flame[12] = e.cx;
      flame[13] = e.groundY+1.65;
      flame[14] = e.cz;
      const k = count++*STRIDE;
      poses = grow(poses,k+STRIDE);
      poses.set(flame,k);
      const {color} = r.fireMat;
      poses[k+16] = color.r;
      poses[k+17] = color.g;
      poses[k+18] = color.b;
      poses[k+19] = 1;
      poses[k+20] = poses[k+21] = poses[k+23] = 0;
      poses[k+22] = -1;
    }
    if (count === first) return;
    if (!fireUploaded) {
      uploadFlame(viewer);
      info.uploads++;
      fireUploaded = true;
    }
    const size = count-first;
    draws = grow(draws,(commands+1)*COMMAND);
    draws.set([FLAME,0,first,size,0,42],commands++*COMMAND);
    info.groups["burning-buildings"] = size;
  }

  // Previews and islands rebuild their textures around the same artwork. Key on
  // the pixels, because the atlas has 63 free layers and never releases one.
  const artwork = map => map.image.data ?? map.image;

  function layer(map, transparent) {
    if (!map?.image) return 0;
    if (!map.isDataTexture && !(transparent && map.image instanceof HTMLCanvasElement)) return textureLayer(map);
    const key = artwork(map);
    if (!masks.has(key)) {
      const {width,height} = map.image;
      const data = map.image.data ?? map.image.getContext("2d").getImageData(0,0,width,height).data;
      const image = document.createElement("canvas");
      image.width = width;
      image.height = height;
      image.getContext("2d").putImageData(new ImageData(coveragePixels(data),width,height),0,0);
      masks.set(key, -textureLayer({image}));
    }
    return masks.get(key);
  }

  // Point markers keep their own colours and alpha, unlike a coverage mask.
  function sprite(map) {
    if (!map?.isDataTexture) return textureLayer(map);
    const key = artwork(map);
    if (!sprites.has(key)) {
      const {width,height,data} = map.image;
      const image = document.createElement("canvas");
      image.width = width;
      image.height = height;
      image.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(data),width,height),0,0);
      sprites.set(key,textureLayer({image}));
    }
    return sprites.get(key);
  }

  function upload(g, points) {
    const {position, normal, color, uv} = g.attributes;
    const stamp = position.version + (normal?.version ?? 0) + (color?.version ?? 0) + (uv?.version ?? 0);
    let mesh = meshes.get(g);
    if (!mesh || mesh.index !== g.index || mesh.version !== g.index?.version || mesh.positions !== position) {
      const indices = points ? pointIndices(position.count) : g.index ? new Uint32Array(g.index.array) : Uint32Array.from({length:position.count},(_,i)=>i);
      mesh = {positions:position, index:g.index, version:g.index?.version, stamp,
        vertices:new Float32Array(position.count*(points ? 48 : 12)), size:indices.length};
      meshes.set(g,mesh);
      viewer.effect_mesh(g.id,packVertices(g,mesh.vertices,points),indices);
      info.uploads++;
    } else if (mesh.stamp !== stamp) {
      viewer.effect_mesh(g.id,packVertices(g,mesh.vertices,points),noIndices);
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
    let cast = Boolean(obj.isMesh && obj.castShadow);
    if (obj.frustumCulled && !obj.isInstancedMesh && !obj.isLineSegments) {
      if (!g.boundingSphere) g.computeBoundingSphere();
      worldSphere(sphere, g.boundingSphere, obj.matrixWorld.elements);
      // A ship or tower outside the view can still shade something inside it.
      cast &&= r.castsIntoView(sphere);
      const {x,y,z} = sphere.center;
      if (!sphereInPlanes(r.camFrustum.planes,x,y,z,-sphere.radius)) {
        if (!cast) return;
        offscreen.add(obj);
      }
    }
    if (cast) casts.add(obj);
    objects.push(obj);
  }
  function collect(root, filter=add) {
    if (!root?.visible || (root.isGroup && !root.children.length)) return;
    root.updateWorldMatrix(true,true);
    root.traverseVisible(filter);
  }
  function collectStatic(root, filter=add) {
    if (!root?.visible || (root.isGroup && !root.children.length)) return;
    root.traverseVisible(filter);
  }
  const beacon = obj => { if (obj.renderOrder > 4.5) add(obj); };
  const order = (a,b) => a.renderOrder-b.renderOrder || a.id-b.id;
  function submit(obj) {
    const g = obj.geometry, m = obj.material;
    const points = Boolean(obj.isPoints);
    const corners = points ? 6 : 1;
    const start = g.drawRange.start*corners;
    const len = Math.min(g.drawRange.count*corners,upload(g,points)-start);
    if (len <= 0) return;
    const size = obj.isInstancedMesh ? obj.count : 1;
    const colors = obj.instanceColor?.array;
    const opacity = g.attributes.aSmokeOpacity?.array;
    const lit = Number(Boolean(m.isMeshStandardMaterial || m.isMeshPhongMaterial));
    const additive = Number(m.blending === AdditiveBlending);
    const tex = points ? m.map ? sprite(m.map) : 0 : layer(m.map,m.transparent);
    const name = obj.renderOrder === 4.7 ? "lighthouse-beam" :
      obj === r.terrainRig?.sparkleMesh ? "water-sparkles" : obj.name || obj.parent?.name || "details";
    info.groups[name] = (info.groups[name] ?? 0)+size;
    draws = grow(draws,(commands+1)*COMMAND);
    const j = commands++*COMMAND;
    draws[j] = g.id;
    draws[j+1] = (points ? 3 : obj.isLineSegments ? 2 : m.transparent ? 1 : 0) |
      (casts.has(obj) ? CASTS : 0) | (offscreen.has(obj) ? OFFSCREEN : 0);
    draws[j+2] = count;
    draws[j+3] = size;
    draws[j+4] = start;
    draws[j+5] = len;
    poses = grow(poses,(count+size)*STRIDE);
    const mw = obj.matrixWorld.elements;
    const isInst = Boolean(obj.isInstancedMesh);
    const instArr = isInst ? obj.instanceMatrix.array : null;
    const mwIdentity = isInst &&
      mw[0] === 1 && mw[5] === 1 && mw[10] === 1 && mw[15] === 1 &&
      mw[1] === 0 && mw[2] === 0 && mw[3] === 0 && mw[4] === 0 &&
      mw[6] === 0 && mw[7] === 0 && mw[8] === 0 && mw[9] === 0 &&
      mw[11] === 0 && mw[12] === 0 && mw[13] === 0 && mw[14] === 0;
    const cr = m.color.r, cg = m.color.g, cb = m.color.b, mop = m.opacity;
    const sideFlag = opacity ? 1 : m.side === FrontSide && obj.isMesh ? -1 : 0;
    let pointW = 0, pointH = 0;
    if (points) {
      // Three.js sizes these points in CSS pixels. The shader needs clip units.
      const {width,height} = r.externalViewport ?? r.renderer.domElement;
      const sz = m.size*(r.externalViewport?.ratio ?? r.renderer.getPixelRatio());
      // A negative width marks overlays that should stay visible through roofs.
      pointW = (m.depthTest ? sz : -sz)/width;
      pointH = sz/height;
    }
    for (let i=0; i<size; i++) {
      const k = count++*STRIDE;
      if (isInst) {
        if (mwIdentity) {
          const src = i * 16;
          for (let f = 0; f < 16; f++) poses[k + f] = instArr[src + f];
        } else {
          product(poses, mw, instArr, k, i*16);
        }
      } else {
        for (let f = 0; f < 16; f++) poses[k + f] = mw[f];
      }
      poses[k+16] = colors ? cr*colors[i*3] : cr;
      poses[k+17] = colors ? cg*colors[i*3+1] : cg;
      poses[k+18] = colors ? cb*colors[i*3+2] : cb;
      poses[k+19] = opacity ? mop*opacity[i] : mop;
      poses[k+20] = tex;
      poses[k+21] = points ? pointW : lit;
      poses[k+22] = points ? pointH : sideFlag;
      poses[k+23] = additive;
    }
  }

  return (state,time) => {
    count = commands = objects.length = 0;
    info.groups = {};
    casts.clear();
    offscreen.clear();
    collect(r.bay.group);
    for (const bird of r.seagulls) collect(bird.model.group);
    collect(r.kontorBeacon?.wrapper,beacon);
    collect(r.fleetShips.group);
    collect(r.festival.mesh);
    collect(r.life);
    collectStatic(r.honors.group);
    collect(r.exhibition?.group);
    for (const entry of r.landmarks.values()) collect(entry.model.group);
    collectStatic(r.lanterns);
    collect(r.followRing);
    collectStatic(r.terrainRig?.starsMesh);
    collectStatic(r.terrainRig?.sparkleMesh);
    collect(r.buildGridGroup);
    collect(r.siteGroup);
    collect(r.overlayGroup);
    collect(r.delivery);
    submitFires(state, time);
    const smoke = r.smokePool.group.children[0];
    if (smoke?.visible) {
      smoke.renderOrder = 4.8;
      collectStatic(smoke);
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
    info.shadows = casts.size;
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

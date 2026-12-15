import { frames, watch } from "../browser-kit.mjs";
import { out, viewport } from "./extract.mjs";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";

export function monitor(page) {
  const clean = watch(page), warnings = new Set();
  page.on("console", m => {
    if (m.type() === "warning" && /invalid|error|failed|uncaptured|device lost/i.test(m.text()))
      warnings.add(m.text().slice(0, 500));
  });
  return () => { clean(); assert.deepEqual([...warnings], []); };
}

// Playwright serializes this whole function into a fresh browser page per backend.
async function replay(mode) {
  const root = "/.lab/engine-lab/";
  const canvas = document.querySelector("canvas");
  const scene = await (await fetch(root+"scene.json")).json();
  const load = async name => (await fetch(root+name+".bin")).arrayBuffer();
  const verts = new Float32Array(await load("verts"));
  const indices = new Uint32Array(await load("indices"));
  const agents = new Float32Array(await load("agents"));
  const poses = scene.poses;
  const stride = agents.length / poses.length;
  const matrices = poses.map(p => new Float32Array(p.vp));
  const times = [], cost = [];
  let frame = -60;
  const begin = performance.now();
  const report = window.report = { mode, times, cost };
  window.next_pose = () => {
    if (frame >= poses.length) { window.done = true; return poses.length-1; }
    if (frame === -60) report.startupMs = performance.now() - begin;
    if (frame >= 0) times.push(performance.now());
    return Math.max(0, frame++);
  };
  if (mode === "bevy") {
    const m = await import(root+"pkg/harbor_bevy.js");
    const wasm = await m.default();
    window.markers = m.marker_count;
    window.memory = wasm.memory;
    m.launch(verts, indices, new Float32Array(poses.flatMap(p => p.pos)), agents);
    return;
  }
  let draw;
  if (mode === "wgpu") {
    const m = await import(root+"pkg/harbor_probe.js");
    const wasm = await m.default();
    window.memory = wasm.memory;
    const view = await m.init_view(canvas);
    view.upload(0,verts,indices);
    const uniform = new Float32Array(20);
    uniform.set([scene.waterStart, scene.waterEnd],18);
    draw = i => {
      uniform.set(matrices[i]);
      uniform[16] = i / 60;
      view.draw(uniform, agents.subarray(i*stride,(i+1)*stride));
    };
  } else if (mode === "three") {
    const T = await import("/node_modules/three/build/three.module.js");
    const renderer = new T.WebGLRenderer({canvas, antialias:false});
    const mesh = new T.BufferGeometry(), buf = new T.InterleavedBuffer(verts,6);
    mesh.setAttribute("position",new T.InterleavedBufferAttribute(buf,3,0));
    mesh.setAttribute("color",new T.InterleavedBufferAttribute(buf,3,3));
    mesh.setIndex(new T.BufferAttribute(indices,1));
    const world = new T.Scene();
    const town = new T.Mesh(mesh,new T.MeshBasicMaterial({vertexColors:true}));
    town.frustumCulled = false;
    world.add(town);
    const camera = new T.PerspectiveCamera(42,1180/820,.35,920);
    const make = (n,w,h,d,r,g,b) => {
      const box = new T.InstancedMesh(new T.BoxGeometry(w,h,d).translate(0,h/2,0),
        new T.MeshBasicMaterial({color:new T.Color(r,g,b)}),n);
      box.frustumCulled = false;
      world.add(box);
      return box;
    };
    const people = make(1000,.22,.55,.22,.90,.22,.07);
    const carts = make(scene.carts,.55,.45,.8,.27,.12,.04);
    const mat = new T.Matrix4();
    draw = i => {
      const {pos} = poses[i];
      camera.position.fromArray(pos);
      camera.quaternion.fromArray(pos,3);
      for (let j=0; j<stride/4; j++) {
        const k = i*stride+j*4;
        mat.makeTranslation(agents[k],agents[k+1],agents[k+2]);
        if (j<1000) people.setMatrixAt(j,mat);
        else carts.setMatrixAt(j-1000,mat);
      }
      people.instanceMatrix.needsUpdate = carts.instanceMatrix.needsUpdate = true;
      renderer.render(world,camera);
    };
  } else {
    const {create} = await import("/tools/engine-lab/gpu/index.mjs");
    const props = new Float32Array(await load("props"));
    // Tile only static instances. The central view and moving agents stay fixed.
    const side = mode.endsWith("-wide") ? 7 : 1;
    const tiled = new Float32Array(props.length*side*side);
    for (let i=0; i<side*side; i++) {
      const copy = tiled.subarray(i*props.length,(i+1)*props.length);
      copy.set(props);
      for (let j=0; j<copy.length; j+=4) {
        copy[j] += (i%side - (side>>1))*160;
        copy[j+2] += (Math.floor(i/side) - (side>>1))*160;
      }
    }
    const view = await create(canvas,verts,indices.subarray(0,scene.baseCount),agents,tiled,mode.split("-")[0]);
    draw = i => view.draw(matrices[i],i);
    window.verify = view.verify;
  }
  function loop() {
    const i = next_pose();
    if (window.done) return;
    const start = performance.now();
    draw(i);
    if (frame>0) cost.push(performance.now()-start);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

export async function compare(browser,url,mode) {
  const page = await browser.newPage({viewport});
  const clean = monitor(page);
  await page.route("**/replay", route => route.fulfill({ contentType:"text/html",
    body:'<!doctype html><style>*{margin:0}canvas{display:block}</style><canvas id="view" width="1180" height="820"></canvas>' }));
  await page.goto(url+"replay");
  await page.evaluate(replay,mode);
  await page.waitForFunction(() => window.done,null,{timeout:60000});
  await frames(page,5);
  clean();
  const report = await page.evaluate(async () => ({
    ...window.report, wasmBytes: window.memory?.buffer.byteLength, check: await window.verify?.(),
  }));
  await page.screenshot({path:out+mode+".png"});
  if (mode === "bevy") {
    for (const n of [1,0]) {
      await page.mouse.click(590,410,{delay:60});
      await page.waitForFunction(n => markers() === n,n,{timeout:5000});
      await frames(page,4);
      if (n) await page.screenshot({path:out+"bevy-edit.png"});
    }
    report.edits = 2;
  }
  clean();
  await page.close();
  const {times,cost,...stats} = report;
  assert.equal(times.length,180);
  const dt = times.slice(1).map((t,i) => t-times[i]).sort((a,b) => a-b);
  stats.p95Ms = dt[Math.ceil(dt.length*.95)-1];
  stats.over25 = dt.filter(t => t>25).length;
  if (cost.length) stats.submissionMs = cost.reduce((a,b)=>a+b)/cost.length;
  console.log(stats);
  writeFileSync(out+mode+".json", JSON.stringify({...stats,browser:browser.version(),times,cost},null,2));
  return stats;
}

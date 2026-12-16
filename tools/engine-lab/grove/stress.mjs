import * as T from "three";
import { DistantWalkers } from "../../../src/render/threeStreetLife.ts";
import { generateResidentAppearance } from "../../../src/render/threeResidentsGeo.ts";
import { animatedWalkers } from "./walkers.mjs";

// A pure draw test. Every walker is in the view. No town, traffic planner,
// simulation or collision detection runs here. Include writes to the GPU.
export async function stress(mode) {
  const renderer = new T.WebGLRenderer({canvas: document.querySelector("canvas"), antialias:true});
  renderer.setSize(1180,820);
  const scene = new T.Scene();
  scene.background = new T.Color(0xb1b985);
  const camera = new T.OrthographicCamera(-27,27,19,-19,.1,140);
  camera.position.set(0,55,50);
  camera.lookAt(0,0,0);
  scene.add(new T.HemisphereLight(0xfff3e0,0xbacfdb,1.5));
  const sun = new T.DirectionalLight(0xffebc4,2);
  sun.position.set(5,10,7);
  scene.add(sun);
  const group = new T.Group(), stats = {};
  scene.add(group);
  const pool = mode === "grove" ? animatedWalkers(group,stats) : new DistantWalkers(group);
  const people = Array.from({length:10000},(_,i)=>({
    x:(i%100-49.5)*.51, z:(Math.floor(i/100)-49.5)*.48, yaw:Math.sin(i*.07), speed:1.6,
    appearance: generateResidentAppearance(i,1+i%3), gaitPhase:i,
  }));
  function draw(frame) {
    pool.begin();
    for (let i=0;i<people.length;i++) {
      const person = people[i];
      person.gaitPhase = i + frame*.31;
      pool.add(person,0);
    }
    pool.end();
    renderer.render(scene,camera);
  }
  const next = () => new Promise(requestAnimationFrame);
  for (let i=0; i<30; i++) { await next(); draw(i); }
  const cpu = [], times = [];
  for (let i=0; i<180; i++) {
    times.push(await next());
    const start = performance.now();
    draw(i);
    cpu.push(performance.now()-start);
  }
  const {triangles,calls} = renderer.info.render;
  const mesh = group.children[0];
  const bytes = stats.uploadBytes ?? (mesh.instanceMatrix.itemSize+mesh.instanceColor.itemSize)*mesh.count*4;
  const arm = new Uint8Array(1180*820*4), leg = new Uint8Array(arm.length);
  const gl = renderer.getContext();
  gl.readPixels(0,0,1180,820,gl.RGBA,gl.UNSIGNED_BYTE,arm);
  draw(184);
  gl.readPixels(0,0,1180,820,gl.RGBA,gl.UNSIGNED_BYTE,leg);
  let changed = 0;
  for (let i=0; i<arm.length; i+=4) if (Math.abs(arm[i]-leg[i]) > 10) changed++;
  const dt = times.slice(1).map((t,i) => t-times[i]).sort((a,b) => a-b);
  return {mode,changed,calls,triangles,bytes,meanCpuMs:cpu.reduce((a,b)=>a+b)/cpu.length,
    p95Ms:dt[Math.ceil(dt.length*.95)-1], drawn:stats.walkers ?? mesh.count/3};
}

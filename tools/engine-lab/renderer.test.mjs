import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";
import { DirectionalLight, Matrix4, PerspectiveCamera, Sphere, Vector3 } from "three";
import { identity, product, shadowView, worldSphere } from "./transforms.mjs";

test("the WebGPU entry, including lazy effects and ocean, bundles without Three.js", async () => {
  // The host still provides scene data. Check the renderer on its own, without
  // the game's Vite aliases or a locally generated wasm-bindgen package.
  const result = await build({
    configFile: false, logLevel: "error", publicDir: false,
    build: {write:false, minify:false, modulePreload:false, rollupOptions:{
      input: "tools/engine-lab/live.mjs", preserveEntrySignatures: "strict",
      external: id => id.includes(".lab/engine-lab/pkg/"),
    }},
    plugins: [{
      name:"check-gpu-boundary",
      enforce:"pre",
      resolveId(source, importer) {
        if (/^three($|\/)/.test(source)) this.error(`${importer} depends on ${source}`);
      },
    }],
  });
  const ids = [result].flat().flatMap(r => r.output.flatMap(o => Object.keys(o.modules ?? {})));
  for (const name of ["characters","motion","wgpu/effects","wgpu/ocean","picking"]) {
    assert.ok(ids.some(id => id.endsWith("/"+name+".mjs")),name+" missing from build");
  }
  assert.ok(!ids.some(id=>id.includes("/node_modules/three/")));
});

function close(a,b) {
  assert.equal(a.length,b.length);
  for (let i=0;i<a.length;i++) assert.ok(Math.abs(a[i]-b[i]) < 1e-9, `${i}: ${a[i]} vs ${b[i]}`);
}

test("view, inverse, instancing and effect bounds match across camera angles", () => {
  const camera = new PerspectiveCamera(38,1180/820,.35,920);
  const local = new Matrix4().makeScale(.4,2,1.3).setPosition(3,1,7);
  const instances = new Float64Array(32);
  instances.set(local.elements,16);
  const packed = new Float64Array(48);
  for (let i=0;i<32;i++) {
    camera.position.set(58+Math.cos(i)*20, i+3, 118+Math.sin(i)*20);
    camera.lookAt(58,0,118);
    camera.updateMatrixWorld();
    const world = camera.matrixWorld;
    const vp = new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    product(packed,camera.projectionMatrix.elements,camera.matrixWorldInverse.elements);
    product(packed,world.elements,camera.projectionMatrixInverse.elements,16);
    product(packed,world.elements,instances,32,16);
    const pose = world.clone().multiply(local);
    close(packed.subarray(0,16),vp.elements);
    close(packed.subarray(16,32),vp.invert().elements);
    close(packed.subarray(32),pose.elements);
    const bounds = new Sphere(new Vector3(3,5,7),.9);
    const out = {center:{}};
    worldSphere(out,bounds,pose.elements);
    bounds.applyMatrix4(pose);
    close([out.center.x,out.center.y,out.center.z,out.radius],[...bounds.center.toArray(),bounds.radius]);
  }
});

test("sun projection matches the snapped shadow camera at each zoom", () => {
  const light = new DirectionalLight();
  const sc = light.shadow.camera;
  const view = identity();
  for (const half of [10,16,26,40,54,68]) for (let i=0;i<24;i++) {
    sc.right = sc.top = half;
    sc.left = sc.bottom = -half;
    sc.updateProjectionMatrix();
    light.position.set(65+45*Math.cos(i),20+i,113+45*Math.sin(i));
    light.target.position.set(65,0,113);
    const step = shadowView(view,light,128,160,2048);
    assert.equal(step,2*half/2048);
    const sync = () => {
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      light.shadow.updateMatrices(light);
    };
    sync();
    for (const col of [0,1]) {
      const axis = new Vector3().setFromMatrixColumn(sc.matrixWorld,col);
      const offset = axis.dot(light.position.clone().sub(new Vector3(64,0,80)));
      const shift = Math.round(offset/step)*step-offset;
      light.position.addScaledVector(axis,shift);
      light.target.position.addScaledVector(axis,shift);
    }
    sync();
    close(view,sc.matrixWorldInverse.elements);
  }
});

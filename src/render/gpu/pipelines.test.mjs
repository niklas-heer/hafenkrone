import assert from "node:assert/strict";
import test from "node:test";
import { compileInBackground } from "./pipelines.mjs";

function browser() {
  const log = [], waiting = [];
  class GPUDevice {
    createRenderPipeline(d) { log.push("sync " + d.label); return { label: d.label }; }
    createRenderPipelineAsync(d) {
      return new Promise((resolve, reject) => waiting.push({ finish: () => resolve({ label: d.label }), fail: () => reject(Error("bad")) }));
    }
  }
  class GPUAdapter { async requestDevice() { return new GPUDevice(); } }
  class GPURenderPassEncoder { setPipeline(p) { log.push("use " + p.label + (p instanceof Object && "make" in p ? " stand-in" : "")); } }
  class GPURenderBundleEncoder { setPipeline(p) { log.push("record " + p.label + (p instanceof Object && "make" in p ? " stand-in" : "")); } }
  return { scope: { GPUDevice, GPUAdapter, GPURenderPassEncoder, GPURenderBundleEncoder }, log, waiting };
}

test("pipelines compile in the background and draws use the finished ones", async () => {
  const { scope, log, waiting } = browser();
  const original = scope.GPUAdapter.prototype.requestDevice;
  const { result: device, settled } = await compileInBackground(() => new scope.GPUAdapter().requestDevice(), scope);
  assert.equal(scope.GPUAdapter.prototype.requestDevice, original);
  const pipeline = device.createRenderPipeline({ label: "sea" });
  waiting[0].finish();
  await settled();
  new scope.GPURenderPassEncoder().setPipeline(pipeline);
  new scope.GPURenderBundleEncoder().setPipeline(pipeline);
  assert.deepEqual(log, ["use sea", "record sea"]);
});

test("a draw that cannot wait, or a failed compile, falls back to the plain call once", async () => {
  const { scope, log, waiting } = browser();
  const { result: device, settled } = await compileInBackground(() => new scope.GPUAdapter().requestDevice(), scope);
  const early = device.createRenderPipeline({ label: "bake" }), broken = device.createRenderPipeline({ label: "sky" });
  const pass = new scope.GPURenderPassEncoder();
  pass.setPipeline(early);
  waiting[0].finish();
  waiting[1].fail();
  await settled();
  pass.setPipeline(early);
  pass.setPipeline(broken);
  assert.deepEqual(log, ["sync bake", "use bake", "use bake", "sync sky", "use sky"]);
});

test("a pipeline that defines its own layout is made at once", async () => {
  const { scope, log, waiting } = browser();
  const { result: device } = await compileInBackground(() => new scope.GPUAdapter().requestDevice(), scope);
  device.createRenderPipeline({ label: "mips", layout: "auto" });
  assert.deepEqual(log, ["sync mips"]);
  assert.equal(waiting.length, 0);
});

test("browsers without WebGPU just run", async () => {
  const { result, settled } = await compileInBackground(async () => 7, {});
  await settled();
  assert.equal(result, 7);
});

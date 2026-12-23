// wgpu asks the browser for one pipeline at a time and Chrome compiles them all
// in its GPU process before it shows anything else. For the first visit that is
// most of a second in which even the launch screen stands still. The browser can
// compile in parallel and in the background, so ask for that instead.

/** Stands in for a pipeline until the browser has compiled it. */
class PendingPipeline {
  constructor(device, descriptor, create) {
    this.make = () => create.call(device, descriptor);
    // A failure surfaces in the plain call below, where wgpu listens for it.
    this.done = device.createRenderPipelineAsync(descriptor).then(ready => { this.ready ??= ready; }, () => {});
  }

  /** A draw that cannot wait gets the plain synchronous pipeline. */
  now() {
    return this.ready ??= this.make();
  }

  getBindGroupLayout(index) {
    return this.now().getBindGroupLayout(index);
  }
}

/** Compiles the render pipelines of all devices created by `run` in the
 * background. Returns its result and a function that waits for the rest. */
export async function compileInBackground(run, scope = globalThis) {
  const pending = new Set();
  const Adapter = scope.GPUAdapter?.prototype;
  const Pass = scope.GPURenderPassEncoder?.prototype;
  if (!Adapter || !Pass || !scope.GPUDevice?.prototype.createRenderPipelineAsync) return { result: await run(), settled: async () => {} };

  for (const encoder of [Pass, scope.GPURenderBundleEncoder?.prototype]) {
    if (!encoder || encoder.setPipeline.standsIn) continue;
    const setPipeline = encoder.setPipeline;
    encoder.setPipeline = function (pipeline) {
      setPipeline.call(this, pipeline instanceof PendingPipeline ? pipeline.now() : pipeline);
    };
    encoder.setPipeline.standsIn = true;
  }
  const requestDevice = Adapter.requestDevice;
  Adapter.requestDevice = async function (options) {
    const device = await requestDevice.call(this, options);
    const create = device.createRenderPipeline;
    device.createRenderPipeline = descriptor => {
      // Its bind groups need the finished pipeline right away.
      if (descriptor.layout === "auto") return create.call(device, descriptor);
      const pipeline = new PendingPipeline(device, descriptor, create);
      pending.add(pipeline);
      void pipeline.done.then(() => pending.delete(pipeline));
      return pipeline;
    };
    return device;
  };
  try {
    return {
      result: await run(),
      async settled() {
        while (pending.size) await Promise.all([...pending].map(pipeline => pipeline.done));
      },
    };
  } finally {
    Adapter.requestDevice = requestDevice;
  }
}

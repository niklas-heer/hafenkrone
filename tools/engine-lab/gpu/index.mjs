// The same meshes and indirect renders run in both modes. Only the producer
// of the draw counts and compacted instance IDs changes.
const frames = 180;
const names = ["walkers", "carts", "trees", "buildings"];
const buckets = names.length * 2;
const units = 256, normal = 1024;
const radius = [0.9, 1, 2.3, 2.6].map(r => Math.ceil(r * units * normal));
const detail = 42 * units * normal;

const shader = `
struct View {
  vp: mat4x4f,
  planes: array<vec4i, 6>,
  total: u32,
  props: u32,
  offset: u32,
  frame: u32,
}
struct Draw {
  vertices: u32,
  instances: atomic<u32>,
  first: u32,
  base: u32,
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> world: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> visible: array<u32>;
@group(0) @binding(3) var<storage, read_write> draws: array<Draw>;

@compute @workgroup_size(64)
fn cull(@builtin(global_invocation_id) invocation: vec3u) {
  let i = invocation.x;
  if (i >= view.total) { return; }
  let id = select(i, i + view.offset, i >= view.props);
  let item = world[id];
  let kind = u32(item.w);
  let point = vec4i(vec3i(item.xyz * ${units}.), 1);
  let radii = array<i32, 4>(${radius.join(",")});
  for (var j = 0u; j < 6u; j++) {
    if (dot(view.planes[j], point) < -radii[kind]) { return; }
  }
  let lod = select(0u, 1u, dot(view.planes[4], point) >= ${detail});
  let bucket = 2u * kind + lod;
  let slot = atomicAdd(&draws[bucket].instances, 1u);
  visible[bucket * view.total + slot] = id;
}

struct Output { @builtin(position) clip: vec4f, @location(0) color: vec3f }
fn project(point: vec3f, color: vec3f) -> Output {
  let p = view.vp * vec4f(point, 1.);
  return Output(vec4f(p.xy, (p.z + p.w) * 0.5, p.w), color);
}
@vertex fn base(@location(0) p: vec3f, @location(1) c: vec3f) -> Output {
  return project(p, c);
}
@vertex fn instance(@location(0) p: vec3f, @location(1) c: vec3f, @location(2) id: u32) -> Output {
  let obj = world[id];
  var local = p;
  if (obj.w == 2.) {
    local.x += 0.015 * p.y * p.y * sin(obj.x + obj.z + f32(view.frame) * 0.045);
  }
  return project(obj.xyz + local, c);
}
@fragment fn fs(i: Output) -> @location(0) vec4f {
  let rgb = select(1.055 * pow(i.color, vec3f(1.0/2.4)) - 0.055,
                   12.92 * i.color, i.color <= vec3f(0.0031308));
  return vec4f(rgb, 1.);
}`;

// Build pairs of near and far meshes, each with a separate indirect command.
// A tapered prism covers boxes, peaked roofs and pine crowns.
function geometry() {
  const vertices = [], commands = [];
  function prism(width, depth, y, height, top, color, sides = 4) {
    const point = (i, t) => {
      const angle = (i + 0.5) * 2 * Math.PI / sides;
      const scale = (t ? top : 1) * 0.5 / Math.cos(Math.PI / sides);
      return [width * scale * Math.cos(angle), y + height * t, depth * scale * Math.sin(angle)];
    };
    for (let i = 0; i < sides; i++) {
      const a = point(i, 0), b = point(i + 1, 0), c = point(i, 1), d = point(i + 1, 1);
      const tint = color.map(v => v * (0.8 + 0.2 * Math.cos(i * 2 * Math.PI / sides)));
      for (const p of top ? [a, b, d, d, c, a] : [a, b, d]) vertices.push(...p, ...tint);
      if (top && i > 0 && i < sides - 1) {
        for (const p of [point(0, 1), c, d]) vertices.push(...p, ...color);
      }
    }
  }
  function mesh(build) {
    const first = vertices.length / 6;
    build();
    commands.push(vertices.length / 6 - first, 0, first, 0);
  }
  const coat = [0.9, 0.22, 0.07], wood = [0.27, 0.12, 0.04], pine = [0.06, 0.31, 0.13];
  const wall = [0.85, 0.64, 0.39], roof = [0.54, 0.13, 0.07];
  mesh(() => {
    prism(.22, .22, 0, .4, 1, coat);
    prism(.17, .17, .4, .15, 1, [1, .63, .34]);
  });
  mesh(() => prism(.22, .22, 0, .55, 1, coat));
  mesh(() => {
    prism(.55, .8, 0, .3, 1, wood);
    prism(.45, .68, .3, .15, .8, wall);
  });
  mesh(() => prism(.55, .8, 0, .45, 1, wood));
  mesh(() => {
    prism(.14, .14, 0, .6, 1, wood);
    prism(1, 1, .38, 1.1, 0, pine, 8);
    prism(.72, .72, .95, .95, 0, [.11, .42, .17], 8);
  });
  mesh(() => prism(.88, .88, 0, 1.9, 0, pine));
  mesh(() => {
    prism(1.5, 1.4, 0, 1, 1, wall);
    prism(1.7, 1.6, 1, .76, .35, roof);
    prism(.24, .24, 1.7, .39, 1, wood);
  });
  mesh(() => {
    prism(1.5, 1.4, 0, 1, 1, wall);
    prism(1.7, 1.6, 1, .76, 0, roof);
  });
  return { mesh: new Float32Array(vertices), template: new Uint32Array(commands) };
}

// Integer signed distances avoid CPU/GPU rounding disagreements on boundaries.
// The radii include a margin for plane rounding on the 160 by 160 island.
function planes(vp, result) {
  for (let i = 0; i < 6; i++) {
    const axis = i >> 1, sign = i % 2 ? -1 : 1;
    const coeff = j => vp[4 * j + 3] + sign * vp[4 * j + axis];
    const scale = normal / Math.hypot(coeff(0), coeff(1), coeff(2));
    for (let j = 0; j < 4; j++) result[i * 4 + j] = Math.round(coeff(j) * scale * (j === 3 ? units : 1));
  }
}

// Compare compute against a CPU that can reject a whole stand of trees at
// once. Keep original IDs for comparison with the exhaustive scan. Actors
// move, so they bypass the static index and use the same test as before.
function indexProps(props) {
  const cells = new Map();
  for (let i=0; i<props.length; i+=4) {
    const key = Math.floor(props[i]/32) + "/" + Math.floor(props[i+2]/32);
    let cell = cells.get(key);
    if (!cell) {
      cell = { min:[Infinity,Infinity,Infinity], max:[-Infinity,-Infinity,-Infinity], radius:0, ids:[] };
      cells.set(key,cell);
    }
    for (let j=0; j<3; j++) {
      const p = Math.trunc(props[i+j]*units);
      cell.min[j] = Math.min(cell.min[j], p);
      cell.max[j] = Math.max(cell.max[j], p);
    }
    cell.radius = Math.max(cell.radius,radius[props[i+3]]);
    cell.ids.push(i/4);
  }
  const groups = [...cells.values()];
  const candidates = new Uint32Array(props.length/4);
  return view => {
    let n=0;
    group: for (const cell of groups) {
      for (let j=0; j<24; j+=4) {
        const x=view[j], y=view[j+1], z=view[j+2];
        const dist = x*(x>0 ? cell.max : cell.min)[0] + y*(y>0 ? cell.max : cell.min)[1]
          + z*(z>0 ? cell.max : cell.min)[2] + view[j+3];
        if (dist < -cell.radius) continue group;
      }
      candidates.set(cell.ids,n);
      n+=cell.ids.length;
    }
    return candidates.subarray(0,n);
  };
}

function reference(world, view, ids, commands, candidates) {
  const [total, props, offset] = view.subarray(24);
  const retained = candidates?.length ?? props;
  item: for (let i = 0; i < retained + total - props; i++) {
    const id = i < retained ? (candidates ? candidates[i] : i) : i - retained + props + offset;
    const p = 4 * id;
    const x = Math.trunc(world[p] * units), y = Math.trunc(world[p + 1] * units);
    const z = Math.trunc(world[p + 2] * units), kind = world[p + 3];
    let far = false;
    for (let j = 0; j < 24; j += 4) {
      const dist = view[j] * x + view[j + 1] * y + view[j + 2] * z + view[j + 3];
      if (dist < -radius[kind]) continue item;
      if (j === 16) far = dist >= detail;
    }
    const bucket = kind * 2 + Number(far);
    ids[bucket * total + commands[bucket * 4 + 1]++] = id;
  }
}

export async function create(canvas, verts, indices, agents, props, mode) {
  const moving = agents.length / (frames * 4), total = props.length / 4 + moving;
  if (!["cpu", "indexed", "gpu"].includes(mode) || !Number.isInteger(moving) || !Number.isInteger(total) || !total)
    throw Error("Expected cpu, indexed or gpu mode and 180 frames of packed instances");
  const world = new Float32Array(props.length + agents.length);
  world.set(props);
  world.set(agents, props.length);
  for (let i = 3; i < world.length; i += 4) {
    if (!Number.isInteger(world[i]) || world[i] < 0 || world[i] >= names.length) throw Error("Unknown instance kind");
  }
  const candidates = mode === "indexed" ? indexProps(props) : null;
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error("WebGPU unavailable");
  const timed = adapter.features.has("timestamp-query");
  const device = await adapter.requestDevice({ requiredFeatures: timed ? ["timestamp-query"] : [] });
  const errors = [];
  device.addEventListener("uncapturederror", e => errors.push(e.error.message));
  const { queue } = device, U = GPUBufferUsage;
  const context = canvas.getContext("webgpu"), format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format });
  const depth = device.createTexture({
    size: [canvas.width, canvas.height], format: "depth24plus", usage: GPUTextureUsage.RENDER_ATTACHMENT,
  }).createView();
  function buffer(data, usage) {
    const b = device.createBuffer({ size: data.byteLength, usage: usage | U.COPY_DST });
    queue.writeBuffer(b, 0, data);
    return b;
  }

  const { mesh, template } = geometry();
  const camera = new Float32Array(44), view = new Int32Array(camera.buffer, 64);
  const commands = template.slice(), ids = new Uint32Array(total * buckets);
  const uniforms = buffer(camera, U.UNIFORM), objects = buffer(world, U.STORAGE);
  const visible = buffer(ids, U.STORAGE | U.VERTEX | U.COPY_SRC);
  const draws = buffer(commands, U.STORAGE | U.INDIRECT | U.COPY_SRC);
  const terrain = buffer(verts, U.VERTEX), index = buffer(indices, U.INDEX), models = buffer(mesh, U.VERTEX);
  const module = device.createShaderModule({ code: shader });
  function bind(pipeline, buffers) {
    return device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
  }
  const compute = mode === "gpu" && await device.createComputePipelineAsync({
    layout: "auto", compute: { module, entryPoint: "cull" },
  });
  const cull = compute && bind(compute, [uniforms, objects, visible, draws]);
  const vertex = { arrayStride: 24, attributes: [
    { shaderLocation: 0, format: "float32x3", offset: 0 },
    { shaderLocation: 1, format: "float32x3", offset: 12 },
  ] };
  const instance = { arrayStride: 4, stepMode: "instance", attributes: [
    { shaderLocation: 2, format: "uint32", offset: 0 },
  ] };
  const pipeline = (entryPoint, buffers) => device.createRenderPipelineAsync({
    layout: "auto", vertex: { module, entryPoint, buffers },
    primitive: { cullMode: entryPoint === "base" ? "back" : "none" },
    depthStencil: { format: "depth24plus", depthCompare: "less-equal", depthWriteEnabled: true },
    fragment: { module, entryPoint: "fs", targets: [{ format }] },
  });
  const base = await pipeline("base", [vertex]), detail = await pipeline("instance", [vertex, instance]);
  const landscape = bind(base, [uniforms]), instances = bind(detail, [uniforms, objects]);

  const querySet = timed && device.createQuerySet({ type: "timestamp", count: 4 });
  const timings = timed && device.createBuffer({ size: frames * 256, usage: U.QUERY_RESOLVE | U.COPY_SRC });
  const sampled = new Set();
  function stamps(i) {
    return timed ? { querySet, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 } : undefined;
  }

  function draw(vp, frame) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= frames) throw Error("Invalid frame");
    camera.set(vp);
    planes(vp, view);
    view.set([total, props.length / 4, frame * moving, frame], 24);
    queue.writeBuffer(uniforms, 0, camera);
    const encoder = device.createCommandEncoder();
    commands.set(template);
    if (compute) {
      queue.writeBuffer(draws, 0, commands);
      const pass = encoder.beginComputePass({ timestampWrites: stamps(0) });
      pass.setPipeline(compute);
      pass.setBindGroup(0, cull);
      pass.dispatchWorkgroups(Math.ceil(total / 64));
      pass.end();
    } else {
      reference(world, view, ids, commands, candidates?.(view));
      queue.writeBuffer(draws, 0, commands);
      for (let i = 0; i < buckets; i++) {
        const count = commands[i * 4 + 1];
        if (count) queue.writeBuffer(visible, i * total * 4, ids, i * total, count);
      }
    }

    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: "clear", clearValue: [0,0,0,1], storeOp: "store" }],
      depthStencilAttachment: { view: depth, depthLoadOp: "clear", depthClearValue: 1, depthStoreOp: "discard" },
      timestampWrites: stamps(2),
    });
    pass.setPipeline(base);
    pass.setBindGroup(0, landscape);
    pass.setVertexBuffer(0, terrain);
    pass.setIndexBuffer(index, "uint32");
    pass.drawIndexed(indices.length);
    pass.setPipeline(detail);
    pass.setBindGroup(0, instances);
    pass.setVertexBuffer(0, models);
    for (let i = 0; i < buckets; i++) {
      pass.setVertexBuffer(1, visible, i * total * 4, total * 4);
      pass.drawIndirect(draws, i * 16);
    }
    pass.end();
    if (timed) encoder.resolveQuerySet(querySet, compute ? 0 : 2, compute ? 4 : 2, timings, frame * 256);
    queue.submit([encoder.finish()]);
    sampled.add(frame);
  }

  async function read(source, type) {
    const dest = device.createBuffer({ size: source.size, usage: U.MAP_READ | U.COPY_DST });
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(source, 0, dest, 0, source.size);
    queue.submit([encoder.finish()]);
    await dest.mapAsync(GPUMapMode.READ);
    const data = new type(dest.getMappedRange()).slice();
    dest.destroy();
    return data;
  }

  async function verify() {
    if (!sampled.size) throw Error("Nothing drawn");
    const actual = await read(draws, Uint32Array), packed = await read(visible, Uint32Array);
    if (errors.length) throw Error(errors.join("\n"));
    commands.set(template);
    reference(world, view, ids, commands);
    const counts = {};
    let triangles = 0, drawn = 0, fullDetail = 0;
    for (let i = 0; i < buckets; i++) {
      const count = commands[i * 4 + 1];
      const label = names[i >> 1] + (i % 2 ? "Far" : "Near");
      if (actual[i * 4 + 1] !== count) throw Error(`${label}: expected ${count}, got ${actual[i * 4 + 1]}`);
      const sorted = packed.subarray(i * total, i * total + count).sort();
      if (sorted.some((id, j) => id !== ids[i * total + j])) throw Error(`${label}: wrong visible IDs`);
      counts[label] = count;
      drawn += count;
      triangles += count * template[i * 4] / 3;
      fullDetail += count * template[(i & ~1) * 4] / 3;
    }
    const result = { frame: view[27], total, drawn, counts, triangles, fullDetail };
    if (timed) {
      const times = await read(timings, BigUint64Array);
      const mean = index => [...sampled].reduce((sum, f) => {
        const i = f * 32 + index;
        return sum + Number(times[i + 1] - times[i]);
      }, 0) / sampled.size / 1e6;
      result.gpuMs = { uniqueFrames: sampled.size, compute: compute ? mean(0) : 0, render: mean(compute ? 2 : 0) };
    }
    return result;
  }
  return { draw, verify };
}

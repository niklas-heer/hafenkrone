// Run the same artwork builders on both scene implementations. Compare what
// reaches Rust, allowing different vertex order and triangulation within a face.
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createServer } from "vite";
import { createFramePacker, LIVE_FRAME_FLOATS } from "./live-pack.mjs";
import { richGeometry } from "./scene.mjs";

function measure(group) {
  group.updateMatrixWorld(true);
  const parts = [];
  group.traverseVisible((mesh) => {
    if (mesh.isMesh && !mesh.isInstancedMesh) parts.push([mesh, mesh.geometry.index?.array]);
  });
  const { verts: vertices, indices } = richGeometry(parts, () => 0);
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 12,
      b = indices[i + 1] * 12,
      c = indices[i + 2] * 12;
    const u = [],
      v = [];
    for (let axis = 0; axis < 3; axis++) {
      const x = vertices[a + axis],
        y = vertices[b + axis],
        z = vertices[c + axis];
      bounds[axis] = Math.min(bounds[axis], x, y, z);
      bounds[axis + 3] = Math.max(bounds[axis + 3], x, y, z);
      u.push(y - x);
      v.push(z - x);
    }
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  assert.ok(area > 0 && Number.isFinite(area));
  return { area, bounds, triangles: indices.length / 3 };
}

async function island(native) {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
    resolve: {
      alias: { "#island-scene": resolve(native ? "src/render/native/index.ts" : "src/render/reference.ts") },
    },
  });
  try {
    const load = (name) => server.ssrLoadModule("/src/render/" + name + ".ts");
    const api = await load(native ? "native/index" : "reference");
    const { buildBuilding3D, buildTraderShip3D } = await load("threeModels");
    const { buildIndustry3D } = await load("threeIndustries");
    const { batchArchitecture } = await load("threeBatch");
    const { createPaintedMaterialBank, disposePaintedMaterialBank } = await load("threeTextures");
    const { BUILDING_DEFS } = await server.ssrLoadModule("/src/engine/buildings.ts");
    const paint = createPaintedMaterialBank();
    const result = {};
    for (const type of Object.keys(BUILDING_DEFS)) {
      if (type === "road") continue;
      for (const tier of type === "house" ? [1, 2, 3] : [1]) {
        const model = buildIndustry3D(type, paint, 17) ?? buildBuilding3D(type, tier, paint, 17);
        assert.ok(model.group instanceof api.Group);
        batchArchitecture(model, { splitDetail: true });
        model.group.rotation.y = Math.PI / 3;
        model.animate(1.25);
        result[type + tier] = measure(model.group);
      }
    }
    const ship = buildTraderShip3D(paint);
    batchArchitecture(ship);
    ship.group.position.set(57.5, 0, 121.6);
    for (const docked of [true, false]) {
      ship.trimSails(docked, 0, true);
      ship.animate(2.45);
      ship.moor(docked, 59, 118, 0.38);
      result[docked ? "berthed" : "sailing"] = measure(ship.group);
    }
    disposePaintedMaterialBank(paint);
    if (native) await checkFrames(server, load);
    return result;
  } finally {
    await server.close();
  }
}

test("the native island preserves animated buildings, painted harbour and merchant geometry", async () => {
  const expected = await island(false);
  const actual = await island(true);
  for (const [name, ref] of Object.entries(expected)) {
    const mesh = actual[name];
    assert.equal(mesh.triangles, ref.triangles, name + " triangle count");
    assert.ok(
      Math.abs(mesh.area - ref.area) < ref.area * 1e-4,
      name + " surface area " + mesh.area + " vs " + ref.area,
    );
    for (const [i, value] of ref.bounds.entries()) {
      assert.ok(
        Math.abs(value - mesh.bounds[i]) < 1e-4,
        name + " extent " + i + " " + value + " vs " + mesh.bounds[i],
      );
    }
  }
});

// Exercise the same scene host and camera uniforms as the packaged game.
// Neither a WebGL context nor a GPU is available in this test.
async function checkFrames(server, load) {
  const { ThreeIslandRenderer } = await load("threeRenderer");
  const { generate } = await server.ssrLoadModule("/src/dev/scenarios.ts");
  const { Matrix4 } = await import("three");
  const renderer = new ThreeIslandRenderer({});
  const pack = createFramePacker();
  const frame = new Float32Array(LIVE_FRAME_FLOATS);
  const overlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };
  let draws = 0,
    state;
  renderer.setExternalRender(true, true);
  renderer.setPresenter({
    draw(ms) {
      draws++;
      pack(frame, renderer, state, ms / 1000, () => 0);
      assert.ok(frame.every(Number.isFinite), "finite camera, lighting and water uniforms");
      const eye = renderer.camera;
      const inverse = new Matrix4().fromArray(eye.matrixWorld.elements).invert();
      const vp = new Matrix4().fromArray(eye.projectionMatrix.elements).multiply(inverse);
      for (let i = 0; i < 16; ++i) {
        assert.ok(Math.abs(frame[i] - vp.elements[i]) < 0.0001, "view projection " + i);
      }
    },
    dispose() {},
  });
  try {
    for (const name of ["merchant", "town"]) {
      state = generate(name);
      const dock = state.buildings.find((b) => b.type === "kontor");
      for (const [width, height, distance, hour] of [
        [1180, 820, 18, 10],
        [820, 1180, 65, 21],
      ]) {
        renderer.resize(width, height);
        const camera = { targetX: dock.x, targetZ: dock.y, distance, yaw: hour, pitchOffset: 0 };
        renderer.render(state, camera, overlay, hour * 1000, hour);
        assert.equal(renderer.camera.aspect, width / height);
        assert.ok(renderer.buildingEntries.size > 0);
        assert.ok(renderer.forestLayer);
        const terrain = renderer.terrainRig;
        assert.ok(terrain.waterMesh.geometry.index.count > 0);
        assert.ok(terrain.sparkleMesh);
        assert.equal(terrain.waterAnimatedIndices.length, 0);
        assert.equal(terrain.foamMesh, undefined);
        assert.equal(renderer.raycaster, undefined);
      }
    }
    assert.equal(draws, 4);
  } finally {
    renderer.dispose();
  }
}

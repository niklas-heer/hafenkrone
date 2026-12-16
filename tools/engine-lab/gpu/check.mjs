import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch, watch } from "../../browser-kit.mjs";

// A fixed orthographic volume makes the expected visibility independent of
// the game's camera code. Cross workgroup boundaries and reuse the buffers.
const browser = await launch();
try {
  const page = await browser.newPage();
  const clean = watch(page);
  await page.route("**/*", route => route.request().url().endsWith("/gpu.mjs")
    ? route.fulfill({ contentType: "text/javascript", body: readFileSync(new URL("./index.mjs", import.meta.url)) })
    : route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto("http://127.0.0.1/");
  for (const mode of ["cpu", "indexed", "gpu"]) {
    const [start, end, empty] = await page.evaluate(async mode => {
      const { create } = await import("/gpu.mjs");
      const agents = new Float32Array(180 * 8);
      agents.set([0, 0, 10, 0, 1, 0, 60, 1]);
      agents.set([5, 0, 10, 0, 1, 0, 10, 1], 179 * 8);
      const props = new Float32Array([
        ...Array(257).fill([0, 0, 50, 2]).flat(),
        2.2, 0, 5, 2, // The crown overlaps the right plane.
        0, 0, 5, 3, 0, 0, 80, 3,
        5, 0, 10, 3, -5, 0, 10, 3, 0, 5, 10, 3, 0, -5, 10, 3, 0, 0, -5, 3, 0, 0, 205, 3,
      ]);
      const view = await create(document.createElement("canvas"), new Float32Array(18),
        new Uint32Array([0, 1, 2]), agents, props, mode);
      const vp = new Float32Array([.5, 0, 0, 0, 0, .5, 0, 0, 0, 0, .01, 0, 0, 0, -1, 1]);
      view.draw(vp, 0);
      const start = await view.verify();
      view.draw(vp, 179);
      const end = await view.verify();
      vp[12] = 20;
      view.draw(vp, 179);
      return [start, end, await view.verify()];
    }, mode);
    assert.deepEqual(start.counts, {
      walkersNear: 1, walkersFar: 0, cartsNear: 0, cartsFar: 1,
      treesNear: 1, treesFar: 257, buildingsNear: 1, buildingsFar: 1,
    });
    assert.deepEqual(end.counts, { ...start.counts, walkersNear: 0, cartsNear: 1, cartsFar: 0 });
    assert.equal(empty.drawn, 0);
    assert.ok(start.triangles < start.fullDetail);
    clean();
    console.log(mode, "visibility, level of detail and buffer reuse passed");
  }
} finally {
  await browser.close();
}

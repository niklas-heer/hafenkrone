import { frames, watch } from "../browser-kit.mjs";
import { writeFileSync } from "node:fs";

export const viewport = { width: 1180, height: 820 };
export const out = ".lab/engine-lab/";

export async function extract(browser, url) {
  const page = await browser.newPage({viewport});
  const clean = watch(page);
  // Only this isolated export page needs access to private renderer data.
  await page.route("**/src/dev/lab.ts*", async route => {
    const response = await route.fetch();
    const code = (await response.text()).replace("function attach(h) {","$& globalThis.host = h;");
    await route.fulfill({response, body:code});
  });
  await page.goto(url + "?scenario=city&panel=0&sea=classic");
  await page.waitForFunction(() => window.__hk?.ready || window.__hk?.error);
  const error = await page.evaluate(() => __hk.error);
  if (error) throw Error(error);
  await page.evaluate(() => { __hk.lightHour = 11; __hk.preset("overview"); });
  await frames(page, 6);
  for (const key of ["verts","indices","props","agents"]) {
    await page.route("**/export/"+key, route => {
      writeFileSync(out + key + ".bin", route.request().postDataBuffer());
      return route.fulfill({body:"ok"});
    });
  }
  const scene = await page.evaluate(async () => {
    const { pack, project } = await import("/tools/engine-lab/scene.mjs");
    const r = host.renderer, state = host.state();
    const { verts, indices, props, baseCount, waterStart, waterEnd } = pack(r, state);
    const walkers = new Float32Array(await (await fetch("/.lab/engine-lab/walkers.bin")).arrayBuffer());
    if (walkers.length !== 180*1000*4) throw Error("Missing trace");
    // Make each cart travel along an actual street edge. Staged cart paths
    // in the original fixture can jump from one district to another.
    const roads = state.buildings.filter(b => b.type === "road");
    const edges = roads.flatMap(a => roads.filter(b =>
      (a.x === b.x && a.y+1 === b.y) || (a.y === b.y && a.x+1 === b.x)
    ).map(b => [a,b]));
    const carts = state.carts.length;
    const agents = new Float32Array(180 * (1000+carts) * 4);
    const poses = [];
    let offset = 0;
    function put(x,z,kind) {
      agents[offset++] = x;
      agents[offset++] = r.walkingHeight(x,z);
      agents[offset++] = z;
      agents[offset++] = kind;
    }
    for (let frame=0; frame<180; frame++) {
      for (let j=0; j<1000; j++) {
        const i = (frame*1000+j)*4;
        put(walkers[i]-.5, walkers[i+2]-.5, 0);
      }
      for (let j=0; j<carts; j++) {
        const [a,b] = edges[Math.floor(j*edges.length/carts)];
        const t = .5 + .5*Math.sin(frame*.045+j);
        put(a.x+(b.x-a.x)*t, a.y+(b.y-a.y)*t, 1);
      }
      r.syncCamera({...host.camera, targetX: 75, targetZ: 78,
        distance: 36 + 24*Math.cos(frame*Math.PI/90), yaw: Math.PI/4 + frame*.012});
      const c = r.camera;
      poses.push({pos:[...c.position.toArray(),...c.quaternion.toArray()], vp:project(c)});
    }
    if (!agents.every(Number.isFinite)) throw Error("Invalid trace");
    for (const [name,body] of Object.entries({verts,indices,props,agents})) {
      if (!(await fetch("/export/"+name,{method:"POST",body})).ok) throw Error("Export failed");
    }
    return {poses,baseCount,waterStart,waterEnd,seed:state.seed,buildings:state.buildings.length,
      carts,roads:roads.length,props:props.length/4,triangles:indices.length/3,graphics:__hk.graphics()};
  });
  clean();
  writeFileSync(out+"scene.json", JSON.stringify(scene));
  await page.close();
  const {poses, ...summary} = scene;
  console.log(summary);
}

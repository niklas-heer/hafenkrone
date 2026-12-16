// Draw the same paused street tour with and without its focus uniform. The only
// pixels that may change are walls inside the small disc around the traveller,
// so a changed shadow or reflection elsewhere fails the check too.
// Run after the Wasm build: node tools/engine-lab/wgpu/sightline.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { frames, watch, withLab } from "../../browser-kit.mjs";

const outDir = ".lab/engine-lab/sightline/";
mkdirSync(outDir, { recursive:true });
const viewport = { width:1180, height:820 };

await withLab(async (browser, url) => {
  const page = await browser.newPage({ viewport, hasTouch:true });
  page.setDefaultTimeout(90000);
  const clean = watch(page);
  await page.addInitScript(() => {
    window.sightline = { cut:true, frame:null };
    const write = GPUQueue.prototype.writeBuffer;
    GPUQueue.prototype.writeBuffer = function(buffer, offset, data, start = 0, size) {
      const view = ArrayBuffer.isView(data);
      const unit = view ? data.BYTES_PER_ELEMENT ?? 1 : 1;
      const bytes = size === undefined ? data.byteLength - start*unit : size*unit;
      if (offset === 0 && bytes === 480) {
        const from = (view ? data.byteOffset : 0) + start*unit;
        const copy = new Float32Array((view ? data.buffer : data).slice(from, from+bytes));
        // The shadow texel size distinguishes the frame from ten walkers.
        if (copy[115] === 1/2048) {
          window.sightline.frame = [...copy];
          if (!window.sightline.cut) copy.fill(0,116,120);
          return write.call(this, buffer, 0, copy);
        }
      }
      return write.apply(this, arguments);
    };
  });
  await page.goto(url + "?scenario=district&panel=0&engine=wgpu-streets&showcase=routes");
  await page.waitForFunction(() => window.__hk?.error || window.sightline.frame?.[119] > 0);
  assert.equal(await page.evaluate(() => __hk.error), "");
  await page.evaluate(() => {
    __hk.hold = true;
    __hk.speed(0);
    __hk.settle();
    __hk.lightHour = 11;
    document.getElementById("hud-root").style.visibility = "hidden";
  });

  const shot = async (cut, path) => {
    await page.evaluate(cut => { window.sightline.cut = cut; __hk.camera({}); }, cut);
    await frames(page, 5);
    return (await page.screenshot({ path })).toString("base64");
  };
  const compare = (a, b) => page.evaluate(async ([a, b]) => {
    const pixels = async data => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height);
    };
    const [p, q] = [await pixels(a), await pixels(b)];
    const f = window.sightline.frame;
    const clip = row => f[row]*f[116] + f[row+4]*f[117] + f[row+8]*f[118] + f[row+12];
    const x = (1+clip(0)/f[119])*p.width/2, y = (1-clip(1)/f[119])*p.height/2;
    const radius = .68*Math.hypot(f[1],f[5],f[9])/f[119]*p.height/2;
    let inside = 0, outside = 0;
    for (let i = 0; i < p.data.length; i += 4) {
      const change = Math.max(...[0,1,2].map(c => Math.abs(p.data[i+c]-q.data[i+c])));
      if (change < 4) continue;
      const at = i/4;
      if (Math.hypot(at%p.width+.5-x, Math.floor(at/p.width)+.5-y) <= radius+2) inside++;
      else outside++;
    }
    return { inside, outside, radius };
  }, [a, b]);

  // Circle the traveller at roof height until a building blocks the view.
  let best = { inside:0 };
  for (let i = 0; i < 16; i++) {
    const yaw = i*Math.PI/8;
    await page.evaluate(yaw => __hk.camera({ yaw }), yaw);
    const solid = await shot(false), open = await shot(true);
    const result = await compare(solid, open);
    assert.equal(result.outside, 0, `yaw ${yaw} changed ${result.outside} pixels outside the sightline`);
    if (result.inside > best.inside) best = { ...result, yaw };
  }
  assert.ok(best.inside > 200, "no building was cut: " + JSON.stringify(best));
  await page.evaluate(yaw => __hk.camera({ yaw }), best.yaw);
  await shot(false, outDir + "solid.png");
  await shot(true, outDir + "open.png");

  // Leaving the tour clears the uniform, so the switch above has no effect.
  await page.evaluate(() => { document.getElementById("hud-root").style.visibility = ""; });
  await page.locator('[data-action="visit-control"][data-id="exit"]').click();
  await page.waitForFunction(() => window.sightline.frame[119] === 0);
  clean();
  console.log("Sightline verified", best, outDir);
});

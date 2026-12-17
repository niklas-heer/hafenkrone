// Exercise the actual installable artifact with the iPad touch layout and no lab API.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { preview } from "vite";
import { frames, launch, sizes } from "../browser-kit.mjs";

// Read the composited view, since the browser may already have discarded
// the previous frame on the game canvas. Downsample to tolerate MSAA edges.
async function sample(page, capture) {
  return page.evaluate(async base64 => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], {type:"image/png"}));
    const ctx = new OffscreenCanvas(160, 112).getContext("2d");
    ctx.drawImage(image, 0, 0, 160, 112);
    image.close();
    return Array.from(ctx.getImageData(20, 20, 120, 72).data).filter((_, i) => i % 4 !== 3);
  }, capture.toString("base64"));
}

const views = new Map();
const origin = process.argv[2];
const outDir = ".lab/rust-preview";
const captures = ".lab/ipad/" + (origin ? "live" : "local");
mkdirSync(captures, {recursive:true});
const server = origin ? null : await preview({
  mode:"rust", build:{outDir},
  preview:{host:"127.0.0.1", port:0, open:false, headers:{
    "Content-Security-Policy":readFileSync(outDir+"/_headers","utf8").match(/Content-Security-Policy: (.+)/)[1],
  }},
});
const target = origin || server.resolvedUrls.local[0];
let browser;
try {
  browser = await launch();
  for (const [name, query] of [
    ["harbour","?lang=en&island=harbour"], ["town","?lang=de&island=town"],
    ["rush","?lang=en&island=rush"], ["title","?lang=en"],
    ["manual","?lang=en&island=harbour&engine=webgl"], ["unsupported","?island=town"],
    ["fallback-rush","?lang=en&island=rush&engine=webgl"], ["loss","?lang=en&island=harbour"],
  ]) {
    const [width,height] = sizes[name==="town" || name==="unsupported" ? "portrait" : "landscape"];
    const page = await browser.newPage({viewport:{width,height}, hasTouch:true, isMobile:true, deviceScaleFactor:name === "town" ? 2 : 1});
    const errors = [];
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      window.webglContexts = 0;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        if (this.id === "game-canvas" && type.startsWith("webgl")) window.webglContexts++;
        return get.call(this, type, ...args);
      };
    });
    page.on("pageerror", e => errors.push(e.stack));
    page.on("console", m => {
      if (name==="manual" && m.text().startsWith("Could not restore the island renderer") && m.text().includes("injected draw failure")) return;
      if (/error|warning/.test(m.type())) console.log(name,m.type(),m.text().slice(0,600));
      if (name==="title" && /net::ERR_INTERNET_DISCONNECTED/.test(m.text())) return;
      if (m.type()==="error" || /validation error|invalid shader|WebGL: INVALID_/i.test(m.text())) errors.push(m.text());
    });
    page.on("response", r => { if (r.status()>=400) errors.push(r.status()+" "+r.url()); });
    if (!origin) await page.route("**/api/access", route => route.fulfill({json:{
      allowed:true,closed:false,guest:false,account:false,until:Date.now()+86400000,
    }}));
    if (name==="unsupported") await page.addInitScript(() => Object.defineProperty(navigator,"gpu",{value:undefined}));
    if (name==="loss" || name==="title") await page.addInitScript(() => {
      const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function(...args) {
        return window.testDevice = await request.apply(this,args);
      };
    });
    await page.goto(new URL(query,target).href);
    const paused = page.locator('[data-action="speed"][data-speed="0"]');
    await (name==="title" ? page.locator(".news-version [data-renderer]").first() : paused).waitFor();
    await page.locator("#launch").waitFor({state:"detached"});
    await frames(page,10);
    const engine = () => page.evaluate(() => document.documentElement.dataset.renderer);
    const webgpu = !["manual","unsupported","fallback-rush"].includes(name);
    assert.equal(await engine(),webgpu ? "Rust · WebGPU":"WebGL",name);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.simulation), "rust", name+" simulation");
    assert.equal(await page.locator("#wgpu-view").count(),Number(webgpu));
    assert.equal(await page.evaluate(() => window.webglContexts > 0), !webgpu, name+" WebGL context");
    const backends = await page.evaluate(() => performance.getEntriesByType("resource")
      .flatMap(e => /\/renderer_(webgl|webgpu)_bg-[\w-]+\.wasm$/.exec(e.name)?.slice(1) ?? []));
    assert.deepEqual(backends, [webgpu ? "webgpu" : "webgl"], name+" only initialises the selected renderer");
    const legacy = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter(e => /\/(three-(core|webgl)|webgl-backend)-/.test(e.name)).map(e => e.name));
    assert.deepEqual(legacy, [], "Reference renderer in a shipped island");
    assert.equal(await page.evaluate(()=>"engineLab" in window || "__hk" in window),false);
    const capture = await page.screenshot({path:captures+"/"+name+".png"});
    if (name === "harbour" || name === "rush") views.set(name, await sample(page, capture));
    if (name === "manual" || name === "fallback-rush") {
      const expected = views.get(name === "manual" ? "harbour" : "rush");
      const actual = await sample(page, capture);
      const delta = actual.reduce((sum, value, i) => sum + Math.abs(value - expected[i]), 0) / actual.length;
      console.log(name, "mean RGB difference", delta.toFixed(2), "of 255");
      assert.ok(delta < 16, name + " matches paused WebGPU view");
    }
    if (name==="title") {
      await page.waitForFunction(()=>navigator.serviceWorker.controller !== null);
      await page.context().setOffline(true);
      await page.waitForFunction(()=>!navigator.onLine);
      await page.goto(new URL("?lang=en&island=town",target).href);
      await paused.waitFor();
      await page.locator("#launch").waitFor({state:"detached"});
      assert.equal(await engine(),"Rust · WebGPU","offline island");
      await page.evaluate(()=>window.testDevice.destroy());
      await page.waitForFunction(()=>document.documentElement.dataset.renderer==="WebGL");
      assert.equal(await page.locator("#wgpu-view").count(),0);
      assert.ok(await page.evaluate(()=>window.webglContexts > 0),"offline fallback context");
      await page.context().setOffline(false);
    }
    if (name==="loss") {
      // Rotate while WebGL is idle, then lose the device while paused.
      const backing = id => page.locator(id).evaluate(c => [c.width,c.height]);
      const idleSize = await backing("#game-canvas");
      const landscape = await backing("#wgpu-view");
      await page.evaluate(async () => {
        // Simulate one unavailable frame during rotation on a paused island.
        const url = performance.getEntriesByType("resource").find(e => /\/renderer_webgpu-[\w-]+\.js$/.test(e.name)).name;
        const {Viewer} = await import(url);
        const draw = Viewer.prototype.draw_live_crowd;
        window.drawAttempts = 0;
        Viewer.prototype.draw_live_crowd = function(...args) {
          if (++window.drawAttempts === 1) return false;
          Viewer.prototype.draw_live_crowd = draw;
          return draw.apply(this, args);
        };
        const destroy = GPUTexture.prototype.destroy;
        window.releasedTargets = [];
        GPUTexture.prototype.destroy = function() {
          window.releasedTargets.push([this.width, this.height, this.format]);
          return destroy.call(this);
        };
      });
      await page.setViewportSize({width:height, height:width});
      await page.waitForFunction(()=> {
        const c = document.querySelector("#wgpu-view");
        return c && c.height > c.width;
      });
      const portrait = await backing("#wgpu-view");
      await page.waitForFunction(() => window.drawAttempts >= 2, null, {timeout:5000});
      const released = await page.evaluate(([w,h]) => window.releasedTargets
        .filter(([x,y]) => x === w && y === h).map(([, ,format]) => format), landscape);
      assert.ok(released.some(format => format.includes("depth")), "released landscape depth attachment");
      assert.ok(released.some(format => !format.includes("depth")), "released landscape MSAA attachment");
      assert.deepEqual(await backing("#game-canvas"),idleSize);
      await page.evaluate(()=>window.testDevice.destroy());
      await page.waitForFunction(()=>document.documentElement.dataset.renderer==="WebGL",null,{timeout:6000});
      assert.equal(await page.evaluate(() => document.documentElement.dataset.simulation), "rust", name+" simulation");
      assert.equal(await page.locator("#wgpu-view").count(),0);
      assert.deepEqual(await backing("#game-canvas"),portrait);
      assert.ok(await page.evaluate(() => window.webglContexts > 0));
      await page.setViewportSize({width,height});
      await frames(page,4);
    }
    if (name === "manual") {
      // A WebGL context can disappear while Safari keeps the island paused.
      await page.evaluate(() => {
        const canvas = document.querySelector("#game-canvas");
        const ext = canvas.getContext("webgl2").getExtension("WEBGL_lose_context");
        window.beforeRestore = window.webglContexts;
        canvas.addEventListener("webglcontextlost", () => setTimeout(() => ext.restoreContext(), 150), {once:true});
        ext.loseContext();
      });
      await page.waitForFunction(() => window.webglContexts > window.beforeRestore);
      await frames(page, 8);
      assert.equal(await engine(), "WebGL");
    }
    if (name!=="title") {
      assert.equal(await paused.getAttribute("aria-pressed"),"true");
      if (name === "harbour" || name === "manual" || name === "loss") {
        // The clock gable is above the jetty in this fixed landscape view.
        await page.touchscreen.tap(Math.round(width * .53), Math.round(height * .34));
        const inspector = page.locator(".inspector");
        await inspector.waitFor({timeout:5000});
        assert.match(await inspector.innerText(), /Trading Post/i);
        await inspector.locator('[data-action="close-inspector"]').tap();
        await inspector.waitFor({ state:"detached" });
      }
      const meter = page.locator(".frame-meter");
      const testMeter = name === "harbour" || name === "town";
      if (testMeter) {
        assert.equal(await meter.count(), 0);
        await page.locator('[data-modal="menu"]').tap();
        const details = page.locator('[data-action="performance"][data-id="details"]');
        await details.tap();
        assert.equal(await details.getAttribute("aria-pressed"), "true");
        await page.locator('.modal-head [data-modal=""]').tap();
        await meter.waitFor();
        assert.equal(await meter.evaluate(e => getComputedStyle(e).pointerEvents), "none");
      }
      await page.locator('[data-action="speed"][data-speed="1"]').tap();
      if (name === "manual") {
        // A draw can fail even without a webglcontextlost event. Use the actual
        // packaged module and throw once, without exposing a hook in the game.
        await page.evaluate(async () => {
          const url = performance.getEntriesByType("resource").find(e => /\/renderer_webgl-[\w-]+\.js$/.test(e.name)).name;
          const {Viewer} = await import(url);
          const draw = Viewer.prototype.draw_live_crowd;
          Viewer.prototype.draw_live_crowd = function() {
            Viewer.prototype.draw_live_crowd = draw;
            throw Error("injected draw failure");
          };
        });
        await page.locator(".render-retry button").tap({timeout:5000});
        await page.locator(".render-retry").waitFor({state:"detached"});
      }
      await page.locator('[data-speed="1"][aria-pressed="true"]').waitFor();
      const clip = {x:Math.floor(width/2)-150, y:Math.floor(height/2)-110,width:300,height:220};
      const first = await page.screenshot({clip});
      await frames(page,30);
      assert.ok(!first.equals(await page.screenshot({clip})),name+" should move");
      if (testMeter) {
        assert.match(await meter.locator("strong").innerText(), /\d+ FPS/);
        assert.match(await meter.locator(".meter-device").innerText(), /WebGPU\s+\d+×\d+/);
        assert.ok(await meter.locator(".meter-line").getAttribute("d"));
        assert.ok(await meter.evaluate(e => {
          const m = e.getBoundingClientRect();
          return [...document.querySelectorAll(".hud-top .bar, .voyage-bar, .time-badge")].every(el => {
            const b = el.getBoundingClientRect();
            return m.right <= b.left || m.left >= b.right || m.bottom <= b.top || m.top >= b.bottom;
          });
        }), "overlay leaves controls readable");
        await page.screenshot({path:captures+"/meter-"+name+".png"});
        for (const mode of ["off", "fps", "bar", "details", "off"]) {
          await page.keyboard.press("F8");
          assert.equal(await meter.evaluateAll(nodes => nodes[0]?.dataset.mode ?? "off"), mode);
        }
      }
      await paused.tap();
      if (name === "harbour" || name === "manual") {
        await page.locator(".trial-button").tap();
        const dialog = page.locator("dialog[open]");
        await dialog.waitFor();
        await page.screenshot({path:captures+"/"+name+"-switch.png"});
        assert.equal(await dialog.locator(".sample-islands a").count(),3);
        assert.match(await dialog.locator("[data-measure]").getAttribute("href"), /measure=1/);
        assert.equal((await dialog.locator(".row a").first().getAttribute("href")).includes("engine=webgl"),webgpu);
      }
      assert.equal(await engine(),webgpu && name!=="loss" ? "Rust · WebGPU":"WebGL");
      assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("hafenkrone.voyage."))),[]);
    }
    assert.deepEqual(errors,[]);
    console.log(name,await engine(),"ok");
    await page.close();
  }
} finally {
  await browser?.close();
  await server?.close();
}

// Exercise the actual installable artifact with the iPad touch layout and no lab API.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { preview } from "vite";
import { frames, launch, sizes } from "../../browser-kit.mjs";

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
    ["loss","?lang=en&island=harbour"],
  ]) {
    const [width,height] = sizes[name==="town" ? "portrait" : "landscape"];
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
      if (/error|warning/.test(m.type())) console.log(name,m.type(),m.text().slice(0,600));
      if (name==="title" && /net::ERR_INTERNET_DISCONNECTED/.test(m.text())) return;
      if (m.type()==="error" || /validation error|invalid shader/i.test(m.text())) errors.push(m.text());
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
    const rust = !["manual","unsupported"].includes(name);
    assert.equal(await engine(),rust ? "Rust · WebGPU":"WebGL",name);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.simulation), "rust", name+" simulation");
    assert.equal(await page.locator("#wgpu-view").count(),Number(rust));
    assert.equal(await page.evaluate(() => window.webglContexts > 0), !rust, name+" WebGL context");
    const webglLoaded = () => page.evaluate(() => performance.getEntriesByType("resource")
      .some(e => e.initiatorType === "script" && /\/three-webgl-/.test(e.name)));
    if (rust) assert.equal(await webglLoaded(),false,"WebGL driver loaded at Rust startup");
    assert.equal(await page.evaluate(()=>"engineLab" in window || "__hk" in window),false);
    await page.screenshot({path:captures+"/"+name+".png"});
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
      await page.setViewportSize({width:height, height:width});
      await page.waitForFunction(()=> {
        const c = document.querySelector("#wgpu-view");
        return c && c.height > c.width;
      });
      const portrait = await backing("#wgpu-view");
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
    if (name!=="title") {
      assert.equal(await paused.getAttribute("aria-pressed"),"true");
      await page.locator('[data-action="speed"][data-speed="1"]').tap();
      await page.locator('[data-speed="1"][aria-pressed="true"]').waitFor();
      const clip = {x:Math.floor(width/2)-150, y:Math.floor(height/2)-110,width:300,height:220};
      const first = await page.screenshot({clip});
      await frames(page,30);
      assert.ok(!first.equals(await page.screenshot({clip})),name+" should move");
      await paused.tap();
      if (name === "harbour" || name === "manual") {
        await page.locator(".trial-button").tap();
        const dialog = page.locator("dialog[open]");
        await dialog.waitFor();
        await page.screenshot({path:captures+"/"+name+"-switch.png"});
        assert.equal(await dialog.locator(".sample-islands a").count(),3);
        assert.match(await dialog.locator("[data-measure]").getAttribute("href"), /measure=1/);
        assert.equal((await dialog.locator(".row a").first().getAttribute("href")).includes("engine=webgl"),rust);
      }
      assert.equal(await engine(),rust && name!=="loss" ? "Rust · WebGPU":"WebGL");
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

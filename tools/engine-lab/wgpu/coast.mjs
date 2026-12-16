import assert from "node:assert/strict";
import { frames, withLab } from "../../browser-kit.mjs";
import { runFolder } from "../../runs.mjs";
import { buildWasm } from "../build.mjs";
import { viewport } from "../extract.mjs";
import { monitor } from "../replay.mjs";

const out = runFolder("rust-coast");
buildWasm("wgpu","harbor_probe");

async function harbour(browser, url, flags, name) {
  const page = await browser.newPage({viewport, hasTouch:true});
  const clean = monitor(page);
  await page.goto(url + "?scenario=merchant&engine=wgpu-streets&panel=0" + flags);
  await page.waitForFunction(()=>window.__hk?.error || (window.__hk?.ready && !__hk.planning));
  assert.equal(await page.evaluate(()=>__hk.error),"");
  await page.evaluate(()=>{
    __hk.hold = true;
    document.getElementById("hud-root").style.visibility = "hidden";
  });
  const pics = {};
  for (const [view,hour] of [["day",11],["sunset",18.2],["night",22]]) {
    await page.evaluate(([view,hour])=>{
      __hk.lightHour = hour;
      __hk.preset("harbor");
      __hk.camera(view === "sunset" ? {distance:17,pitchOffset:-.5,yaw:5.2} : {distance:12,yaw:.44,pitchOffset:.08});
    },[view,hour]);
    await frames(page,5);
    pics[view] = await page.screenshot({path:out+"/"+name+"-"+view+".png"});
  }
  clean();
  const stats = () => page.evaluate(()=>({draws:engineLab.draws,mirrors:engineLab.mirrors,uploads:engineLab.coastUploads}));
  const held = await stats();
  assert.equal(held.mirrors > 0, name !== "no-mirror");
  await frames(page,8);
  assert.deepEqual(await stats(),held,"paused view redrew");
  if (name === "full") {
    await page.evaluate(()=>{__hk.hold=false; __hk.speed(1);});
    await page.waitForFunction(n=>engineLab.draws > n+18,held.draws);
    const moving = await stats();
    assert.ok(moving.mirrors > held.mirrors && moving.mirrors-held.mirrors < moving.draws-held.draws);
    assert.equal(moving.uploads,held.uploads);
    await page.evaluate(()=>{__hk.speed(0); __hk.camera({distance:140,pitchOffset:.25});});
    await frames(page,6);
    const far = await stats();
    await page.evaluate(()=>__hk.camera({yaw:1.55}));
    await frames(page,5);
    assert.equal((await stats()).mirrors,far.mirrors,"overview updated reflections");
    await page.evaluate(()=>__hk.load("district"));
    await page.waitForFunction(()=>__hk.ready && !__hk.planning);
    await page.evaluate(()=>{__hk.step(390);__hk.camera({targetX:81,targetZ:76,distance:32,yaw:.3});});
    await frames(page,6);
    assert.ok((await stats()).uploads > held.uploads,"island switch kept the old coast");
    await page.setViewportSize({width:820,height:1180});
    await frames(page,6);
    await page.screenshot({path:out+"/district-portrait.png"});
    await page.evaluate(()=>__hk.load("merchant"));
    await page.waitForFunction(()=>__hk.ready && !__hk.planning);
    await page.evaluate(()=>{__hk.preset("harbor");__hk.camera({distance:12});});
    await frames(page,6);
    assert.ok((await stats()).mirrors > far.mirrors,"reflection did not resume");
  }
  clean();
  await page.close();
  return pics;
}

// A caster just outside the picture may still darken a visible roof or street.
async function district(browser, url, cull, js = false) {
  const page = await browser.newPage({viewport, hasTouch:true});
  const clean = monitor(page);
  await page.goto(url + "?scenario=district&panel=0&engine=wgpu-streets&cull=" + Number(cull) + (js ? "&split=js" : ""));
  await page.waitForFunction(()=>window.__hk?.error || (window.__hk?.ready && !__hk.planning));
  await page.evaluate(()=>{
    if (__hk.error) throw Error(__hk.error);
    __hk.hold = true;
    __hk.step(390);
    document.getElementById("hud-root").style.visibility = "hidden";
  });
  const pics = [];
  for (const [hour,yaw,distance] of [[7.5,.3,17],[11,2.4,56],[17.5,4.7,30]]) {
    await page.evaluate(([hour,yaw,distance])=>{
      __hk.lightHour = hour;
      __hk.camera({targetX:81,targetZ:76,pitchOffset:.15,distance,yaw});
    },[hour,yaw,distance]);
    await frames(page,5);
    const {main, shadow} = await page.evaluate(()=>engineLab.culling);
    assert.equal(main.saved > 0, cull);
    if (!cull) assert.equal(shadow.saved,0);
    if (cull && distance === 17) assert.ok(shadow.saved > 0);
    pics.push(await page.screenshot({path:out+"/district-"+hour+"-"+(js ? "js" : Number(cull))+".png"}));
  }
  clean();
  await page.close();
  return pics;
}

await withLab(async (browser,url)=>{
  const full = await harbour(browser,url,"","full");
  const noMirror = await harbour(browser,url,"&mirror=0","no-mirror");
  const all = await harbour(browser,url,"&cull=0","unculled");
  for (const view of Object.keys(full)) {
    assert.ok(!full[view].equals(noMirror[view]),"Missing reflected pixels at "+view);
    assert.ok(full[view].equals(all[view]),"Culling changed the harbour at "+view);
  }
  const visible = await district(browser,url,true);
  const javascript = await district(browser,url,true,true);
  visible.forEach((frame,i)=>assert.ok(frame.equals(javascript[i]),"Rust spatial partition changed district view "+i));
  const reference = await district(browser,url,false);
  visible.forEach((frame,i)=>assert.ok(frame.equals(reference[i]),"Culling changed district view "+i));
  console.log("Day, sunset and night reflections, culling, pause, resize and island switch passed");
});

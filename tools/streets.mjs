// Capture the real chart, follow controls and both sides of the same view.
import assert from "node:assert/strict";
import { frames, start, watch, withLab } from "./browser-kit.mjs";
import { mkdirSync, writeFileSync } from "node:fs";

const out = ".lab/streets/";
mkdirSync(out,{recursive:true});
const camera = {targetX:81,targetZ:76,yaw:.34,pitchOffset:.55,distance:11};

await withLab(async (browser,url) => {
  const page = await browser.newPage({viewport:{width:1440,height:900},hasTouch:true});
  page.setDefaultTimeout(90000);
  const check = watch(page);
  page.on("pageerror", e=>console.error(e.message));
  page.on("console", m=>{ if(m.type()==="warning")console.log(m.text().slice(0,200)); });
  const shot = async name=>{
    await frames(page);
    await page.screenshot({path:out+name+".png",timeout:60000});
  };
  const button = id => page.locator('[data-action="visit-control"][data-id="'+id+'"]');
  await start(page,url,"district");
  await page.waitForFunction(()=>window.__hk.streetStats().assigned===10000 && !__hk.planning);
  console.log("ready", await page.evaluate(()=>__hk.streetStats()));
  await page.evaluate(()=>{__hk.hold=true; __hk.step(390); __hk.camera({targetX:81,targetZ:76});});
  await frames(page);
  const stats = await page.evaluate(()=>__hk.streetStats());
  console.log("afternoon",stats);
  assert.ok(stats.assigned>=10000 && stats.purchases && stats.delivered && stats.detours);
  const snapshot = await page.evaluate(()=>__hk.export());
  const plain = async () => {
    await page.evaluate(cam=>{
      __hk.camera(cam);
      document.getElementById("hud-root").style.visibility="hidden";
    },camera);
    await frames(page);
  };
  await plain();
  await shot("crossing");
  await page.evaluate(()=>{
    document.getElementById("hud-root").style.visibility="";
    __hk.open("chart");
  });
  await page.locator('[data-action="visit"][data-id="routes"]').tap();
  const settle = async () => {
    await frames(page);
    await page.evaluate(()=>__hk.settle());
    await frames(page);
  };
  await settle();
  await shot("walk");
  await page.screenshot({path:out+"inselwege.jpg",quality:92});
  assert.ok(await page.locator(".street-stops button").count()>=3);
  const name = () => page.locator(".street-person strong").innerText();
  const first = await name();
  await button("next").tap();
  await settle();
  assert.notEqual(await name(),first);
  await page.locator(".street-stops button").nth(1).tap();
  await settle();
  assert.equal(await page.locator(".street-stops button").nth(1).getAttribute("aria-pressed"),"true");
  await button("cart").tap();
  await settle();
  await shot("freight");
  await button("pause").tap();
  await frames(page);
  assert.equal(await page.evaluate(()=>__hk.state().speed),0);
  await button("person").tap();
  await page.setViewportSize({width:390,height:844});
  await settle();
  await shot("phone");
  assert.ok(await page.locator(".street-film button").evaluateAll(items=>items.every(b=>{
    const r=b.getBoundingClientRect();
    return r.left>=0 && r.right<=innerWidth && r.width>=44 && r.height>=44 && r.bottom<=innerHeight;
  })));
  await button("exit").tap();
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(raw=>__hk.import(raw),snapshot);
  await page.waitForFunction(()=>!__hk.planning && __hk.streetStats().assigned>=10000);
  const restored = await page.evaluate(()=>__hk.streetStats());
  assert.equal(restored.purchases,stats.purchases);
  assert.equal(restored.detours,stats.detours);
  const home = await page.evaluate(()=>Math.floor(__hk.state().mobility.sales[0][0]/32));
  for (const [width,height] of [[1180,820],[390,844]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(id=>__hk.focus(id),home);
    const follow = page.locator('.household button[data-home="'+home+'"]');
    await follow.scrollIntoViewIfNeeded();
    await shot("home-"+width);
    const bounds = await follow.boundingBox();
    assert.ok(bounds.width>=44 && bounds.height>=44 && bounds.x>=0 && bounds.x+bounds.width<=width);
    await follow.tap();
    await settle();
    assert.ok((await name()).endsWith(" "+home));
    await button("exit").tap();
    await frames(page);
  }
  await page.setViewportSize({width:1180,height:820});
  await page.goto(url+"?scenario=district&showcase=routes&panel=0");
  await page.locator(".street-stops button").first().waitFor();
  await frames(page);
  assert.deepEqual(await page.evaluate(()=>[__hk.state().tick,__hk.state().speed]),[390,0]);
  await shot("showcase");
  await button("pause").tap();
  await page.waitForFunction(()=>__hk.state().tick>390);
  check();
  await page.close();

  // An identical snapshot isolates the visual difference from the economy.
  const before = await browser.newPage({viewport:{width:1440,height:900}});
  await before.goto(url+"?traffic=classic&scenario=fresh&panel=0");
  await before.waitForFunction(()=>window.__hk?.ready);
  await before.evaluate(({snapshot,camera})=>{
    __hk.import(snapshot); __hk.camera(camera);
    document.getElementById("hud-root").style.visibility="hidden";
  },{snapshot,camera});
  await frames(before);
  await before.screenshot({path:out+"classic.png"});
  await before.close();
  writeFileSync(out+"report.json",JSON.stringify({camera,stats,restored},null,2));
  console.log("Street views saved under "+out);
});

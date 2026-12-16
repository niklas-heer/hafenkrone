// Compare the active Wasm presenter with the fallback on the very same paused
// island. Keep access to the host confined to this local development check.
import assert from "node:assert/strict";
import { frames, watch, withLab } from "../../browser-kit.mjs";

await withLab(async (browser, url) => {
  const page = await browser.newPage({viewport:{width:1180,height:820},hasTouch:true});
  const clean = watch(page);
  await page.goto(url+"?scenario=merchant&panel=0&engine=wgpu-streets");
  await page.waitForFunction(()=>window.__hk?.ready && !__hk.planning);
  await page.evaluate(async () => {
    __hk.hold = true;
    const {ThreeIslandRenderer} = await import("/src/render/threeRenderer.ts");
    const render = ThreeIslandRenderer.prototype.render;
    ThreeIslandRenderer.prototype.render = function (...args) {
      window.sampleView = {r:this,cam:args[1]};
      return render.apply(this,args);
    };
    __hk.preset("harbor");
  });
  await page.waitForFunction(()=>window.sampleView);
  // The merchant fixture predates council projects. Put a completed landmark
  // in the view for picking without changing the saved island.
  await page.evaluate(async () => {
    const {r,cam} = sampleView;
    const {buildCouncilLandmark} = await import("/src/render/threeCouncil.ts");
    const model = buildCouncilLandmark(r.mats,"sail",4,1);
    model.group.position.set(cam.targetX,0,cam.targetZ);
    model.group.updateMatrixWorld(true);
    r.landmarks.set("sail",{model,stage:4,neighbor:false});
  });
  let shipHits = 0, buildingHits = 0, landmarkHits = 0;
  for (const [width,height] of [[1180,820],[820,1180]]) {
    await page.setViewportSize({width,height});
    for (const yaw of [.44,2.1,4.7]) {
      await page.evaluate(yaw=>__hk.camera({distance:12,yaw,pitchOffset:.08}),yaw);
      await frames(page,4);
      const result = await page.evaluate(() => {
        const {r,cam} = sampleView;
        const {innerWidth:w,innerHeight:h} = window;
        const presenter = r.presenter;
        const sample = () => {
          const points = [], tiles = [], ships = [], buildings = [], landmarks = [];
          for (let j=0;j<9;j++) for (let i=0;i<13;i++) {
            const x = w*(i+.5)/13, y = h*(j+.5)/9;
            tiles.push(r.screenToGrid(x,y,w,h,cam));
            ships.push(r.screenHitsTrader(x,y,w,h,cam));
            buildings.push(r.screenToBuildingId(x,y,w,h,cam));
            landmarks.push(r.pickLandmark(x,y,w,h,cam));
            const at = {x:cam.targetX+i-6, y:cam.targetZ+j-4};
            points.push(r.framePoint(at,cam,w,h,x,y));
            points.push(r.frameFacing(at,2,cam,w,h,
              w>h ? {left:w*.6,right:w,top:0} : {left:0,right:w,top:h*.6},w>h));
          }
          return {tiles,ships,buildings,landmarks,points:points.map(p =>
            p && [Math.round(p.x*1e6),Math.round(p.y*1e6)])};
        };
        r.raycaster = undefined;
        const active = sample();
        if (r.raycaster) throw Error("Rust input created a fallback raycaster");
        try {
          r.setPresenter();
          return {active,reference:sample()};
        } finally {
          r.setPresenter(presenter);
        }
      });
      for (const key of Object.keys(result.reference)) {
        const expected = result.reference[key], actual = result.active[key];
        expected.forEach((v,i)=>assert.deepEqual(actual[i],v,`${width} × ${height} yaw ${yaw} ${key} sample ${i}`));
      }
      landmarkHits += result.active.landmarks.filter(id=>id==="sail").length;
      shipHits += result.active.ships.filter(Boolean).length;
      buildingHits += result.active.buildings.filter(id=>id!=null).length;
    }
  }
  assert.ok(shipHits && buildingHits && landmarkHits);
  console.log("Matched 702 screen positions in both orientations",{shipHits,buildingHits,landmarkHits});
  clean();
  await page.close();
});

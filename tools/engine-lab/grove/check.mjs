import assert from "node:assert/strict";
import { withLab } from "../../browser-kit.mjs";
import { runFolder, json } from "../../runs.mjs";
import { monitor } from "../replay.mjs";

const out = runFolder("grove");
await withLab(async (browser,url) => {
  for (const mode of ["three","grove"]) {
    const page = await browser.newPage({viewport:{width:1180,height:820}});
    const clean = monitor(page);
    await page.route("**/walkers-test", route => route.fulfill({ contentType:"text/html",
      body:'<!doctype html><style>body{margin:0}</style><canvas></canvas>' }));
    await page.goto(url+"walkers-test");
    const result = await page.evaluate(async mode => {
      const {stress} = await import("/tools/engine-lab/grove/stress.mjs");
      return stress(mode);
    },mode);
    clean();
    assert.equal(result.drawn,10000);
    assert.equal(result.calls,1);
    assert.ok(result.changed > 0, "pose animation did not change the image");
    assert.equal(result.bytes,10000 * (mode === "grove" ? 48 : 228));
    await page.screenshot({path:out+"/"+mode+".png"});
    console.log(result);
    json(out+"/"+mode+".json",{...result,browser:browser.version()});
    await page.close();
  }
});

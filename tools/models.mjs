import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { frames, start, watch, withLab } from "./browser-kit.mjs";

const out = ".lab/models";
mkdirSync(out, { recursive: true });
await withLab(async (browser, url) => {
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const clean = watch(page);
  await start(page, url);
  const study = await page.evaluateHandle(async () => {
    const { drawModels } = await import("/tools/model-scene.mjs");
    return drawModels(window.__hk.state());
  });
  const canvas = page.locator("canvas");
  await canvas.screenshot({ path: out + "/people.png" });
  const result = await study.evaluate(scene => scene.orbit());
  await canvas.screenshot({ path: out + "/crate.png" });
  console.log("Lid pixels changing colour during a turn", result);
  assert.equal(result.changes, 0, "Cargo lid flickers with lighting disabled");
  assert.equal(result.missingWood, 0, "Missing wooden lid");
  const shadow = await study.evaluate(scene => scene.pan());
  console.log("Ground pixels changing brightness during a pan", shadow);
  assert.ok(shadow.contrast > 50, "The sample must include both sunlight and shadow");
  assert.equal(shadow.changes, 0, "A stationary shadow shimmers while the camera pans");
  const quay = await study.evaluate(scene => scene.quay());
  console.log("Kontor deck during a pan on all four shores", quay);
  assert.ok(quay.samples > 0 && quay.missing === 0, "Missing quay edge");
  assert.equal(quay.changes, 0, "Quay edge shimmers during camera movement");
  await page.goto(url + "?scenario=district&showcase=routes&panel=0&lang=en");
  await page.locator(".street-stops button").first().waitFor({ timeout: 90000 });
  await frames(page, 7);
  await page.screenshot({ path: out + "/routes.png" });
  clean();
  console.log(out);
});

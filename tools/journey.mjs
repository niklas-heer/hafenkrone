/** Plays the optional path after the charter: lighthouse, first discovery, first ship and its return, guild voyage, dreams. */
import { parseArgs } from "node:util";
import assert from "node:assert/strict";
import { withLab, sizes, frames, start, watch } from "./browser-kit.mjs";
import { runFolder, json } from "./runs.mjs";
import { generate, snapshot } from "../src/dev/scenarios.ts";
import { dreamTurn } from "../src/dev/dreamTurn.ts";
import { stepSimulation } from "../src/engine/simulation.ts";
import { startArchive } from "../src/account/archive.ts";

const { values } = parseArgs({ options: { layout: { type: "string" }, lang: { type: "string" } } });
const layouts = values.layout?.split(",") ?? ["landscape", "portrait", "phone"];
const langs = values.lang?.split(",") ?? ["de", "en"];
for (const layout of layouts) assert.ok(Object.hasOwn(sizes, layout), "Unknown viewport " + layout);
const folder = runFolder("journey");
const report = [];

/** The town one tick before the lighthouse is lit, so the run sees the path appear. */
function lastTickOfTheCharter() {
  const town = generate("fresh");
  for (;;) {
    if (town.tick % 60 === 0) dreamTurn(town);
    const before = town.stats.harborStage === 4 ? structuredClone(town) : null;
    stepSimulation(town);
    if (town.stats.harborStage === 5)
      return snapshot(startArchive(before), { scenario: "lighthouse", tutorial: false, daylightOnly: true });
  }
}

async function play(browser, url, save, layout, lang) {
  const [width, height] = sizes[layout];
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: layout !== "desktop" });
  page.setDefaultTimeout(8000);
  const clean = watch(page);
  const name = layout + "-" + lang;
  const from = performance.now();
  let stage = "start";
  let count = 0;
  const state = (read) => page.evaluate(read);
  const card = (step) => page.locator(`[data-path-step="${step}"]`).waitFor();
  const step = async (n) => {
    await page.evaluate((n) => __hk.step(n), n);
    await frames(page);
  };
  async function tap(selector) {
    stage = selector;
    const control = page.locator(selector + ":visible").first();
    const box = await control.evaluate((el) => {
      const { width, height } = el.getBoundingClientRect();
      return { width, height };
    });
    assert.ok(box.width >= 43.5 && box.height >= 43.5, selector + " small target " + JSON.stringify(box));
    if (layout === "desktop") await control.click();
    else await control.tap();
    await frames(page, 2);
  }
  /** Saves a screenshot and checks that nothing is clipped, covered or too small to tap. */
  async function shot(label) {
    stage = label;
    await page.evaluate(() => __hk.settle());
    await frames(page, 4);
    const file = `${name}-${String(++count).padStart(2, "0")}-${label}.png`;
    await page.screenshot({ path: folder + "/" + file, animations: "disabled" });
    const issues = await page.evaluate(() => {
      const found = [];
      if (document.documentElement.scrollWidth > innerWidth) found.push("horizontal overflow");
      const root = document.querySelector(".modal") ?? document.querySelector(".goal-card");
      if (!root) return found;
      const body = root.querySelector(".modal-body") ?? root;
      if (body.scrollWidth > body.clientWidth + 2) found.push("clipped content");
      const r = root.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) found.push("outside the screen");
      for (const b of root.querySelectorAll("button")) {
        const { width, height } = b.getBoundingClientRect();
        if (b.checkVisibility() && (width < 43.5 || height < 43.5))
          found.push(`small ${Math.round(width)}x${Math.round(height)} ${b.outerHTML.slice(0, 90)}`);
      }
      return found;
    });
    report.push({ file, issues, tick: await state(() => __hk.state().tick) });
    assert.deepEqual(issues, [], file);
    clean();
  }
  const dialog = (kind) => `[data-action="open-modal"][data-modal="${kind}"]`;
  const close = () => tap('.modal [data-action="open-modal"][data-modal=""]');
  try {
    await start(page, url, "fresh", false, lang);
    await page.evaluate((raw) => {
      __hk.hold = true;
      __hk.import(raw);
    }, save);
    await step(1);
    await page.evaluate(() => __hk.open("harbor"));
    await tap('[data-tab="goals"][data-action="book-tab"]');
    await tap(dialog("celebration"));
    await page.locator(".modal-celebration").waitFor();
    assert.equal(await page.locator(".modal " + dialog("campaign")).count(), 1);
    await shot("celebration");
    await close();

    // The card stays open. A phone keeps its small card until the player opens it.
    if (layout === "phone") {
      await shot("card-closed");
      await tap('[data-action="toggle-goal"]');
    }
    await card("discoveries");
    await shot("discovery-card");
    await tap(".goal-card " + dialog("discoveries"));
    await shot("discovery-dialog");
    const tip = await page.locator('[data-action="discovery-show"]').getAttribute("data-id");
    await tap('[data-action="discovery-show"]');
    await shot("discovery-tip");
    await tap(`[data-action="research"][data-id="${tip}"]`);
    assert.deepEqual(await state(() => __hk.state().discoveries), [tip]);
    await close();

    await card("shipping");
    await shot("ship-card");
    // Opening the yard costs nothing. Only its own button builds.
    const gold = await state(() => __hk.state().gold);
    await tap(".goal-card " + dialog("shipping"));
    assert.equal(await state(() => __hk.state().gold), gold);
    await shot("ship-build");
    await tap('.shp-first [data-id="build:jolle"]');
    await shot("trip-suggestion");
    await tap('.shp-first [data-id="trip:1"]');
    await shot("trip-leaving");
    await tap('.shp-first [data-action="open-modal"][data-modal=""]');
    for (let i = 0; i < 40 && (await state(() => __hk.state().shipping.ships[0].status)) === "docked"; i++) await step(10);
    assert.equal(await state(() => __hk.state().shipping.ships[0].status), "outbound");
    await page.locator(".path-trip").waitFor();
    await shot("ship-sailing");
    await tap(".goal-card " + dialog("shipping"));
    await page.locator(".shp-first-home").waitFor();
    await shot("ship-sailing-dialog");
    await close();
    for (let i = 0; i < 30 && !(await state(() => __hk.state().shipping.voyages)); i++) await step(40);
    assert.equal(await state(() => __hk.state().shipping.voyages), 1);

    await card("campaign");
    await shot("voyage-card");
    await tap(".goal-card " + dialog("campaign"));
    await shot("voyage-dialog");
    await close();
    const seed = await state(() => __hk.state().seed);
    await tap('[data-action="path-skip"][data-id="campaign"]');
    assert.equal(await state(() => __hk.state().seed), seed);
    await page.locator("[data-nearest-dream]").waitFor();
    await shot("nearest-dream");
    await tap('[data-action="toggle-goal"]');
    await page.locator(".goal-card.is-collapsed").waitFor();
    await shot("dream-closed");
    clean();
    console.log(name, "passed", Math.round(performance.now() - from), "ms");
  } catch (error) {
    console.error(name, stage);
    await page.screenshot({ path: `${folder}/${name}-failure.png` });
    throw error;
  } finally {
    await page.close();
  }
}

const save = lastTickOfTheCharter();
let failed = false;
await withLab(async (browser, url) => {
  const queue = layouts.flatMap((layout) => langs.map((lang) => [layout, lang]));
  // Three pages at a time keep the run short without starving the clock of any of them.
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let next; (next = queue.shift()); ) {
      await play(browser, url, save, ...next).catch((error) => {
        failed = true;
        console.error(String(error.stack).slice(0, 700));
      });
    }
  }));
});
json(folder + "/screens.json", report);
if (failed) process.exitCode = 1;

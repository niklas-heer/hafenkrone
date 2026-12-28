import { cameraTouch } from "./camera-touch.mjs";
import { roadTouch, traderRepeat } from "./controls.mjs";
import { withLab, sizes, frames, start, watch } from "./browser-kit.mjs";
import { runFolder, json } from "./runs.mjs";
import { parseArgs } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { generate, snapshot } from "../src/dev/scenarios.ts";
import { dreamTurn } from "../src/dev/dreamTurn.ts";
import { stepSimulation } from "../src/engine/simulation.ts";
import { startArchive } from "../src/account/archive.ts";
const { values } = parseArgs({ options: { layout: { type: "string" }, against: { type: "string" }, lang: { type: "string" } } });
const folder = runFolder("browser");

async function announcementSmoke(page) {
  // The next family takes this island from 11 residents to 12, which both
  // changes the street plan and triggers the second harbour announcement.
  const town = generate("fresh");
  while (town.tick < 223) {
    if (town.tick % 60 === 0) dreamTurn(town);
    stepSimulation(town);
  }
  const save = snapshot(startArchive(town), { scenario: "fresh", tutorial: false, daylightOnly: false });
  await page.evaluate(raw => __hk.import(raw), save);
  await page.waitForFunction(() => !__hk.planning);
  await page.evaluate(() => {
    // Hold just the route request until we have observed several frames.
    // This exercises the real worker without relying on the machine's speed.
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (data, ...args) {
      if (!data?.surfaces || ![224, 240].includes(__hk.state().tick)) return send.call(this, data, ...args);
      window.resumeRoutes = () => {
        delete window.resumeRoutes;
        send.call(this, data, ...args);
      };
    };
    __hk.speed(3);
  });
  for (const tick of [224, 240]) {
    await page.waitForFunction(t => window.resumeRoutes && __hk.state().tick === t, tick);
    if (tick === 224) assert.equal(await page.evaluate(() => __hk.state().notices[0]?.code), "harbor_2");
    else assert.ok(await page.evaluate(() => JSON.parse(__hk.export()).progress.earned.includes("village")));
    await page.evaluate(() => { __hk.samples.length = 0; });
    await frames(page, 6);
    const held = await page.evaluate(() => __hk.samples.filter(f => f.dt > 0));
    assert.ok(held.length && held.every(f => f.drawn && f.steps === 0), "Animation stopped or economy ran ahead");
    await page.evaluate(() => __hk.speed(0));
    await frames(page, 3);
    assert.equal(await page.evaluate(() => __hk.samples.at(-1).drawn), false);
    await page.evaluate(() => { window.resumeRoutes(); __hk.speed(3); });
    await page.waitForFunction(t => __hk.state().tick > t, tick);
  }
}

async function panelSmoke(browser, url) {
  const page = await browser.newPage();
  const clean = watch(page);
  page.setDefaultTimeout(5000);
  try {
    await start(page, url, "town", true, values.lang);
    await page.locator("#routes").click();
    await page.locator("aside canvas").waitFor();
    await page.locator("#inspect").selectOption("residents");
    await page.locator("aside pre").filter({ hasText: "activity" }).waitFor();
    await page.locator("#event").selectOption("drought");
    await page.locator("#inject").click();
    await page.locator("#step").click();
    assert.equal(await page.evaluate(() => __hk.state().droughtTicksRemaining), 99);
    const download = page.waitForEvent("download");
    await page.locator("#export").click();
    const path = folder + "/town-drought.json";
    await (await download).saveAs(path);
    await page.evaluate(() => __hk.load("fresh"));
    await page.locator("#file").setInputFiles(path);
    await page.waitForFunction(() => __hk.state().droughtTicksRemaining === 99);
    await announcementSmoke(page);
    clean();
  } finally {
    await page.close();
  }
}
const report = [];
async function play(browser, url, layout) {
  assert.ok(Object.hasOwn(sizes, layout), "Unknown viewport " + layout);
  const [width, height] = sizes[layout];
  const startTime = performance.now();
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: layout !== "desktop" });
  const clean = watch(page);
  page.setDefaultTimeout(5000);
  const act = (action, id) => '[data-action="' + action + '"]' + (id ? '[data-id="' + id + '"]' : "");
  const title = (id) => act("title", id);
  const data = () =>
    page.evaluate(() => {
      const s = __hk.state();
      return {
        tick: s.tick,
        speed: s.speed,
        gold: s.gold,
        count: s.buildings.length,
        research: s.discoveries?.length ?? 0,
      };
    });
  let stage = "start";
  async function tap(selector) {
    stage = selector;
    const control = page.locator(selector + ":visible").first();
    // The running clock can replace the speed bar between frames. Measure
    // the current control in one turn, then let click/tap re-resolve and scroll.
    const box = await control.evaluate(el => {
      const {width, height} = el.getBoundingClientRect();
      return {width, height};
    });
    assert.ok(
      box && box.width >= 43.5 && box.height >= 43.5,
      selector + " small target " + JSON.stringify(box),
    );
    if (layout === "desktop") await control.click();
    else await control.tap();
    await frames(page, 2);
    clean();
  }
  async function load(id) {
    stage = id;
    await page.evaluate((id) => __hk.load(id), id);
    await frames(page, 5);
  }
  async function open(id) {
    await page.evaluate((id) => __hk.open(id), id);
    await frames(page);
  }
  async function shot(name) {
    stage = name;
    await page.evaluate(() => __hk.settle());
    await frames(page, 4);
    clean();
    const issues = await page.evaluate(() => {
      const result = [];
      if (document.documentElement.scrollWidth > innerWidth) result.push("horizontal overflow");
      for (const modal of document.querySelectorAll(".modal,.modal-body")) {
        const r = modal.getBoundingClientRect();
        if (
          r.left < -1 ||
          r.top < -1 ||
          r.right > innerWidth + 1 ||
          r.bottom > innerHeight + 1 ||
          modal.scrollWidth > modal.clientWidth + 2
        )
          result.push("clipped " + modal.className);
      }
      const selector = document.querySelector(".modal")
        ? ".modal button"
        : ".hud-top button,.visit-strip button,.inspector button";
      for (const b of document.querySelectorAll(selector)) {
        // Chromium can give a button inside a closed <details> a full-size
        // rectangle. Only hit-test it once the player can see it.
        if (!b.checkVisibility()) continue;
        const r = b.getBoundingClientRect(),
          x = r.left + r.width / 2,
          y = r.top + r.height / 2;
        if (
          !r.width ||
          b.disabled ||
          b.closest("[inert]") ||
          x < 0 ||
          x >= innerWidth ||
          y < 0 ||
          y >= innerHeight
        )
          continue;
        let clipped = false;
        for (let p = b.parentElement; p; p = p.parentElement) {
          const pr = p.getBoundingClientRect(),
            style = getComputedStyle(p);
          if (
            (/auto|scroll|hidden/.test(style.overflowY) && (y < pr.top || y > pr.bottom)) ||
            (/auto|scroll|hidden/.test(style.overflowX) && (x < pr.left || x > pr.right))
          )
            clipped = true;
        }
        if (!clipped && !b.contains(document.elementFromPoint(x, y)))
          result.push("covered " + b.outerHTML.slice(0, 100));
      }
      return result;
    });
    const file = layout + "-" + name + ".png";
    const bytes = await page.screenshot({ path: folder + "/" + file, animations: "disabled" });
    assert.deepEqual(issues, [], file + " " + issues.join(", "));
    const row = { file, ...(await data()) };
    if (values.against) {
      row.changedFraction = await page.evaluate(
        async (images) => {
          const pixels = await Promise.all(
            images.map(async (raw) => {
              const img = new Image();
              img.src = "data:image/png;base64," + raw;
              await img.decode();
              if (img.width !== innerWidth || img.height !== innerHeight)
                throw Error("Baseline resolution mismatch");
              const c = document.createElement("canvas");
              c.width = Math.ceil(innerWidth / 8);
              c.height = Math.ceil(innerHeight / 8);
              const ctx = c.getContext("2d");
              ctx.imageSmoothingQuality = "high";
              ctx.drawImage(img, 0, 0, c.width, c.height);
              return ctx.getImageData(0, 0, c.width, c.height).data;
            }),
          );
          let changed = 0;
          for (let i = 0; i < pixels[0].length; i += 4)
            if ([0, 1, 2].some((j) => Math.abs(pixels[0][i + j] - pixels[1][i + j]) > 36)) changed++;
          return (changed * 4) / pixels[0].length;
        },
        [readFileSync(values.against + "/" + file).toString("base64"), bytes.toString("base64")],
      );
      assert.ok(row.changedFraction < 0.05, file + " changed by " + row.changedFraction);
    }
    report.push(row);
  }
  /** After a building is placed its tool stays selected, but a tap on another building opens that one. */
  async function openAfterBuilding() {
    stage = "open after building";
    const site = await page.evaluate(async () => {
      const { canPlaceBuilding } = await import("/src/engine/simulation.ts");
      const { anchorForTap } = await import("/src/ui/advice.ts");
      const s = __hk.state();
      const free = ({ x, y }) => {
        const at = anchorForTap("house", { x, y });
        return canPlaceBuilding(s, "house", at.x, at.y).ok;
      };
      // A free plot with open ground around it, so no neighbouring model covers the tap.
      const near = [-2, -1, 0, 1, 2].flatMap((x) => [-2, -1, 0, 1, 2].map((y) => [x, y]));
      const tile = s.tiles.find((t) => near.every(([x, y]) => free({ x: t.x + x, y: t.y + y })));
      const kontor = s.buildings.find((b) => b.type === "kontor");
      return { tile: { x: tile.x, y: tile.y }, building: kontor.id };
    });
    const tapMap = async (x, y) => {
      if (layout === "desktop") await page.mouse.click(x, y);
      else await page.touchscreen.tap(x, y);
      await frames(page, 3);
    };
    const focus = async () => {
      await page.evaluate((id) => __hk.focus(id), site.building);
      await page.evaluate(() => __hk.settle());
      await frames(page, 3);
      // focus() also selects the building. Escape clears that below.
      return page.evaluate((id) => {
        const b = __hk.state().buildings.find((b) => b.id === id);
        return __hk.point(b.x + 0.5, b.y + 0.5);
      }, site.building);
    };
    const inspector = page.locator(".panel.inspector");
    const before = (await data()).count;
    const at = await focus();
    await page.keyboard.press("Escape");
    await tap('[data-action="dock-page"][data-page="village"]');
    await tap('.dock-item[data-tool="house"]');
    // Before anything is built, the tap still explains why this plot is taken.
    await tapMap(at.x, at.y);
    await page.locator(".place-bar.is-invalid").waitFor();
    assert.equal(await inspector.count(), 0);
    await page.evaluate(({ x, y }) => __hk.camera({ targetX: x, targetZ: y, distance: 18 }), site.tile);
    await frames(page, 3);
    const plot = await page.evaluate(({ x, y }) => __hk.point(x, y), site.tile);
    await tapMap(plot.x, plot.y);
    await tap(act("confirm-placement"));
    assert.equal((await data()).count, before + 1);
    await page.evaluate((id) => {
      const b = __hk.state().buildings.find((b) => b.id === id);
      __hk.camera({ targetX: b.x + 0.5, targetZ: b.y + 0.5, distance: 12 });
    }, site.building);
    await frames(page, 3);
    await tapMap(at.x, at.y);
    await inspector.waitFor();
    assert.equal(await page.locator(".place-bar").count(), 0);
    assert.equal((await data()).count, before + 1);
    clean();
  }
  try {
    await start(page, url, "fresh", false, values.lang);
    if (layout === "landscape" || layout === "portrait") {
      await cameraTouch(page, tap);
      await load("fresh");
    }
    await tap('[data-speed="1"]');
    assert.equal((await data()).speed, 1);
    await page.waitForFunction(() => __hk.state().tick > 0);
    await tap('[data-speed="0"]');
    const paused = await data();
    assert.equal(paused.speed, 0);
    await frames(page, 20);
    assert.equal((await data()).tick, paused.tick);
    await load("fresh");
    await page.evaluate(() => (__hk.hold = true));
    await open("menu");
    await tap(title("tutorial"));
    for (const type of ["woodcutter", "fishery", "house", "rose_garden"]) {
      await tap(title("lesson"));
      if (type === "house") {
        await tap(act("building-turn"));
        await shot("planning");
      }
      await tap(act("confirm-placement"));
      assert.ok(
        await page.evaluate(
          (t) =>
            __hk.state().buildings.some((b) => b.type === t && (t !== "house" || b.facing !== undefined)),
          type,
        ),
        type,
      );
      if (type === "woodcutter") {
        // A temporary 3× run leaves the chosen speed untouched, even during a save.
        const rush = act("short-wait");
        assert.equal(await page.locator(rush).count(), 0);
        await tap('[data-speed="2"]');
        await tap(rush);
        await page.locator('[data-speed="3"][aria-pressed="true"]').waitFor();
        assert.equal((await data()).speed, 2);
        await shot("short-wait");
        await tap(rush);
        await page.locator('[data-speed="2"][aria-pressed="true"]').waitFor();
        await tap(rush);
        await page.evaluate(() => (__hk.hold = false));
        await page.waitForFunction(() => __hk.state().buildings.some(b => b.type === "woodcutter" && b.buildProgress >= 100));
        await page.evaluate(() => (__hk.hold = true));
        await page.locator('[data-speed="2"][aria-pressed="true"]').waitFor();
        assert.equal(await page.locator(rush).count(), 0);
      }
      await page.evaluate(() => __hk.step(120));
    }
    await page.locator(title("tour")).waitFor();
    await shot("tutorial");
    const island = await page.evaluate(() => __hk.export());
    const beforeLetter = await data();
    await tap(title("meet"));
    await shot("first-letter");
    await tap('[data-action="folk-reply"][data-id="0"][data-choice="0"]');
    await tap('[data-action="folk-reply"][data-id="0"][data-choice="open"]');
    await page.locator(".folk-letter").waitFor();
    assert.deepEqual(await data(), beforeLetter);
    const readLetter = await page.evaluate(() => __hk.export());
    await page.evaluate((raw) => __hk.import(raw), readLetter);
    assert.equal(await page.locator(title("meet")).count(), 0);
    assert.equal(await page.evaluate(() => __hk.state().story.neighbors[0].opened), beforeLetter.tick);
    await page.evaluate((raw) => __hk.import(raw), island);
    await tap(title("meet"));
    await tap('[data-action="folk-reply"][data-id="0"][data-choice="1"]');
    await tap(act("folk-garden"));
    await tap('.site-controls [data-action="suggest"]');
    await shot("letter-garden");
    assert.deepEqual(await data(), beforeLetter);
    await tap(act("confirm-placement"));
    assert.equal((await data()).count, beforeLetter.count + 1);
    await tap('.res-pop[data-modal="neighbors"]');
    await page.locator('[data-action="folk-reply"][data-choice="open"]').waitFor();
    await page.evaluate((raw) => __hk.import(raw), island);
    await tap(title("tour"));
    await tap(act("visit-control", "exit"));
    await load("town");
    await shot("town");
    await openAfterBuilding();
    if (layout !== "desktop") {
      await load("town");
      await roadTouch(page, tap, shot);
      await load("merchant");
      await traderRepeat(page, tap, shot);
      await page.evaluate(() => localStorage.removeItem("hafenkrone.ui.tradeAmount"));
    }
    await load("town");
    for (const type of ["cart", "walk"]) {
      await open("chart");
      await tap(act("visit", type));
      await page.evaluate(() => __hk.step(5));
      await page.locator(".visit-strip").waitFor();
      await tap(act("visit-control", "exit"));
    }
    await open("chart");
    await tap(act("chart-mode", "streets"));
    await shot("streets");
    await tap(act("chart-focus"));
    await tap(act("plan-connection"));
    const count = (await data()).count;
    await tap(act("confirm-placement"));
    assert.ok((await data()).count > count);
    await load("merchant");
    await tap(".ctl-trader");
    const gold = (await data()).gold;
    await tap(act("trade-amount") + '[data-amount="10"]');
    await tap(act("trade") + '[data-dir="buy"][data-good="cloth"]');
    assert.equal(await page.evaluate(() => __hk.state().goods.cloth), 10);
    assert.ok((await data()).gold < gold);
    await tap(act("trade-rules"));
    const buy = page.locator(act("trade-rule") + '[data-good="wool"][data-side="buy"]');
    assert.equal(await buy.inputValue(), "");
    await buy.selectOption("15");
    await shot("trade-rules");
    const withRules = await page.evaluate(() => __hk.export());
    await page.evaluate((raw) => __hk.import(raw), withRules);
    assert.equal(await page.evaluate(() => __hk.state().trader.rules.wool.buy), 15);
    await tap(".ctl-trader");
    assert.equal(await page.locator(act("trade-amount") + '[aria-pressed="true"]').getAttribute("data-amount"), "10");
    if (!(await buy.isVisible())) await tap(act("trade-rules"));
    await buy.selectOption("");
    assert.equal(await page.evaluate(() => __hk.state().trader.rules?.wool?.buy), undefined);
    // A cancelled native picker can swallow pointerup and emit no change.
    await buy.dispatchEvent("pointerdown");
    await page.keyboard.press("Escape");
    await buy.waitFor({ state: "detached" });
    await load("town");
    await open("discoveries");
    const before = await data();
    await tap(act("research") + ":enabled");
    assert.equal((await data()).research, before.research + 1);
    await open("harbor");
    await tap('[data-tab="goals"][data-action="book-tab"]');
    await tap(act("dream", "follow"));
    await page.locator(".dream.tracked").first().waitFor();
    await page.evaluate(() => {
      const archive = JSON.parse(__hk.export());
      const town = archive.towns.find((s) => s.seed === archive.active);
      town.gold = 30000;
      Object.assign(town.stats, { toolsProduced: 180, breadProduced: 120, ciderProduced: 100 });
      delete town.story.honors.craft;
      __hk.import(JSON.stringify(archive));
    });
    await frames(page, 5);
    await tap(".ctl-harbor[data-ready-honors]");
    await shot("honors-ready");
    const craft = '.honor-ready-callout [data-kind="craft"]';
    await tap(craft + act("dream", "ask"));
    assert.equal((await data()).gold, 30000);
    await tap(craft + act("dream", "back"));
    assert.equal((await data()).gold, 30000);
    await tap(craft + act("dream", "ask"));
    await tap(craft + act("dream", "fund"));
    assert.equal((await data()).gold, 20500);
    assert.equal(await page.locator(craft).count(), 0);
    await load("town");
    await page.evaluate(() => __hk.event("crisis"));
    const raw = await page.evaluate(() => __hk.export());
    await load("fresh");
    await page.evaluate((raw) => __hk.import(raw), raw);
    assert.equal(await page.evaluate(() => __hk.state().goods.wood), 0);
    const id = await page.evaluate(
      () => __hk.state().buildings.find((b) => b.type === "woodcutter" && b.paused).id,
    );
    await page.evaluate((id) => __hk.focus(id), id);
    await shot("shortage");
    await tap(act("toggle-pause"));
    await page.evaluate(() => __hk.step(300));
    assert.ok(await page.evaluate(() => __hk.state().goods.wood > 0));
    await open("menu");
    await tap(title("saves"));
    await page.fill("#save-name", "Lab 1492");
    await tap(title("copy"));
    await page.locator(title("load")).first().waitFor();
    const saved = await data();
    await load("fresh");
    await open("menu");
    await tap(title("saves"));
    await tap(title("load"));
    await tap(title("confirm"));
    await page.locator("#save-name").waitFor({ state: "detached" });
    assert.deepEqual(await data(), saved);
    await load("market");
    await tap(act("observe"));
    await shot("quiet");
    await tap(act("observe"));
    await tap('[data-modal="calendar"]');
    await tap(act("stall", "cloth"));
    assert.equal(await page.evaluate(() => __hk.state().story.stall), "cloth");
    await shot("stalls");
    await open("harbor");
    await tap('[data-tab="goals"][data-action="book-tab"]');
    await tap(".public-works > summary");
    await tap(".public-works > div:first-of-type summary");
    assert.ok(await page.locator(".public-works > div:first-of-type [data-action=commission]").evaluate(b => b.checkVisibility()));
    await shot("works");
    if (layout === "desktop") {
      // Fund a visual fixture in the isolated lab. Every stage must still pass the real invoice.
      await page.evaluate(() => {
        const s = __hk.state();
        s.gold = 120000;
        Object.assign(s.goods, { cider: 44, tools: 44, cloth: 44, wood: 180 });
      });
      for (const [index, kind] of ["garden", "quay", "academy"].entries()) {
        for (let stage = 0; stage < 3; stage++) {
          await open("menu");
          await open("harbor");
          await tap(".public-works > summary");
          await tap(".public-works > div:nth-of-type(" + (index + 1) + ") summary");
          await tap(act("commission", kind + "-" + stage));
          assert.equal(await page.evaluate((k) => __hk.state().story.works[k], kind), stage + 1);
        }
        await tap(act("observe"));
        await shot("district-" + kind);
        await tap(act("observe"));
      }
      const completed = await page.evaluate(() => __hk.export());
      await page.evaluate((raw) => __hk.import(raw), completed);
      assert.deepEqual(await page.evaluate(() => __hk.state().story.works), {
        garden: 3,
        quay: 3,
        academy: 3,
      });
    }
    await open("menu");
    await tap(title("new"));
    await tap(title("small"));
    await tap(".economy-choices label:last-of-type");
    await shot("difficulty");
    await tap(title("confirm"));
    await page.waitForFunction(() => __hk.state().mode === "challenge");
    assert.equal(await page.evaluate(() => __hk.state().goods.wood), 32);
    clean();
    assert.equal(
      await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("hafenkrone.voyage."))),
      false,
    );
    console.log(layout, "passed", Math.round(performance.now() - startTime), "ms");
  } catch (error) {
    console.error(layout, stage, await page.evaluate(() => document.body.innerText.slice(-400)));
    await page.screenshot({ path: folder + "/" + layout + "-failure.png" });
    const raw = await page.evaluate(() => window.__hk?.export());
    if (raw) writeFileSync(folder + "/" + layout + "-failure.json", raw);
    clean();
    throw error;
  } finally {
    await page.close();
  }
}
await withLab(async (browser, url) => {
  if (!values.layout) await panelSmoke(browser, url);
  for (const layout of values.layout?.split(",") ?? Object.keys(sizes)) await play(browser, url, layout);
});
json(folder + "/screens.json", report);

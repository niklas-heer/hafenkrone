/**
 * Real touches on the two controls that used to need the most taps: the ends of a planned road and
 * the amounts at the trader. `browser.mjs` runs both. Run this file alone for a quick look:
 * node tools/controls.mjs --layout=phone,landscape
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { frames, sizes, start, watch, withLab } from "./browser-kit.mjs";
import { runFolder } from "./runs.mjs";

const PLACE = ".road-panel";

/** Moves both ends of a route by drag and by tap, and checks that every other gesture still works. */
export async function roadTouch(page, tap, shot = async () => {}) {
  const session = await page.context().newCDPSession(page);
  const input = async (type, ...points) => {
    await session.send("Input.dispatchTouchEvent", {
      type, touchPoints: points.map(([x, y], id) => ({ x: Math.round(x), y: Math.round(y), id })),
    });
    await frames(page, 2);
  };
  const camera = () => page.evaluate(() => JSON.parse(__hk.export()).lab.camera);
  const gold = () => page.evaluate(() => __hk.state().gold);
  const title = () => page.locator(PLACE + " strong").first().innerText();
  const hint = () => page.locator(PLACE + " .place-text > span").first().innerText();
  const point = async ({ x, y }) => {
    const p = await page.evaluate(({ x, y }) => __hk.point(x, y), { x, y });
    return [p.x, p.y];
  };
  /** What the panel must say for this route, planned with the game's own code. */
  const route = (from, to) => page.evaluate(async ([from, to]) => {
    const { planRoad } = await import("/src/engine/roads.ts");
    const { PLAN } = await import("/src/i18n/planning.ts");
    const plan = planRoad(__hk.state(), from, to);
    return { title: PLAN.route(plan.fresh.length, plan.gold), gold: plan.gold };
  }, [from, to]);
  const expectRoute = async (from, to, why) => assert.equal(await title(), (await route(from, to)).title, why);
  const drag = async (a, b) => {
    await input("touchStart", a);
    await input("touchMove", [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    await input("touchMove", b);
    await input("touchEnd");
  };
  const touch = async (tile) => {
    const [x, y] = await point(tile);
    await page.touchscreen.tap(x, y);
    await frames(page, 3);
  };
  try {
    // Open ground, so no model covers a tap and every route has its own length.
    const ground = await page.evaluate(async () => {
      const { canPlaceBuilding } = await import("/src/engine/simulation.ts");
      const s = __hk.state();
      const free = (x, y) => canPlaceBuilding(s, "road", x, y).ok;
      const tile = s.tiles.find((t) => {
        for (let x = -1; x <= 5; x++) for (let y = -1; y <= 4; y++) if (!free(t.x + x, t.y + y)) return false;
        return true;
      });
      s.gold = 5000;
      return tile && { x: tile.x, y: tile.y };
    });
    assert.ok(ground, "no open ground for the road check");
    const tile = (x, y) => ({ x: ground.x + x, y: ground.y + y });
    const [a, b, c, d] = [tile(0, 0), tile(4, 0), tile(1, 2), tile(4, 3)];
    const aim = (distance) => page.evaluate(([x, y, distance]) => {
      __hk.camera({ targetX: x, targetZ: y, distance, yaw: 0, pitchOffset: 0.2 });
    }, [ground.x + 2, ground.y + 2.5, distance]);
    await aim(20);
    await tap('.dock-item[data-tool="road"]');
    const before = await gold();
    await touch(a);
    await touch(b);
    await expectRoute(a, b, "two taps");
    await shot("road-planned");

    await drag(await point(a), await point(c));
    await expectRoute(c, b, "dragging the start must keep the destination");
    await drag(await point(b), await point(d));
    await expectRoute(c, d, "dragging the destination must keep the start");

    const calm = await hint();
    await touch(c);
    assert.notEqual(await hint(), calm, "a tapped end should ask for its new tile");
    await shot("road-picked");
    await touch(a);
    await expectRoute(a, d, "tap the start, then its new tile");
    await touch(d);
    await touch(d);
    assert.equal(await hint(), calm, "a second tap lets the end go");
    await touch(d);
    await touch(b);
    await expectRoute(a, b, "tap the destination, then its new tile");

    // Anywhere else one finger pans.
    let view = await camera();
    const [px, py] = await point(tile(2, 3));
    await drag([px, py], [px + 60, py - 30]);
    assert.notEqual((await camera()).targetX, view.targetX, "one finger should pan beside the ends");
    await expectRoute(a, b, "panning must not touch the route");
    await aim(20);
    await frames(page, 2);

    // A second finger turns the drag into a pinch and brings the old route back.
    view = await camera();
    const [sx, sy] = await point(a);
    const [cx, cy] = await point(c);
    await input("touchStart", [sx, sy]);
    await input("touchMove", [cx, cy]);
    await expectRoute(c, b, "the route follows the finger");
    await input("touchStart", [cx, cy], [cx + 120, cy]);
    await expectRoute(a, b, "a second finger restores the route");
    await input("touchMove", [cx - 25, cy - 40], [cx + 145, cy + 40]);
    await input("touchEnd");
    const turned = await camera();
    assert.ok(turned.distance < view.distance && turned.yaw !== view.yaw, "pinch and rotate must work during planning");
    await expectRoute(a, b, "pinching must not touch the route");
    await aim(20);
    await frames(page, 2);
    await input("touchStart", [sx, sy]);
    await input("touchMove", [cx, cy]);
    await input("touchCancel");
    await expectRoute(a, b, "a cancelled touch restores the route");

    // Cancelling the plan while a finger still holds one end must not bring the route back.
    await input("touchStart", [sx, sy]);
    await input("touchMove", [cx, cy]);
    await expectRoute(c, b, "the start follows the finger");
    await page.evaluate(() => document.querySelector('[data-action="cancel-placement"]').click());
    await input("touchMove", [sx, sy]);
    await input("touchEnd");
    const left = await page.locator(PLACE + " strong").allInnerTexts();
    for (const from of [a, c]) assert.ok(!left.includes((await route(from, b)).title), "a cancelled route came back");
    if (!left.length) await tap('.dock-item[data-tool="road"]');
    await touch(a);
    await touch(b);
    await expectRoute(a, b, "a new route after cancelling");

    // Far out a tile is smaller than a finger. The marker still catches it 20 px away.
    await aim(60);
    await frames(page, 2);
    const [fx, fy] = await point(a);
    const [tx, ty] = await point(tile(0, 3));
    await shot("road-far");
    await drag([fx - 20, fy], [tx, ty]);
    await expectRoute(tile(0, 3), b, "the marker should be a 44 px target when zoomed out");

    assert.equal(await gold(), before, "planning must not cost gold");
    const price = (await route(tile(0, 3), b)).gold;
    await tap('[data-action="confirm-placement"]');
    assert.equal(await gold(), before - price, "the confirmed price is the one shown last");
    await tap('[data-action="cancel-placement"]');
  } finally {
    await session.detach();
  }
}

/** Repeats a sale, takes the larger amount offered below it and looks for both after a reload. */
export async function traderRepeat(page, tap, shot = async () => {}) {
  const trade = (dir, good) => `[data-action="trade"][data-dir="${dir}"][data-good="${good}"]`;
  const goods = (good) => page.evaluate((good) => __hk.state().goods[good], good);
  await page.evaluate(() => { __hk.state().goods.wood = 60; });
  await tap(".ctl-trader");
  await tap('[data-action="trade-amount"][data-amount="5"]');
  assert.equal(await page.locator(".trade-more").count(), 0);
  const button = trade("sell", "wood") + ":not([data-amount])";
  await page.locator(button).scrollIntoViewIfNeeded();
  // The larger amounts must be in view at once, wherever the good stands in the dialog.
  const inView = (good) => page.evaluate((good) => {
    const body = document.querySelector(".modal-body").getBoundingClientRect();
    const more = document.querySelector(`[data-more="${good}"]`).getBoundingClientRect();
    return more.top >= body.top - 1 && more.bottom <= body.bottom + 1;
  }, good);
  const at = () => page.locator(button).evaluate((el) => { const { x, y } = el.getBoundingClientRect(); return [x, y]; });
  const place = await at();
  await tap(button);
  assert.equal(await goods("wood"), 55);
  assert.ok((await at()).every((v, i) => Math.abs(v - place[i]) < 1.5), "the tapped button must not move");
  assert.ok(await inView("wood"), "larger amounts opened out of view");
  const offers = page.locator(".trade-more [data-action=trade]");
  assert.ok((await offers.count()) >= 2);
  assert.ok(await page.locator(".table-wrap").evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "the table is cut off");
  await shot("trader-repeat");
  // The label and the trade must agree.
  const amount = Number(await offers.last().getAttribute("data-amount"));
  assert.ok((await offers.last().innerText()).includes(String(amount)));
  await tap(`[data-more="wood"] [data-amount="${amount}"]`);
  assert.equal(await goods("wood"), 55 - amount);
  assert.ok((await goods("wood")) >= 6, "a stock for the next days stays");
  // The next good opens its own row, and its button stays under the finger too.
  const buy = trade("buy", "tools") + ":not([data-amount])";
  const top = () => page.locator(buy).evaluate((el) => el.getBoundingClientRect().top);
  await page.locator(buy).scrollIntoViewIfNeeded();
  const height = await top();
  await tap(buy);
  assert.ok(Math.abs((await top()) - height) < 1.5, "the next good moved under the finger");
  assert.ok(await inView("tools"));
  await shot("trader-next");
  await tap(button);
  await tap('[data-more="wood"] [data-action="trade-rules"]');
  assert.ok(await page.locator('[data-rule="wood"] [data-side="sell"]').evaluate((el) => el === document.activeElement));
  await shot("trader-rule");
  const chosen = () => page.locator('[data-action="trade-amount"][aria-pressed="true"]').getAttribute("data-amount");
  await tap('[data-action="trade-amount"][data-amount="25"]');
  await tap('[data-action="trade-amount"][data-amount="Infinity"]');
  assert.equal(await chosen(), "Infinity");
  await tap('.modal-head [data-action="open-modal"]');
  await tap(".ctl-trader");
  assert.equal(await chosen(), "25", "Max. lasts one visit, the last number stays");
  await tap('.modal-head [data-action="open-modal"]');
  await page.reload();
  await page.waitForFunction(() => window.__hk?.ready, null, { timeout: 60000 });
  await tap(".ctl-trader");
  assert.equal(await chosen(), "25", "the amount should survive a reload");
  await tap('[data-action="trade-amount"][data-amount="5"]');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { layout: { type: "string" }, lang: { type: "string" } } });
  const folder = runFolder("controls");
  await withLab(async (browser, url) => {
    for (const layout of values.layout?.split(",") ?? ["landscape", "portrait", "phone"]) {
      const [width, height] = sizes[layout];
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
      page.setDefaultTimeout(5000);
      const clean = watch(page);
      const tap = async (selector) => {
        const control = page.locator(selector + ":visible").first();
        const { width, height } = await control.evaluate((el) => el.getBoundingClientRect().toJSON());
        assert.ok(width >= 43.5 && height >= 43.5, selector + " small target");
        await control.tap();
        await frames(page, 2);
        clean();
      };
      const shot = async (name) => {
        await frames(page, 3);
        await page.screenshot({ path: `${folder}/${layout}-${name}.png` });
      };
      try {
        await start(page, url, "town", false, values.lang);
        await roadTouch(page, tap, shot);
        await start(page, url, "merchant", false, values.lang);
        await traderRepeat(page, tap, shot);
        clean();
        console.log(layout, "passed");
      } catch (error) {
        await shot("failure");
        throw error;
      } finally {
        await page.close();
      }
    }
  });
  console.log(folder);
}

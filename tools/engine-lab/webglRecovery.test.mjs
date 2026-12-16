import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { waitForWebGL } from "./webglRecovery.mjs";

function setup(t, install) {
  t.mock.timers.enable({ apis:["setTimeout"] });
  const canvas = new EventTarget();
  let lost = true;
  canvas.getContext = () => ({isContextLost: () => lost});
  const page = new EventTarget();
  const failures = [];
  let restored = 0;
  waitForWebGL(canvas, install, (error, retry) => failures.push({error, retry}), () => restored++, page);
  return {
    failures,
    restored: () => restored,
    hide(value) {
      page.hidden = value;
      page.dispatchEvent(new Event("visibilitychange"));
    },
    restore() {
      lost = false;
      canvas.dispatchEvent(new Event("webglcontextrestored"));
    },
  };
}

test("a long app switch does not expire the WebGL recovery window", async t => {
  const view = setup(t, async () => {});
  t.mock.timers.tick(5000);
  view.hide(true);
  t.mock.timers.tick(90000);
  view.hide(false);
  t.mock.timers.tick(6000);
  view.restore();
  await setImmediate();
  t.mock.timers.tick(11000);
  assert.deepEqual(view.failures, []);
  assert.equal(view.restored(), 1);
});

test("a late restore dismisses the prompt and shares a simultaneous retry", async t => {
  let calls = 0;
  const view = setup(t, async () => { calls++; });
  t.mock.timers.tick(10001);
  assert.equal(view.failures.length, 1);
  const retry = view.failures[0].retry;
  await assert.rejects(retry(), /still unavailable/);
  view.restore();
  await retry();
  await setImmediate();
  assert.equal(calls, 1);
  assert.equal(view.restored(), 1);
});

test("a failed reinstall leaves a working retry", async t => {
  let calls = 0;
  const view = setup(t, async () => { if (!calls++) throw Error("init failed"); });
  view.restore();
  await setImmediate();
  assert.equal(view.failures[0].error.message, "init failed");
  await view.failures[0].retry();
  assert.equal(calls, 2);
});

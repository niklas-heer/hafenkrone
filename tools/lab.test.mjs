import test from "node:test";
import assert from "node:assert/strict";
import { loadGame, play, MAPS } from "./first-hour.mjs";
import { renderReport } from "./balance-report.mjs";
const game = await loadGame(process.cwd());
const job = {
  group: "test",
  profile: "beginner",
  map: "kapland",
  seed: MAPS.kapland.seed,
  minutes: 4,
  trace: true,
};
test("identical conditions replay every action and measure real goods", () => {
  const a = play(game, job),
    b = play(game, job);
  assert.deepEqual(a, b);
  assert.equal(a.trace.length, 16);
  assert.ok(a.goods.wood.made > 0 && a.goods.wood.used > 0);
  assert.ok(a.deliveries.completedLegs > 0);
  assert.ok(a.decisions.beats > 0);
  const c = play(game, { ...job, config: { gold: 0 } });
  assert.notEqual(a.digest, c.digest);
  assert.equal(c.initialGold, 0);
  const html = renderReport({
    settings: job,
    revisions: {},
    runs: [{ ...job, before: a, after: c, profile: "<script>" }],
  });
  assert.ok(html.includes('class="warn"'));
  assert.ok(html.includes("<polyline"));
  assert.ok(!html.includes("<script>"));
});
test("specialists take different decisions on the same island", () => {
  const a = play(game, { ...job, minutes: 10, profile: "garden" }),
    b = play(game, { ...job, minutes: 10, profile: "study" });
  assert.ok(a.final.buildings.rose_garden > 0);
  assert.ok(b.final.discoveries > 0);
  assert.ok(a.final.projects > 0);
  assert.notEqual(a.digest, b.digest);
});

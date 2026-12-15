import { expect, it } from "vitest";
import { createInitialState } from "./simulation.ts";
import { serializeGameState, deserializeGameState } from "./save.ts";
import { commission, VENUES, workPlan, workSite } from "./works.ts";
import { WORKS } from "./story.ts";
import { createShipping, legTicks } from "./shipping.ts";

it("permits mixed cities, checks each invoice again and restores every stage", () => {
  let s = createInitialState(1492, 48, "classic");
  const fleet = createShipping(s);
  const ship = { kind: "jolle", level: 1 } as const;
  const duration = legTicks(fleet, ship, "salzwiek", s);
  s.stats.harborStage = 5;
  s.gold = 180000;
  for (const [i, kind] of WORKS.entries()) {
    const b = {
      ...s.buildings[0]!,
      type: VENUES[kind],
      id: 50 + i,
      buildProgress: 100,
      paused: false,
      onFire: false,
    };
    s.buildings.push(b);
    for (let j = 0; j < 3; j++) {
      const plan = workPlan(s, kind)!;
      s.goods.wood = plan.wood;
      s.goods[plan.good] = plan.goods - 1;
      const gold = s.gold;
      expect(commission(s, plan.id)).toBeUndefined();
      expect(s.gold).toBe(gold);
      s.goods[plan.good]++;
      if (i === 0 && j === 0) expect(commission(s, plan.id)).toBeUndefined();
      s.stats.festivals = 1;
      expect(commission(s, plan.id)).toBeDefined();
      expect(commission(s, plan.id)).toBeUndefined();
      expect(s.gold).toBe(gold - plan.gold);
      expect(s.goods[plan.good] + s.goods.wood).toBe(0);
    }
    expect(workPlan(s, kind)).toBeUndefined();
    expect(workSite(s, kind)).toBe(b);
  }
  expect(legTicks(fleet, ship, "salzwiek", s)).toBeLessThan(duration);
  s = deserializeGameState(serializeGameState(s))!;
  expect(s.story?.works).toEqual({ garden: 3, quay: 3, academy: 3 });
});

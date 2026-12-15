import { describe, expect, it } from "vitest";
import { CAMPAIGN_BASE, DESTINATIONS, STAGES, chartSeed, missionIndex } from "./destinations.ts";
import {
  chooseCharter,
  exhibitionOffers,
  purchaseForExhibition,
  contribute,
  currentStage,
  expeditionYield,
  finishStage,
  loadExpedition,
  ready,
  routeDividend,
  stagePlan,
} from "./campaign.ts";
import { createInitialState, foundCampaignTown, stepSimulation } from "./simulation.ts";
import { frontierSettings } from "./frontiers.ts";
import { createShipping } from "./shipping.ts";

describe("exhibition commissions", () => {
  it("buys only outstanding cargo and rejects expired or unaffordable offers atomically", () => {
    const s = createInitialState(CAMPAIGN_BASE + 20);
    const e = s.expedition!;
    e.stage = 2;
    e.charter = "work";
    e.paid = [55,28];
    expect(exhibitionOffers(s)).toEqual([]);
    s.trader.phase = "docked";
    s.trader.stock.grain = 12;
    const [offer] = exhibitionOffers(s);
    expect(offer).toMatchObject({ good: "grain", amount: 2 });
    s.gold = offer!.price - 1;
    expect(purchaseForExhibition(s,offer!.id)).toBe(false);
    s.gold++;
    const stock = { ...s.goods };
    const trades = s.stats.tradesCompleted;
    s.trader.stock.grain = 1;
    expect(purchaseForExhibition(s,offer!.id)).toBe(false);
    s.trader.stock.grain = 12;
    expect(purchaseForExhibition(s,offer!.id)).toBe(true);
    expect(purchaseForExhibition(s,offer!.id)).toBe(false);
    expect(s.stats.tradesCompleted).toBe(trades+1);
    expect(e.paid).toEqual([55,30]);
    expect(s.gold).toBe(0);
    expect(s.trader.stock.grain).toBe(10);
    expect(s.goods).toEqual(stock);
  });
  it("pairs each guild and province on a unique reproducible chart with five funded stages", () => {
    const charts = new Set<number>();
    for (let id = 0; id < DESTINATIONS; id++) {
      expect(missionIndex(CAMPAIGN_BASE + id)).toBe(id);
      const chart = chartSeed(id);
      charts.add(chart);
      expect([128, 160]).toContain(frontierSettings(chart)?.size);
      for (const path of ["work", "sail"] as const) {
        let cost = 0;
        for (let stage = 0; stage < STAGES; stage++) {
          const plan = stagePlan(id, stage, path);
          expect(plan.gold).toBeGreaterThan(cost);
          cost = plan.gold;
          expect(plan.cargo[0]![0]).not.toBe(plan.cargo[1]![0]);
          expect(new Set(plan.goals.map(([key]) => key)).size).toBe(plan.goals.length);
          if (stage >= 2)
            expect(plan.goals.some(([key]) => key === (path === "work" ? "delivery" : "voyages"))).toBe(true);
          if (stage === 4) expect(plan.goals).toContainEqual(["lighthouse", 1]);
        }
      }
    }
    expect(charts.size).toBe(100);
    expect(missionIndex(CAMPAIGN_BASE + 100)).toBeNull();
    expect(missionIndex(CAMPAIGN_BASE - 1)).toBeNull();
  });
  it("retains a reserve, prevents overpayment and checks objectives before spending gold", () => {
    const s = createInitialState(CAMPAIGN_BASE + 90);
    const stage = currentStage(s)!;
    const [[a, na], [b, nb]] = stage.cargo as [(typeof stage.cargo)[number], (typeof stage.cargo)[number]];
    const gold = s.gold;
    s.goods[a] = 15;
    s.goods[b] = 12;
    s.expedition!.automatic = true;
    for (let i = 0; i < 8; i++) stepSimulation(s);
    expect(s.expedition!.paid).toEqual([3, 0]);
    expect(s.goods[a]).toBe(12);
    expect(contribute(s, -1)).toBe(false);
    s.goods[a] = na;
    s.goods[b] = nb + 2;
    expect(contribute(s, 0)).toBe(true);
    expect(contribute(s, 0)).toBe(false);
    expect([s.goods[a], s.goods[b]]).toEqual([3, 2]);
    expect(finishStage(s)).toBe(false);
    s.stats.peakPopulation = 35;
    expect(ready(s)).toBe(true);
    expect(finishStage(s)).toBe(true);
    expect(s.gold).toBe(gold - stage.gold);
    expect(s.expedition).toEqual({ stage: 1, paid: [0, 0], automatic: false, charter: null });
    expect(finishStage(s)).toBe(false);
  });
  it("locks the chosen patron and starts its rewards only when the second stage is paid", () => {
    for (const path of ["work", "sail"] as const) {
      const s = createInitialState(CAMPAIGN_BASE + 10);
      expect(chooseCharter(s, path)).toBe(false);
      s.expedition!.stage = 1;
      const stage = currentStage(s)!;
      s.expedition!.paid = [stage.cargo[0]![1], stage.cargo[1]![1]];
      s.stats.deliveriesCompleted = 100;
      for (let i = 0; i < 5; i++) s.buildings.push({ ...s.buildings[0]!, type: "house", tier: 2, id: 100 + i });
      expect(finishStage(s)).toBe(false);
      expect(chooseCharter(s, path)).toBe(true);
      expect(expeditionYield(s, "cloth")).toBe(1);
      expect(finishStage(s)).toBe(true);
      expect(chooseCharter(s, path === "sail" ? "work" : "sail")).toBe(false);
      expect(expeditionYield(s, "cloth")).toBe(path === "work" ? 1.2 : 1);
      const before = s.gold;
      s.shipping = createShipping(s);
      s.shipping.voyages = 4;
      routeDividend(s, 3);
      expect(s.gold - before).toBe(path === "sail" ? 120 : 0);
    }
  });
  it("loads only the chosen guild gift, counting a seal just once", () => {
    const s = foundCampaignTown(CAMPAIGN_BASE, [10, 20, 20, 21, 30], 2);
    expect(s.goods.bread).toBe(14);
    expect(s.goods.cloth).toBe(0);
    expect(foundCampaignTown(CAMPAIGN_BASE, [20], 1).goods.cloth).toBe(0);
    expect(foundCampaignTown(1492, [20], 2).goods.bread).toBe(0);
  });

  it("bounds imports by the current stage and leaves regular towns alone", () => {
    expect(loadExpedition(1492, { stage: 5 })).toBeUndefined();
    expect(loadExpedition(CAMPAIGN_BASE, { stage: -1, paid: [999, 12], charter: "work" })).toEqual({
      stage: 0,
      paid: [10, 6],
      charter: null,
      automatic: false,
    });
    expect(loadExpedition(CAMPAIGN_BASE, { stage: 5, paid: [5, 5], automatic: true, charter: "sail" })).toEqual({
      stage: 5,
      paid: [0, 0],
      automatic: false,
      charter: "sail",
    });
    const s = createInitialState();
    expect(expeditionYield(s, "wood")).toBe(1);
    expect(contribute(s, 0)).toBe(false);
    expect(finishStage(s)).toBe(false);
  });
});

it("keeps all 100 original plans and separates the six new regional commissions", () => {
  const changed = [];
  for (let id = 0; id < 100; id++) {
    if (JSON.stringify(stagePlan(id, 4, "work", true)) !== JSON.stringify(stagePlan(id, 4, "work")))
      changed.push(id);
    for (const charter of ["work", "sail"] as const)
      for (let stage = 0; stage < 5; stage++) {
        const plan = stagePlan(id, stage, charter, true);
        expect(plan.cargo[0]![0]).not.toBe(plan.cargo[1]![0]);
        const paid = plan.cargo.map(([, n]) => n);
        expect(loadExpedition(CAMPAIGN_BASE + id, { charter, stage, paid }, true)?.paid).toEqual(paid);
      }
  }
  expect(changed).toEqual([2, 4, 5, 12, 34, 45]);
  for (const [id, key] of [
    [2, "flowerHomes"],
    [4, "allies"],
    [5, "friends"],
  ] as const) {
    expect(stagePlan(id, 4, "sail", true).goals.some(([goal]) => goal === key)).toBe(true);
    expect(stagePlan(id, 4, "sail", true).cargo[1]![0]).not.toBe(stagePlan(id, 4, "work", true).cargo[1]![0]);
  }
});

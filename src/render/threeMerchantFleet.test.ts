import { it, expect } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import { shippingAction } from "../engine/shipping.ts";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { MerchantFleet } from "./threeMerchantFleet.ts";
import { disposeObject3D } from "./threeRenderer.ts";
import { collectBankMaterials, createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

it("keeps the home fleet at sea, freezes it between ticks, and clears old berths on island changes", () => {
  const s = createInitialState(CAMPAIGN_BASE + 9);
  s.stats.harborStage = 1;
  s.goods.wood = 60;
  s.goods.tools = 40;
  const mats = createPaintedMaterialBank();
  const shared = collectBankMaterials(mats);
  const fleet = new MerchantFleet(mats, (group) => {
    disposeObject3D(group, shared);
    group.clear();
  });
  try {
    expect(shippingAction(s, "build:jolle")).toBe(true);
    expect(shippingAction(s, "build:jolle")).toBe(true);
    fleet.update(s, 0, true);
    const [first, second] = fleet.group.children;
    const start = first!.position.clone();
    expect(Math.abs(second!.position.x - start.x)).toBeGreaterThan(3);
    expect(start.z).toBeGreaterThan(s.buildings[0]!.y + 10);
    const ship = s.shipping!.ships[0]!;
    ship.status = "outbound";
    ship.total = 100;
    ship.ticks = 95;
    fleet.update(s, 0.12, false);
    const underway = first!.position.clone();
    expect(underway.z).toBeGreaterThan(start.z);
    fleet.update(s, 0.12, false);
    expect(first!.position).toEqual(underway);
    ship.status = "at_port";
    fleet.update(s, 0.2, false);
    expect(first!.visible).toBe(false);
    fleet.update(createInitialState(), 0, true);
    expect(fleet.group.children).toHaveLength(0);
  } finally {
    disposeObject3D(fleet.group, shared);
    disposePaintedMaterialBank(mats);
  }
});

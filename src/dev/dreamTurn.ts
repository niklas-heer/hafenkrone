import type { GameState, BuildingType } from "../engine/types.ts";
import { placeBuilding, tradeWithMerchant, extinguishFire } from "../engine/simulation.ts";
import { currentGoal } from "../ui/advice.ts";
import { surveySites } from "../engine/sites.ts";
import { fulfillHarborOrder } from "../engine/harbor.ts";
import { research, unlockedBuilding } from "../engine/discoveries.ts";
import { shippingAction, portOpen } from "../engine/shipping.ts";
import { endow } from "../engine/ambitions.ts";
import { AMBITIONS } from "../engine/story.ts";
export function dreamTurn(s: GameState) {
  const count = (type: BuildingType) => s.buildings.filter((b) => b.type === type).length;
  function build(type: BuildingType) {
    const pos = surveySites(s, type).best;
    return !!pos && placeBuilding(s, type, pos.x, pos.y).ok;
  }

  const fire = s.buildings.find((b) => b.onFire);
  if (fire && extinguishFire(s, fire.id).ok) return;
  const { code, action } = currentGoal(s).advice;
  if (code === "deliver_order") return fulfillHarborOrder(s);
  if (action?.kind === "tool" && build(action.tool)) return;
  if (!s.stats.festivals) return;
  for (const kind of AMBITIONS) {
    if (!endow(s, kind)) continue;
    return;
  }
  for (const id of [
    "tutors",
    "archives",
    "stars",
    "depots",
    "axles",
    "forestry",
    "craft",
    "markets",
  ] as const) {
    if (research(s, id)) return;
  }
  for (const type of ["school", "library", "observatory"] as const) {
    if (!count(type) && unlockedBuilding(s, type) && build(type)) return;
  }
  for (const type of ["fountain", "rose_garden", "linden"] as const) {
    if (surveySites(s, type).best?.value && build(type)) return;
  }
  if (!s.story!.honors.garden && count("house") < 12 && build("house")) return;
  // Expand the two food chains when extra neighbors are eating all the surplus.
  for (const [good, chain] of [
    ["bread", ["grain_farm", "windmill", "bakery"]],
    ["cider", ["orchard", "cider_press"]],
  ] as const) {
    if (s.goods[good] < 12 && s.tick % 240 === 0) {
      const t = [...chain].sort((a, b) => count(a) - count(b))[0]!;
      if (count(t) < 3 && build(t)) return;
    }
  }
  const ships = s.shipping?.ships ?? [];
  if (ships.length < 2 && shippingAction(s, "build:jolle")) return;
  for (const [i, ship] of ships.entries()) {
    // Set the next destination even at sea. Automatic departures can fall
    // entirely between the lab captain's turns.
    const port = i ? "birkenholm" : portOpen(s.shipping!, "sonnenkap") ? "sonnenkap" : "salzwiek";
    const good = i ? "tools" : "wood";
    if (ship.route.port !== port) return shippingAction(s, "port:" + ship.id + ":" + port);
    if (ship.route.export !== good) return shippingAction(s, "export:" + ship.id + ":" + good);
    if (ship.route.reserve !== 12) return shippingAction(s, "reserve:" + ship.id + ":12");
    if (!ship.route.auto) return shippingAction(s, "auto:" + ship.id + ":on");
  }
  if (s.goods.tools > 35 && !s.story!.honors.craft) tradeWithMerchant(s, "sell", "tools", 5);
}

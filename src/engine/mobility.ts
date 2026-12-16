import type { Day } from "../mobility/types.ts";
import { FESTIVAL_GOODS } from "./buildings.ts";
import { recordFlow } from "./flows.ts";
import { buildingById } from "./pathfinding.ts";
import type { TownServices } from "./simulation.ts";
import { clock, slots, Traffic } from "./traffic.ts";
import type { Cart, GameState, MobilityState } from "./types.ts";

export { clock };

type Purchase = { item: 0 | 1 | 2; due: number };
const foods = [null, "bread", "fish"] as const;

/**
 * A resident keeps their household slot across schedule changes. The worker's
 * row number can change whenever someone moves in or a road closes.
 */
export class Mobility implements TownServices {
  private readonly state: GameState;
  private readonly ledger: MobilityState;
  private readonly crews = new Map<number, number[]>();
  private readonly shoppers = new Set<number>();
  private readonly returns = new Map<number, number[]>();
  private day!: Day;
  traffic!: Traffic;
  readonly pantry = new Map<number, number>();
  readonly sales = new Map<number, Purchase>();
  readonly sold: [number, number, number] = [0, 0, 0];
  delivered = 0;

  constructor(state: GameState) {
    this.state = state;
    const saved = state.mobility ?? { tick: state.tick, detours: 0, pauses: [], pantry: [], sales: [] };
    this.ledger = saved;
    this.readHouseholds();
    // Older clients and a fallback simulation can advance the clock without
    // this service. Settle baskets that reached home during that interval.
    if (saved.tick < state.tick) {
      const elapsed = (state.tick - saved.tick) * 2;
      const end = clock(saved.tick) + elapsed;
      for (const due of this.returns.keys()) if (due <= end) this.arrive(due);
      if (end >= slots) this.midnight();
      saved.pauses = [];
      saved.tick = state.tick;
    }
  }

  private readHouseholds() {
    this.pantry.clear();
    this.sales.clear();
    this.returns.clear();
    this.sold.fill(0);
    this.delivered = 0;
    const now = clock(this.ledger.tick);
    for (const [house, meals] of this.ledger.pantry) this.pantry.set(house, meals);
    for (const [person, item, due] of this.ledger.sales) this.register(person, item, due, now);
  }

  get detours() {
    return this.ledger.detours;
  }

  plan(day: Day) {
    // Demolishing a house removes its saved purchases. Rebuild only when
    // entries disappeared, so ordinary replans keep their household maps.
    if (this.pantry.size !== this.ledger.pantry.length || this.sales.size !== this.ledger.sales.length) {
      this.readHouseholds();
    }
    this.day = day;
    this.traffic?.dispose();
    this.traffic = new Traffic(this.state, day, new Map(this.ledger.pauses));
    this.crews.clear();
    this.shoppers.clear();
    for (let i = 0; i < day.routines.length; i += 10) {
      const home = day.routines[i]!;
      const job = day.routines[i + 1]!;
      if (day.routines[i + 2] !== home) this.shoppers.add(home);
      if (job === home) continue; // Shopping-only routine.
      let crew = this.crews.get(job);
      if (!crew) this.crews.set(job, (crew = []));
      crew.push(i);
    }
  }

  staffing(job: number) {
    // Founders run their own workshops, including the first woodcutter.
    // Commuters add up to 10% while at work. Missing connections, night
    // shifts and unfilled jobs never halt the underlying production chain.
    const crew = this.crews.get(job);
    if (!crew) return 1;
    const now = clock(this.state.tick);
    let present = 0;
    for (const i of crew) {
      if (this.day.routines[i + 5]! <= now && now < this.day.routines[i + 6]!) present++;
    }
    return 1 + (0.1 * present) / crew.length;
  }

  shops(home: number) {
    return this.shoppers.has(home);
  }

  routeCarts(carts: Cart[], advance: (cart: Cart) => boolean, cartSpeed?: number) {
    const allowed = this.traffic.route(this.state.tick, carts, advance, cartSpeed);
    this.ledger.pauses = Array.from(this.traffic.pauses);
    return allowed;
  }

  private midnight() {
    this.sales.clear();
    this.returns.clear();
    this.sold.fill(0);
    this.delivered = 0;
    this.ledger.detours = 0;
    this.ledger.sales.length = 0;
  }

  private register(person: number, item: Purchase["item"], due: number, now: number) {
    this.sales.set(person, { item, due });
    this.sold[item]++;
    if (!item) return;
    if (due <= now) {
      this.delivered++;
      return;
    }
    let homes = this.returns.get(due);
    if (!homes) this.returns.set(due, (homes = []));
    homes.push(Math.floor(person / 32));
  }

  private arrive(slot: number) {
    const homes = this.returns.get(slot);
    if (!homes) return;
    for (const home of homes) {
      this.pantry.set(home, (this.pantry.get(home) ?? 0) + 1);
      this.delivered++;
    }
    this.returns.delete(slot);
    this.ledger.pantry = Array.from(this.pantry);
  }

  private checkout(id: number, slot: number) {
    const i = id * 10,
      row = this.day.routines;
    const home = row[i]!,
      resident = row[i + 3]!,
      person = home * 32 + resident;
    if (this.sales.has(person)) return;
    const shop = buildingById(this.state, row[i + 2]!);
    if (
      !shop ||
      (shop.type !== "market" && shop.type !== "kontor") ||
      shop.paused ||
      shop.onFire ||
      shop.buildProgress < 100
    )
      return;
    const house = buildingById(this.state, home);
    if (!house || house.onFire || resident >= house.residents) return;
    const { goods } = this.state;
    // Leave the festival's bread on the shelf while the fishmongers can feed us.
    const item =
      resident % 2 === 0 && goods.bread > FESTIVAL_GOODS ? 1 : goods.fish >= 1 ? 2 : goods.bread >= 1 ? 1 : 0;
    const good = foods[item];
    if (good) {
      goods[good]--;
      recordFlow(this.state, good, "used", 1);
    }
    // A closure between checkout and arrival cannot charge the buyer twice.
    const due = row[i + 9]!;
    this.ledger.sales.push([person, item, due]);
    this.register(person, item, due, slot - 1);
  }

  shop(state: GameState) {
    const now = clock(state.tick);
    this.ledger.tick = state.tick;
    state.mobility = this.ledger;
    for (const slot of [(now + slots - 1) % slots, now]) {
      if (slot === 0) this.midnight();
      for (const id of this.day.arrivals[slot]!) this.checkout(id, slot);
      this.arrive(slot);
    }
    this.ledger.detours += this.traffic.detours;
  }

  // Deduct delivered groceries from the regular island-wide meal bill.
  // Take one per household per pass before drawing from warehouse stock.
  useMeals(needed: number) {
    let used = 0;
    while (this.pantry.size && used < needed) {
      for (const [home, count] of this.pantry) {
        if (count === 1) this.pantry.delete(home);
        else this.pantry.set(home, count - 1);
        if (++used === needed) break;
      }
    }
    if (used) this.ledger.pantry = Array.from(this.pantry);
    return used;
  }

  supplied(home: number) {
    return this.pantry.has(home);
  }
}

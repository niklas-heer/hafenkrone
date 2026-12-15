import { recordFlow } from "../../../src/engine/flows.ts";
import { buildingById } from "../../../src/engine/pathfinding.ts";
import { clock, inspect, rate, slots, totals } from "./day.mjs";
import { FreightNetwork } from "./freight.mjs";
import { Traffic } from "./traffic.mjs";

const key = (home,resident) => home*32+resident;
const foods = ["soldOut","bread","fish"];

export class DistrictEconomy {
  constructor(state, saved) {
    this.state = state;
    this.pantry = new Map();
    this.pauses = new Map();
    this.resetDay();
    if (saved?.tick !== state.tick) return;
    if (Number.isSafeInteger(saved.detours) && saved.detours>=0) this.detours=saved.detours;
    if (Array.isArray(saved.pauses)) for (const row of saved.pauses) {
      if (!Array.isArray(row)) continue;
      const [id,waits] = row;
      if (Number.isSafeInteger(id) && Array.isArray(waits) && waits.length<=6 &&
          waits.every(t => Number.isSafeInteger(t) && t>state.tick)) this.pauses.set(id,waits);
    }
    if (Array.isArray(saved.pantry)) for (const row of saved.pantry) {
      if (!Array.isArray(row)) continue;
      const [home,n] = row;
      if (Number.isSafeInteger(home) && Number.isSafeInteger(n) && n>0 && n<=65535 &&
          buildingById(state,home)?.type==="house") this.pantry.set(home,n);
    }
    if (Array.isArray(saved.sales)) for (const row of saved.sales) {
      if (!Array.isArray(row)) continue;
      const [person,item,due] = row;
      if (!Number.isSafeInteger(person) || person<32 || ![0,1,2].includes(item) ||
          !Number.isInteger(due) || due<0 || due>=slots || this.sales.has(person)) continue;
      this.receipt(person,item,due,clock(state.tick));
    }
  }

  save() {
    return {tick:this.state.tick, detours:this.detours, pauses:[...(this.traffic?.pauses ?? this.pauses)], pantry:[...this.pantry],
      sales:Array.from(this.sales, ([person,{item,due}]) => [person,item,due])};
  }

  resetDay() {
    this.sales = new Map();
    this.returns = new Map();
    this.sold = [0,0,0];
    this.delivered = 0;
    this.detours = 0;
  }

  plan(day) {
    this.day = day;
    this.traffic = new Traffic(day,this.traffic?.pauses ?? this.pauses,new FreightNetwork(this.state));
    this.crews = new Map();
    for (let i=0; i<day.routines.length; i+=10) {
      const job = day.routines[i+1];
      if (!this.crews.has(job)) this.crews.set(job,[]);
      this.crews.get(job).push(i);
    }
  }

  staffing(job) {
    const crew = this.crews.get(job);
    if (!crew) return 0;
    const slot = clock(this.state.tick);
    let present = 0;
    for (const i of crew) {
      if (this.day.routines[i+5]<=slot && slot<this.day.routines[i+6]) present++;
    }
    return present/crew.length;
  }

  routeCarts(carts,advance) {
    return this.traffic.route(this.state.tick,carts,advance);
  }

  receipt(person,item,due,now) {
    this.sales.set(person,{item,due});
    this.sold[item]++;
    if (!item) return;
    if (due<=now) {
      this.delivered++;
      return;
    }
    if (!this.returns.has(due)) this.returns.set(due,[]);
    this.returns.get(due).push(Math.floor(person/32));
  }

  shop(state) {
    const now = clock(state.tick);
    if (!now) this.resetDay();
    this.detours+=this.traffic.detours;
    // Process both half-minutes in order. The planner leaves midnight clear.
    for (let slot=now-rate+1; slot<=now; slot++) {
      if (slot<0) continue;
      for (const id of this.day.arrivals[slot]) {
        const i = id*10, row = this.day.routines;
        const home = row[i], resident = row[i+3], person = key(home,resident);
        if (this.sales.has(person)) continue;
        const market = buildingById(state,row[i+2]);
        if (!market || market.paused || market.onFire || market.buildProgress<100) continue;
        const prefer = resident%2+1;
        const item = state.goods[foods[prefer]]>=1 ? prefer : state.goods[foods[3-prefer]]>=1 ? 3-prefer : 0;
        if (item) {
          const good = foods[item];
          state.goods[good]--;
          recordFlow(state,good,"used",1);
        }
        // A later street edit must neither resell this basket nor erase it.
        this.receipt(person,item,row[i+9],slot);
      }
      for (const home of this.returns.get(slot) ?? []) {
        this.pantry.set(home,(this.pantry.get(home) ?? 0)+1);
        this.delivered++;
      }
      this.returns.delete(slot);
    }
  }

  // Redeem delivered baskets against normal household demand before the
  // warehouse supplies the remainder. Spread each round across households.
  useMeals(needed) {
    let used = 0;
    while (this.pantry.size && used<needed) {
      for (const [home,count] of this.pantry) {
        if (count===1) this.pantry.delete(home);
        else this.pantry.set(home,count-1);
        if (++used===needed) break;
      }
    }
    return used;
  }

  supplied(home) {
    return this.pantry.has(home);
  }

  inspect(id,slot) {
    const p = inspect(this.day,id,slot);
    if (!p) return null;
    const sale = this.sales.get(key(p.home,p.resident));
    return {...p, token:p.phase>=3 && !sale?.item, bought:sale ? foods[sale.item] : null,
      delivered:!!sale?.item && sale.due<=clock(this.state.tick)};
  }

  totals(slot) {
    const [soldOut,breadBought,fishBought] = this.sold;
    const {bread,fish} = this.state.goods;
    const {moving,waiting} = this.traffic;
    return {...totals(this.day,slot), purchases:breadBought+fishBought, breadBought, fishBought,
      soldOut, delivered:this.delivered, bread, fish, pantry:[...this.pantry.values()].reduce((a,b)=>a+b,0),
      carts:moving.filter(c=>!c.stationary).length, waiting, detours:this.detours};
  }
}

import { buildingById, buildingCenter, getTile } from "../engine/pathfinding.ts";
import type { GameState } from "../engine/types.ts";
import { DE } from "../i18n/de.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { STREETS as S } from "../i18n/streets.ts";
import type { Camera3D } from "../render/threeRenderer.ts";
import { isWoman, walkerSeed } from "../render/residentAppearance.ts";
import type { VisitView } from "../ui/islandView.ts";
import type { StreetRuntime } from "./runtime.ts";
import type { Day, StreetFrame } from "./types.ts";

type Stop = { id: number; place: string; caption: string; sprite: string; current: boolean };
export interface StreetView {
  mode: "person" | "cart";
  time: string;
  subtitle: string;
  stops: Stop[];
  selected?: number;
  walkers: number;
  moving: number;
  waiting: number;
  detours: number;
  unserved: number;
}

const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
const hhmm = (slot: number) => two(slot/120) + ":" + two(slot/2%60);
const mix = (a: number, b: number, f: number) => a + (b-a)*f;

function stop(s: GameState, id: number, caption: string, current: boolean): Stop {
  const b = buildingById(s,id);
  const sprite = b?.type === "road" ? "cart" : b?.type === "house" ? "house_"+b.tier : b?.type ?? "kontor";
  return {id, caption, current, sprite, place:b ? DE.buildings[b.type].short : S.target};
}

// Score intersections only when choosing a new subject. A three-tile
// neighborhood is enough to find a lively scene even on the busiest island.
function surroundings(frame: StreetFrame) {
  const count = new Map<number, number>();
  const record = (x:number,z:number,n:number) => {
    const id = Math.round(x)+Math.round(z)*512;
    count.set(id,(count.get(id) ?? 0)+n);
  };
  const w = frame.walkers;
  for (let i=0; i<w.length; i+=5) record(w[i+1]!,w[i+2]!,1);
  for (const c of frame.carts ?? []) record(c.x,c.z,3);
  return (x:number,z:number) => {
    const id = Math.round(x)+Math.round(z)*512;
    let score = 0;
    for (let a=-1; a<=1; a++) for (let b=-1; b<=1; b++) score += count.get(id+a+b*512) ?? 0;
    return score;
  };
}

// Look along an open street. Keep the chosen direction while walking, so
// crossing a tile boundary cannot cause the camera to spin around a person.
function entryAngle(s:GameState, x:number, z:number, origin:number, heading?:number) {
  let best = -Infinity, angle = origin;
  for (let i=0; i<24; i++) {
    const yaw = i*Math.PI/12 + .12;
    const turn = Math.atan2(Math.sin(yaw-origin),Math.cos(yaw-origin));
    // With two clear sightlines, favour seeing the walker's face on entry.
    let score = -Math.abs(turn)*.23;
    if (heading !== undefined) score += Math.cos(yaw-heading)*1.5;
    for (let d=.15; d<=3.6; d+=.15) {
      const tile = getTile(s,Math.round(x+Math.sin(yaw)*d), Math.round(z+Math.cos(yaw)*d));
      const b = tile?.buildingId != null ? buildingById(s,tile.buildingId) : undefined;
      if (b && b.type!=="road" || tile?.terrain==="forest") break;
      score += b ? 1 : .65;
    }
    if (score>best) { best=score; angle=origin+turn; }
  }
  return angle;
}

// Stable identity follows a household member when another house upgrades.
// The dense index in the worker's frame can change after any street edit.
export class StreetVisit {
  readonly origin: Camera3D;
  readonly subject = undefined;
  private mode: StreetView["mode"] = "person";
  private member?: number;
  private index = -1;
  private cart?: number;
  private previous?: Day;
  private finished = false;
  private pick = true;
  private selected?: number;
  private title = S.title;
  private view?: StreetView;
  private lastSlot = -1;

  private readonly runtime: StreetRuntime;
  private readonly home?: number;
  constructor(origin: Camera3D, runtime: StreetRuntime, home?: number) {
    this.home = home;
    this.runtime = runtime;
    this.origin = {...origin};
  }

  getView(paused: boolean): VisitView {
    return {mode:"routes", title:this.title, paused, streets:this.view};
  }

  next() {
    this.finished = false;
    this.pick = true;
    this.selected = undefined;
  }

  command(action: string) {
    if (action === "person" || action === "cart") {
      this.mode = action;
      this.next();
    } else if (action.startsWith("place-")) {
      const id = Number(action.slice(6));
      this.selected = this.selected === id ? undefined : id;
    } else return false;
    this.lastSlot = -1;
    return true;
  }

  update(s: GameState, cam: Camera3D, frame: StreetFrame | null) {
    const day = this.runtime.day, economy = this.runtime.economy;
    if (!day || !frame || !economy) {
      this.title = this.runtime.planning ? S.planning : S.noPlan;
      return;
    }
    const { walkers, fraction, carts = [], slot = 0 } = frame;
    const r = day.routines;
    const key = (i: number) => r[i*10]! * 32 + r[i*10+3]!;
    if (this.previous !== day) {
      if (!this.home && !this.previous && !walkers.length && carts.length) this.mode = "cart";
      this.previous = day;
      this.lastSlot = -1;
      this.index = -1;
      for (let i=0; i<day.size; i++) if (key(i) === this.member) { this.index = i; break; }
      if (this.index < 0 && this.mode === "person") this.next();
    }

    const refresh = this.pick || this.lastSlot !== slot;
    const enter = this.pick || (this.mode==="cart" && !this.cart);
    this.lastSlot = slot;
    const v: StreetView = refresh ? {
      mode:this.mode, time:hhmm(slot), subtitle:"", stops:[], selected:this.selected,
      walkers:walkers.length/5, moving:carts.filter(c=>!c.stationary).length,
      waiting:economy.traffic.waiting, detours:economy.detours, unserved:day.unserved,
    } : this.view!;
    let building: number | undefined;
    let point: StreetFrame["focus"];
    let heading: number | undefined;
    if (this.mode === "person") {
      if (this.pick || (refresh && !this.view?.walkers && walkers.length && this.index<0)) {
        // Prefer a busy crossing on the first cut. Further cuts cycle through
        // people outside right now, or through occupied homes at night.
        const near = surroundings(frame);
        let best = -1, score = -Infinity;
        for (let i=0; i<walkers.length; i+=5) {
          const id = walkers[i]!;
          const offset = id*10;
          if (this.home && r[offset]!==this.home) continue;
          const until = [r[offset+5]!, r[offset+7]!, r[offset+9]!].find(t=>t>slot) ?? slot;
          const rank = this.index<0 ? near(walkers[i+1]!,walkers[i+2]!)*4+Math.min(28,until-slot) : -((id-this.index-1+day.size)%day.size);
          if (rank>score) { best = id; score = rank; }
        }
        if (best<0) {
          for (let offset=1; offset<=day.size; offset++) {
            const id = (this.index+offset)%day.size;
            if (!this.home || r[id*10]===this.home) { best = id; break; }
          }
        }
        this.index = best;
        this.member = this.index>=0 ? key(this.index) : undefined;
      }
      if (this.index>=0) {
        const j = this.index*10, home = r[j]!, work = r[j+1]!, shop = r[j+2]!;
        let phase = 0;
        while (phase < 6 && slot >= r[j+4+phase]!) phase++;
        building = phase<=2 && phase>0 ? work : phase===3 || phase===4 ? shop : home;
        if (phase%2) {
          for (let i=0; i<walkers.length; i+=5) {
            if (walkers[i]!==this.index) continue;
            const x = walkers[i+1]!, z = walkers[i+2]!, nx = walkers[i+3]!, nz = walkers[i+4]!;
            if (enter && (nx !== x || nz !== z)) heading = Math.atan2(nx-x, nz-z);
            point = {x:mix(x,nx,fraction), z:mix(z,nz,fraction), walkerId:this.index};
            break;
          }
        }
        if (refresh) {
          const member = r[j+3]!, kin = isWoman(walkerSeed(s.seed, home, member)) ? PEOPLE.kin.women : PEOPLE.kin.men;
          const first = kin[((s.seed + home*7 + member*13)>>>0)%kin.length]!;
          this.title = S.member(first,home);
          const sale = economy.sales.get(this.member!);
          const food = sale?.item===1 ? DE.goods.bread : DE.goods.fish;
          v.subtitle = phase>=5 && sale ? !sale.item ? S.empty : phase===5 ? S.carry(food) : S.delivered(food) : S.day[phase]!;
          v.stops.push(stop(s, home,hhmm(r[j+4]!),phase===0));
          if (work!==home) v.stops.push(stop(s, work,hhmm(r[j+5]!),phase===1 || phase===2));
          if (shop!==home) v.stops.push(stop(s,shop,hhmm(r[j+7]!),phase===3 || phase===4));
          v.stops.push(stop(s,home,hhmm(r[j+9]!),phase>=5));
        }
      }
    } else {
      if (this.pick || this.cart===undefined) {
        const active = carts.filter(c=>!c.arrived && !c.stationary);
        const pool = active.length ? active : carts;
        const near = pool.length ? surroundings(frame) : undefined;
        const rank = (c: typeof pool[number]) => near!(c.x,c.z) + (c.cargo ? 20 : 0);
        const next = this.cart===undefined
          ? [...pool].sort((a,b)=>rank(b)-rank(a))[0]
          : pool.find(c=>c.id>this.cart!) ?? pool[0];
        this.cart = next?.id;
      }
      const c = this.finished ? undefined : carts.find(c=>c.id===this.cart);
      const load = !this.finished && s.carts.find(item=>item.id===this.cart);
      if (c) point = {x:mix(c.x,c.nx,frame.cartFraction), z:mix(c.z,c.nz,frame.cartFraction)};
      if (load) {
        const out = load.state==="to_target";
        building = out ? load.targetBuildingId : load.homeBuildingId;
        if (refresh) {
          const origin = out ? load.homeBuildingId : load.targetBuildingId;
          this.title = load.amount ? load.amount+" × "+DE.goods[load.good] : out ? S.collection : S.returning;
          v.stops = [stop(s,origin,S.source,false),stop(s,building,S.target,true)];
          v.subtitle = c?.stationary || !c ? S.pause : v.stops.map(b=>b.place).join(" → ");
        }
      } else if (this.cart!==undefined && this.view?.mode==="cart") {
        this.finished = true;
        v.stops = this.view.stops;
        v.subtitle = S.arrived;
        building = v.stops.at(-1)?.id;
      }
    }
    if (!building && !point) {
      this.title = this.home && this.mode==="person" ? S.house(this.home) : S.quiet;
      v.subtitle = this.mode==="cart" ? S.quietCart : S.quietWalk;
      building = (this.mode==="person" && this.home) || s.buildings.find(b=>b.type==="kontor")?.id;
    }
    if (this.selected && !v.stops.some(b=>b.id===this.selected)) this.selected = v.selected = undefined;
    const target = this.selected ?? (!point && building);
    if (target) {
      const b = buildingById(s,target);
      if (b) {
        const center = buildingCenter(b);
        cam.targetX = center.x; cam.targetZ = center.y;
      }
    } else if (point) {
      if (enter) cam.yaw = entryAngle(s,point.x,point.z,cam.yaw,heading);
      frame.focus = point;
      cam.targetX = point.x; cam.targetZ = point.z;
    }
    cam.distance = target ? 8.6 : this.mode === "person" ? 5.1 : 6.4;
    cam.pitchOffset = target ? 0.36 : 0.21;
    this.pick = false;
    this.view = v;
  }
}

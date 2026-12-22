import * as THREE from "#island-scene";
import { WORKS } from "../engine/story.ts";
import { workSite } from "../engine/works.ts";
import { buildingCenter } from "../engine/pathfinding.ts";
import { islandTime } from "../engine/calendar.ts";
import {
  familyChapter,
  gathering,
  islandDay,
  square,
  weather,
  type Gathering,
} from "../engine/islandLife.ts";
import { TICK_MS } from "../engine/buildings.ts";
import type { Building, GameState } from "../engine/types.ts";
import type { Camera3D } from "./threeRenderer.ts";
import { FestivalFolk, POLE_HAND } from "./threeFestivalFolk.ts";
import { LifeArt } from "./threeLifeArt.ts";
import { places, stroll, swing, type Places } from "./lifePlaces.ts";
import type { LanternPools } from "./threeLanterns.ts";
import { Shower } from "./threeShower.ts";

type Height = (x: number, z: number) => number;

export class IslandLife extends THREE.Group {
  private art = new LifeArt();
  private folk = new FestivalFolk();
  private sky = new Shower();
  private reduced =
    typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  private plaza?: Places;
  private quay?: Places;
  private event?: Gathering;
  private tick = -1;
  private day = -1;
  private site?: Building;
  private now = 0;
  private hour = 0;
  private season = 0;
  private homes = 0;
  private specialty?: string;
  private wet = 0;
  private active = false;
  private hasHomes = false;
  private childrenAtHome = new Map<number, { age: number; index: number }>();

  constructor() {
    super();
    this.name = "life-on-the-island";
    this.add(this.art, this.folk, this.sky);
  }

  begin(
    s: GameState,
    time: number,
    cam: Camera3D,
    camera: THREE.PerspectiveCamera,
    sample: Height,
    layoutChanged: boolean,
    lamps?: LanternPools,
  ) {
    this.art.begin();
    this.folk.begin();
    this.homes = 0;
    this.now = this.reduced ? 0 : time;
    const clock = (time * 1000) / TICK_MS;
    const date = islandTime(clock);
    this.hour = date.hour;
    this.season = date.season;
    this.specialty = s.story?.stall;
    const day = islandDay(clock);
    const sky = weather(s.seed, day, this.hour);
    this.sky.update(s, this.now, cam, camera, sample, sky, this.reduced);
    this.wet = sky.wet;
    this.active = cam.distance < 38;
    const event = gathering(day, this.hour);
    if (layoutChanged || this.tick !== s.tick || day !== this.day || event !== this.event) {
      const site = square(s, event);
      if (layoutChanged || this.site !== site) this.plaza = site && places(s, site);
      if (layoutChanged || !this.quay) {
        const k = s.buildings.find((b) => b.type === "kontor");
        this.quay = k && places(s, k);
        // Keep the children out of the musicians' spot on the quay.
        if (this.quay && this.quay.lane.length > 3) this.quay.lane.shift();
      }
      this.event = event;
      this.site = site;
      this.day = day;
      this.tick = s.tick;
      this.hasHomes = s.buildings.some((b) => b.type === "house" && b.residents > 0);
      this.childrenAtHome.clear();
      for (const [index, n] of (s.story?.neighbors ?? []).entries()) {
        const chapter = familyChapter(n, s.tick);
        if (n.home !== null && chapter) this.childrenAtHome.set(n.home, { age: chapter, index });
      }
    }

    if(s.story?.works) for(const key of WORKS){
      const level=s.story.works[key];
      if(!level) continue;
      const venue=workSite(s,key);
      if(!venue)continue;
      const {x,y}=buildingCenter(venue);
      this.art.at(x,sample(x,y),y,(venue.facing??0)*Math.PI/2);
      this.art.district(key,level,this.now,this.season);
    }
    if (event && this.plaza?.lane.length) this.gather(this.plaza, event, sample, lamps);
    if (
      this.quay &&
      this.hour >= 8 &&
      this.hour < 18 &&
      sky.rain < 0.2 &&
      event !== "lanterns" &&
      this.hasHomes &&
      this.active
    )
      this.play(this.quay, sample);
    return sky.rain;
  }

  yard(b: Building, y: number, yaw: number, cam: Camera3D) {
    if (!this.active || b.residents <= 0 || b.onFire || b.buildProgress < 100) return;
    const dx = b.x + 0.5 - cam.targetX,
      dz = b.y + 0.5 - cam.targetZ;
    if (dx * dx + dz * dz > 144 || (this.homes >= 24 && dx * dx + dz * dz > 9)) return;
    this.homes++;
    this.art.at(b.x + 0.5, y, b.y + 0.5, yaw);
    this.art.yard(
      this.now,
      b.id,
      this.wet,
      this.hour < 6 || this.hour >= 20,
      this.childrenAtHome.get(b.id)?.index,
      this.season,
    );
  }

  private gather(p: Places, kind: Gathering, sample: Height, lamps?: LanternPools) {
    const t = this.now,
      folk = this.folk,
      art = this.art,
      { x, y: z } = p.stage,
      h = sample(x, z);
    const yaw = p.yaw;
    art.at(x - 0.28 * Math.sin(yaw), h, z - 0.28 * Math.cos(yaw), yaw, 0.63);
    art.garland(t, kind);
    lamps?.at(x, h, z);
    if (kind === "market" || kind === "harvest") {
      if (p.stall) {
        const { x: sx, y: sz } = p.stall;
        const f = kind === "market" ? Math.min(1, (this.hour - 9) * 4, (14 - this.hour) * 4) : 1;
        art.at(sx, sample(sx, sz), sz, yaw);
        lamps?.at(sx, sample(sx, sz), sz);
        art.stall(t, Math.max(0.06, f), kind === "harvest" || this.season === 2, this.season,
          !p.second && kind==="market" ? this.specialty : undefined);
        const seller = [sx - 0.115 * Math.sin(yaw), sample(sx, sz) + 0.04, sz - 0.115 * Math.cos(yaw), yaw, 0.95] as const;
        art.at(...seller);
        art.footing();
        folk.sell("greengrocer", t, ...seller);
        if (kind==="market" && p.second && this.hasHomes){
          const {x:bx,y:bz}=p.second, ground=sample(bx,bz);
          const wares = this.specialty==="cloth" || this.specialty==="bread" ? this.specialty : this.season%2 ? "cloth":"bread";
          art.at(bx,ground,bz,yaw);
          art.stall(t, Math.max(.06,Math.min(1,f*1.35)),false,this.season,wares);
          const baker = [bx-.115*Math.sin(yaw),ground+.04,bz-.115*Math.cos(yaw),yaw,.95] as const;
          art.at(...baker);
          art.footing();
          folk.sell("baker",t+4,...baker);
        }
      }
    }
    if (kind === "lanterns") {
      // Keep neighbors separated along the path, including the return trip.
      const count = Math.min(8, p.lane.length - 1);
      const run = Math.max(0, p.lane.length - 1 - Math.max(0, count - 1) * 0.7);
      const phase = (t * 0.68) % (2 * run || 1);
      // They turn back together at either end of the lane.
      const back = Math.PI * (swing(phase - run) + swing(phase - 2 * run) - swing(-phase));
      for (let i = 0; i < count; i++) {
        const pos = stroll(p.lane, Math.min(phase, 2 * run - phase) + i * 0.7)!;
        lamps?.at(pos.x, sample(pos.x, pos.y), pos.y);
        const walker = [pos.x, sample(pos.x, pos.y), pos.y, pos.yaw + back, i % 2 ? 0.68 : 1] as const;
        const step = t * (i % 2 ? 11 : 8) + i;
        if (!folk.carry(i, step, ...walker)) continue;
        art.at(...walker);
        art.footing();
        art.paperLantern(i, POLE_HAND, Math.sin(t * 2.6 + i));
      }
    } else {
      for (let i = 0; i < 2; i++) {
        const side = i ? 0.235 : -0.235;
        const player = [
          x + side * Math.cos(yaw),
          h,
          z - side * Math.sin(yaw),
          yaw + (i ? -0.38 : 0.38) + Math.sin(t * 2 + i) * 0.09,
          0.94,
        ] as const;
        art.at(...player);
        art.footing();
        folk.play(i ? "piper" : "lutenist", t + i, ...player);
      }
    }
  }

  private play(p: Places, sample: Height) {
    if (p.lane.length < 3) return;
    const t = this.now;
    let i = 0;
    for (const { age } of this.childrenAtHome.values()) {
      if (i === 2) break;
      this.runner(p, t, i++, age, sample);
    }
    if (!i) this.runner(p, t, 0, 1, sample);
    for (let n = 0; n < 3; n++) {
      const pos = stroll(p.lane, t * 1.03 + 0.82 + n * 0.45)!;
      this.art.at(
        pos.x + Math.cos(pos.yaw) * 0.19 * n,
        sample(pos.x, pos.y) + 0.43 + n * 0.16 + 0.21 * Math.sin(t * 3 + n),
        pos.y - Math.sin(pos.yaw) * 0.19 * n,
        pos.yaw,
      );
      this.art.gull(t + n);
    }
  }

  private runner(p: Places, t: number, i: number, age: number, sample: Height) {
    const pos = stroll(p.lane, t * 1.03 + i * 0.7)!;
    const child = [pos.x + (i ? 0.13 : -0.13), sample(pos.x, pos.y), pos.y, pos.yaw, 0.5 + 0.06 * age] as const;
    this.art.at(...child);
    this.art.footing();
    this.folk.run(i ? "girl" : "boy", t, t * 13 + i, ...child);
  }

  finish() {
    this.art.finish();
    this.folk.finish();
  }
  dispose() {
    this.art.dispose();
    this.folk.dispose();
    this.sky.dispose();
  }
}

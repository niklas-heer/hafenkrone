import type { GameState } from "../engine/types.ts";
import { buildingCenter, buildingById, getTile } from "../engine/pathfinding.ts";
import { buildingFacing } from "../engine/housing.ts";
import { gathering, firstHome, islandDay, square, weather } from "../engine/islandLife.ts";
import { islandTime } from "../engine/calendar.ts";
import { LIFE } from "../i18n/islandLife.ts";
import { places } from "./lifePlaces.ts";
import { PROJECTS } from "../engine/neighbors.ts";
import { SPEAK_SECONDS, type ResidentAgent } from "./threeResidentsSim.ts";
import { streetTalk } from "../i18n/streetTalk.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { VIEW } from "../i18n/islandView.ts";
import { DE } from "../i18n/de.ts";
import type { Visit, VisitView } from "../ui/islandView.ts";
import type { Camera3D, ThreeIslandRenderer } from "./threeRenderer.ts";
import { THREADS, chapter } from "../engine/neighborhood.ts";
import { councilQuay } from "./councilQuay.ts";

type Scene = { x: number; y: number; name: string; distance: number };
type Guide = Pick<ThreeIslandRenderer, "pedestrians" | "carrierPosition" | "podPosition">;

function firstName(seed: number, person: ResidentAgent) {
  const name = person.neighbor === undefined ? undefined : PEOPLE.people[person.neighbor]?.name;
  const word = (seed + person.homeHouseId * 7 + person.slot * 13) >>> 0;
  const kin = person.appearance.headStyle === 2 ? PEOPLE.kin.women : PEOPLE.kin.men;
  return name?.split(" ")[0] ?? kin[word % kin.length]!;
}

function conversation(s: GameState, people: Guide["pedestrians"], walker: ResidentAgent) {
  const pair = walker.encounter;
  if (!pair) return;
  const a = people[pair.first],
    b = people[pair.second];
  if (!a || !b || a.encounter !== pair || b.encounter !== pair) return;
  const i = a.neighbor,
    j = b.neighbor;
  const letters = s.story?.neighbors;
  const reunited =
    i !== undefined && j === (i ^ 1) && letters?.[i]?.opened !== undefined && letters[j]?.opened !== undefined;
  const lines = streetTalk(pair.place, pair.variant, pair.lantern, i, reunited, pair.season, pair.news, pair.occasion);
  const first = firstName(s.seed, a);
  const second = firstName(s.seed, b);
  const partner = walker.slot === pair.first ? b : a;
  return {
    first,
    second,
    lines,
    replying: pair.elapsed >= SPEAK_SECONDS,
    partner: partner.slot,
    name: firstName(s.seed, partner),
  };
}

/** Freeze the map hint and the selected walk on the same pair. */
export function streetMeeting(people: Guide["pedestrians"]) {
  return people.find((p) => p.encounter && p.encounter.elapsed < SPEAK_SECONDS && p.active && p.activity !== "indoors");
}

function neighborhoodStops(s: GameState, homeId?: number) {
  const hour = islandTime(s.tick).hour;
  const day = islandDay(s.tick);
  const event = gathering(day, hour);
  const stops: (Scene & {yaw:number; pitch:number; key:string})[] = [];
  const port = s.buildings.find(b => b.type === "kontor");
  const sky=weather(s.seed,day,hour);
  if(sky.rain && port) stops.push({...buildingCenter(port),key:"rain",name:LIFE.rain,yaw:0.55,distance:11,pitch:0.18});
  if (sky.rainbow && port)
    stops.push({...buildingCenter(port), key:"bow",name:LIFE.bow, yaw: Math.PI, distance:11, pitch:-0.23});
  const venue = event && square(s,event);
  if (venue && event) {
    const {stage, stall, lane, yaw} = places(s,venue);
    const focus = event === "lanterns" ? lane[Math.floor(lane.length/2)] : event === "market" || event === "harvest" ? stall : undefined;
    if(lane.length) stops.push({
      x:focus ? event==="lanterns" ? focus.x : (focus.x+stage.x)/2 : stage.x, y:focus ? event==="lanterns" ? focus.y : (focus.y+stage.y)/2 : stage.y,
      key:event,name:LIFE.events[event], distance: event === "lanterns" ? 11 : 5,
      yaw:yaw + 0.1, pitch:event === "lanterns" ? 0.56 : 0.15
    });
  }
  const specific=homeId && buildingById(s,homeId);
  const house=specific && !specific.onFire ? specific : firstHome(s);
  if (house) {
    const yaw=buildingFacing(s,house.type,house,house.facing)*Math.PI/2;
    const c=buildingCenter(house);
    const index=s.story?.neighbors?.findIndex(n=>n.home===homeId)??-1;
    const label=LIFE.keepsakes[index];
    stops.push({x:c.x+0.78*Math.sin(yaw),y:c.y+0.78*Math.cos(yaw),
      key:"home",name:label??LIFE.home, distance:label ? 3.3:4.4,yaw:yaw-0.15,pitch:streetPitch(s, {targetX:c.x+0.97*Math.sin(yaw),targetZ:c.y+0.97*Math.cos(yaw)},yaw)});
  }
  if(port){
    const {lane}=places(s,port);
    const children=house && hour>=8 && hour<18 && sky.rain<0.2 && lane.length>=3 && event!=="lanterns";
    stops.push({...(children ? lane[Math.floor(lane.length/2)]! : buildingCenter(port)),
      key:children?"quay":"port",name:children ? LIFE.quay : DE.buildings.kontor.name,distance:children ? 9:8, yaw:children ? Math.PI : 0.2,pitch:0.28});
  }
  return stops;
}

function viewpoints(state: GameState) {
  const stops: Scene[] = [];
  const seen = new Set<string>();
  for (const b of state.buildings) {
    if (b.type === "road" || seen.has(b.type) || b.buildProgress < 100) continue;
    seen.add(b.type);
    const p = buildingCenter(b);
    stops.push({ ...p, name: DE.buildings[b.type].name, distance: b.type === "kontor" ? 9 : 7 });
    if (b.type === "kontor" && state.expedition?.stage)
      stops.push({ x: b.x + 10, y: b.y + 16, name: VIEW.exhibition, distance: 11 });
  }
  for (const thread of THREADS)
    if (chapter(state, thread))
      stops.push({ ...councilQuay(state, thread), name: VIEW.landmarks[thread], distance: 8 });
  const k = stops[0]!;
  stops.push({ x: k.x, y: k.y - 3, name: VIEW.island, distance: 30 });
  return stops;
}

// Look down the street on entry. If a roof then passes between the camera
// and the traveller, rise above it instead of spinning around the traveller.
function streetPitch(s: GameState, cam: Pick<Camera3D,"targetX"|"targetZ">, yaw: number) {
  const dx = Math.sin(yaw),
    dz = Math.cos(yaw);
  for (let d = 0.28; d < 2.45; d += 0.22) {
    const tile = getTile(s, Math.round(cam.targetX + dx * d), Math.round(cam.targetZ + dz * d));
    if (!tile) break;
    const b = tile.buildingId === null ? null : buildingById(s, tile.buildingId);
    if (b ? b.type !== "road" : tile.terrain === "forest")
      return Math.min(0.88, Math.max(0.39, Math.atan2(2.4, d) - 0.27));
  }
  return 0.39;
}

export class TownVisit {
  readonly origin: Camera3D;
  private stops: Scene[];
  private id = -1;
  private lifeStop?:string;
  private lifeStamp = "";
  private title = "";
  private person?: number;
  private aside?: string;
  private chat?: VisitView["chat"];
  private start = -1;
  private selected = false;
  private yaw = 0;
  private lastStep = -1;
  private reduced: boolean;
  get subject() {
    return this.selected && (this.mode === "cart" || this.mode === "walk")
      ? { mode: this.mode, id: this.id }
      : undefined;
  }
  constructor(
    public mode: Visit,
    s: GameState,
    origin: Camera3D,
    reduced = false,
    preferredSlot?: number,
    private homeId?: number,
  ) {
    if (preferredSlot !== undefined && mode === "walk") this.id = preferredSlot - 1;
    this.origin = { ...origin };
    this.stops = viewpoints(s);
    this.reduced = reduced;
  }
  getView(paused: boolean): VisitView {
    return { mode: this.mode, title: this.title, paused, person: this.person, aside: this.aside, chat: this.chat };
  }
  followPartner(guide: Guide, slot: number) {
    if (!this.selected || this.mode !== "walk" || this.chat?.partner !== slot) return false;
    const pair = guide.pedestrians[this.id]?.encounter;
    if (!pair || guide.pedestrians[slot]?.encounter !== pair) return false;
    this.id = slot;
    return true;
  }
  next() {
    this.selected = false;
  }
  // Explicit changes move the camera even on pause. Automatic cuts and orbit
  // only advance with island time and can be disabled by reduced motion.
  update(s: GameState, guide: Guide, cam: Camera3D, time: number) {
    const wasTalking = this.chat !== undefined;
    this.chat = undefined;
    if (this.mode === "life") {
      // Only find paths on entry, a manual cut or a change of scene.
      if (this.selected && this.lastStep === s.tick) return;
      this.lastStep = s.tick;
      const day = islandDay(s.tick), hour = islandTime(s.tick).hour;
      const sky=weather(s.seed,day,hour);
      const stamp=[gathering(day,hour),sky.rain>0,sky.rain>=0.2,sky.rainbow>0,hour>=8 && hour<18].join("/");
      if(this.selected && stamp===this.lifeStamp)return;
      this.lifeStamp=stamp;
      const stops = neighborhoodStops(s,this.homeId);
      if (!stops.length) return;
      const prev = stops.findIndex(v => v.key === this.lifeStop);
      // Let the shower lead into the rainbow. Keep manual visits at their
      // chosen stop until the subject is gone or the player taps Weiter.
      if (this.selected && prev>=0 && !(this.lifeStop==="rain" && sky.rainbow>0))return;
      const initial=this.homeId && !this.lifeStop ? stops.find(v=>v.key==="home"):undefined;
      const stop=initial ?? stops[(prev+1) % stops.length]!;
      this.lifeStop=stop.key;
      this.selected = true;
      this.title = stop.name;
      cam.yaw += Math.atan2(Math.sin(stop.yaw-cam.yaw), Math.cos(stop.yaw-cam.yaw));
      cam.targetX = stop.x;
      cam.targetZ = stop.y;
      cam.distance = stop.distance;
      cam.pitchOffset = stop.pitch;
      return;
    }
    if (this.mode === "bay") {
      if (!this.selected) {
        this.id = (this.id + 1) % 3;
        this.selected = true;
        const direction = [0.18, 1.8, -0.75][this.id]!;
        cam.yaw += Math.atan2(Math.sin(direction - cam.yaw), Math.cos(direction - cam.yaw));
      }
      const pod = guide.podPosition(time);
      cam.targetX = pod.x;
      cam.targetZ = pod.z;
      cam.pitchOffset = this.id === 1 ? 0.62 : 0.13;
      cam.distance = this.id === 2 ? 10 : 6.6;
      this.title = VIEW.pod;
      return;
    }
    if (this.mode === "orbit") {
      if (!this.selected || (!this.reduced && time - this.start >= 16)) {
        this.start = time;
        this.id = (this.id + 1) % this.stops.length;
        this.selected = true;
        this.yaw = cam.yaw + Math.atan2(Math.sin(0.42 - cam.yaw), Math.cos(0.42 - cam.yaw));
      }
      const stop = this.stops[this.id]!;
      cam.targetX = stop.x;
      cam.targetZ = stop.y;
      cam.distance = stop.distance;
      cam.yaw = this.yaw + (this.reduced ? 0 : (time - this.start) * 0.075);
      cam.pitchOffset = 0.19;
      this.title = stop.name;
      return;
    }
    const entering = !this.selected;
    if (!this.selected || this.lastStep !== s.tick) {
      const people = this.mode === "walk";
      const ids = people
        ? guide.pedestrians.filter((p) => p.active && p.activity !== "indoors").map((p) => p.slot)
        : s.carts.map((c) => c.id);
      if (!this.selected || !ids.includes(this.id)) {
        const id = ids.find((i) => i > this.id) ?? ids[0];
        if (id === undefined) {
          this.person = undefined;
          this.aside = undefined;
          this.title = people ? VIEW.walkEnd : VIEW.unload;
          if (!this.selected) {
            this.mode = "orbit";
            this.id = -1;
            this.update(s, guide, cam, time);
          }
          return;
        }
        this.id = id;
        this.selected = true;
      }
      this.lastStep = s.tick;
    }
    if (this.mode === "walk") {
      const person = guide.pedestrians.find((p) => p.slot === this.id);
      if (!person?.active || person.activity === "indoors") return;
      cam.targetX = person.x;
      cam.targetZ = person.z;
      this.title =
        person.gesture === "chat"
          ? VIEW.meeting
          : person.activity === "celebrating"
            ? VIEW.festival
            : person.activity === "dwelling"
              ? VIEW.viewing
              : VIEW.stroll[person.destCategory];
      this.person = person.neighbor;
      const resident = this.person === undefined ? undefined : PEOPLE.people[this.person];
      const goal = person.destBuildingId === null ? null : buildingById(s, person.destBuildingId);
      if (goal && person.gesture !== "chat" && person.destCategory !== "home" && person.activity !== "celebrating") {
        const name = DE.buildings[goal.type].name;
        this.title = person.activity === "dwelling" ? PEOPLE.at(name) : PEOPLE.onWay(name);
      }
      this.aside = undefined;
      if (person.homeHouseId > 0) {
        const name = firstName(s.seed, person);
        this.chat = conversation(s, guide.pedestrians, person);
        if (person.encounter) {
          const pair = person.encounter;
          const other = guide.pedestrians[pair.first === person.slot ? pair.second : pair.first]!;
          cam.targetX = (person.x + other.x) / 2;
          cam.targetZ = (person.z + other.z) / 2;
        }
        this.title = PEOPLE.say(name, this.title);
        if (resident && this.person !== undefined) {
          const index = this.person;
          const note = s.story?.neighbors?.[index];
          const friend = s.story?.neighbors?.[index ^ 1];
          const lines = PEOPLE.greetings[index]!;
          const place = note?.path === undefined ? undefined : PROJECTS[index]![note.path];
          if (goal && friend?.home === goal.id && person.destCategory === "social") {
            this.title = PEOPLE.say(name, PEOPLE.visiting(PEOPLE.people[index ^ 1]!.name.split(" ")[0]!));
            this.aside = resident.sequel;
          } else if (person.activity === "celebrating") this.aside = PEOPLE.fest[index];
          else if (person.prop === "lantern") this.aside = PEOPLE.lantern[index];
          else if (goal && goal.type === place && note?.path !== undefined) this.aside = lines[1 + note.path];
          else this.aside = person.destCategory === "home" ? lines[0] : resident.aside;
        }
      }
    } else {
      const cart = s.carts.find((c) => c.id === this.id);
      if (!cart) return;
      const body = guide.carrierPosition(this.id);
      cam.targetX = body?.displayX ?? cart.x;
      cam.targetZ = body?.displayZ ?? cart.y;
      const goal = buildingById(s, cart.state === "to_home" ? cart.homeBuildingId : cart.targetBuildingId);
      const load =
        cart.amount > 0
          ? cart.amount + " " + DE.goods[cart.good]
          : cart.role === "collect" && cart.state === "to_target"
            ? VIEW.collecting
            : VIEW.empty;
      this.title = goal ? VIEW.drive(load, DE.buildings[goal.type].name) : load;
    }
    cam.distance = 5.4;
    if ((entering || (this.chat && !wasTalking)) && !this.reduced) {
      let best = Infinity;
      const initial = cam.yaw;
      const range = entering ? 6 : 2;
      for (let i = -range; i <= range; i++) {
        const yaw = initial + (i * Math.PI) / 6;
        const score = streetPitch(s, cam, yaw) + 0.025 * Math.abs(i);
        if (score < best) {
          best = score;
          cam.yaw = yaw;
        }
      }
    }
    cam.pitchOffset = this.reduced ? 0.8 : streetPitch(s, cam, cam.yaw);
  }
}

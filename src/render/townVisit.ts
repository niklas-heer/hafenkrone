import type { GameState } from "../engine/types.ts";
import { buildingCenter, buildingById, getTile } from "../engine/pathfinding.ts";
import { PROJECTS } from "../engine/neighbors.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { VIEW } from "../i18n/islandView.ts";
import { DE } from "../i18n/de.ts";
import type { Visit, VisitView } from "../ui/islandView.ts";
import type { Camera3D, ThreeIslandRenderer } from "./threeRenderer.ts";
import { THREADS, chapter } from "../engine/neighborhood.ts";
import { councilQuay } from "./councilQuay.ts";

type Scene = { x: number; y: number; name: string; distance: number };
type Guide = Pick<ThreeIslandRenderer, "pedestrians" | "carrierPosition" | "podPosition">;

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
function streetPitch(s: GameState, cam: Camera3D, yaw: number) {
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
  private title = "";
  private person?: number;
  private aside?: string;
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
  ) {
    if (preferredSlot !== undefined && mode === "walk") this.id = preferredSlot - 1;
    this.origin = { ...origin };
    this.stops = viewpoints(s);
    this.reduced = reduced;
  }
  getView(paused: boolean): VisitView {
    return { mode: this.mode, title: this.title, paused, person: this.person, aside: this.aside };
  }
  next() {
    this.selected = false;
  }
  // Explicit changes move the camera even on pause. Automatic cuts and orbit
  // only advance with island time and can be disabled by reduced motion.
  update(s: GameState, guide: Guide, cam: Camera3D, time: number) {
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
        const seed = (s.seed + person.homeHouseId * 7 + person.slot * 13) >>> 0;
        const name = resident?.name.split(" ")[0] ?? PEOPLE.kin[seed % PEOPLE.kin.length]!;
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
    if (entering && !this.reduced) {
      let best = Infinity;
      const initial = cam.yaw;
      for (let i = -6; i < 6; i++) {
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

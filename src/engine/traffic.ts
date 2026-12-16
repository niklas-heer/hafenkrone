import { getSimulationBackend, type TrafficBackendSession } from "./backend.ts";
import { START_HOUR, TICKS_PER_DAY, TICKS_PER_HOUR } from "./calendar.ts";
import { FreightNetwork } from "./freight.ts";
import { pathRevision } from "./pathfinding.ts";
import type { Cart, GameState } from "./types.ts";
import type { Day, Motion } from "../mobility/types.ts";

export const slots = TICKS_PER_DAY * 2;
export const clock = (tick: number) => ((tick + START_HOUR * TICKS_PER_HOUR) * 2) % slots;
interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// The viewer draws axis-aligned bodies. Reserve their swept bounds for each
// half-minute, including the space between samples, even at turns.
const halfWidth = 0.275,
  halfLength = 0.4,
  walker = 0.07;
const cell = (x: number, z: number) => x + 1024 * z;
function walkers(frame: Float32Array) {
  const cells = new Set<number>();
  for (let i = 0; i < frame.length; i += 5) {
    for (const j of [i + 1, i + 3]) cells.add(cell(frame[j]! * 4 + 0.5, frame[j + 1]! * 4 + 0.5));
  }
  return cells;
}

function blocked(cells: Set<number>, rect: Rect) {
  if (!cells.size) return false;
  // A walker's segment is one grid edge. The expanded cart is wider than
  // an edge on both axes, so an intersection includes at least one endpoint.
  const x0 = Math.ceil((rect.left - walker) * 4 + 0.5),
    x1 = Math.floor((rect.right + walker) * 4 + 0.5);
  const z0 = Math.ceil((rect.top - walker) * 4 + 0.5),
    z1 = Math.floor((rect.bottom + walker) * 4 + 0.5);
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) if (cells.has(cell(x, z))) return true;
  }
  return false;
}

export class Traffic {
  private readonly walkers = new Map<number, Set<number>>();
  private readonly state: GameState;
  private network?: FreightNetwork;
  private readonly day: Day;
  private session?: TrafficBackendSession;
  private sessionRevision = -1;
  moving: Motion[] = [];
  waiting = 0;
  detours = 0;
  pauses: Map<number, number[]>;

  constructor(state: GameState, day: Day, pauses: Map<number, number[]>) {
    this.state = state;
    this.day = day;
    this.pauses = pauses;
  }

  dispose() {
    this.session?.dispose?.();
    this.session = undefined;
  }

  // Reconstruct from the actual carts every tick, including after import.
  // Carts already outside go first. Others wait at the depot with their load.
  route(tick: number, carts: Cart[], advance: (cart: Cart) => boolean, cartSpeed?: number) {
    const backend = cartSpeed !== undefined ? getSimulationBackend() : null;
    if (backend && cartSpeed !== undefined) {
      // A session copies the street surfaces. Paving keeps the walkers' plan,
      // so start a new session here and hand over the booked pauses.
      const revision = pathRevision(this.state);
      if (this.session && this.sessionRevision !== revision) this.dispose();
      if (!this.session) {
        this.session = backend.createTrafficSession(this.state, this.day, this.pauses);
        this.sessionRevision = revision;
      }
      const result = this.session.route(tick, carts, cartSpeed);
      this.moving = result.moving;
      this.waiting = result.waiting;
      this.detours = result.detours;
      this.pauses = result.pauses;
      return result.allowed;
    }
    if (this.session) this.dispose();
    const network = this.network ??= new FreightNetwork(this.state);
    const allowed = new Set<number>(),
      reserved: Rect[][] = [];
    const first = clock(tick - 1);
    const previous = this.pauses;
    this.pauses = new Map();
    const underway = (c: Cart) => c.pathIndex > 0 || c.stepProgress > 0;
    this.moving = [];
    this.waiting = 0;
    this.detours = 0;
    const order = [...carts].sort((a, b) => Number(underway(b)) - Number(underway(a)) || a.id - b.id);
    for (const cart of order) {
      if (!cart.path[cart.pathIndex + 1]) continue;
      const probe = { ...cart },
        trip: Rect[] = [],
        steps: Motion[] = [],
        failed = new Set<number>();
      let conflict = -1,
        furthest = -1;
      const reject = (t: number, rect: Rect) => {
        if (t > furthest) {
          furthest = t;
          conflict =
            Math.round((rect.left + rect.right) / 2) +
            network.width * Math.round((rect.top + rect.bottom) / 2);
        }
        return false;
      };
      const clear = (step: Motion, index: number) => {
        const { x, z, nx, nz } = step,
          dx = (nx - x) / 2,
          dz = (nz - z) / 2;
        const cartX = step.horizontal ? halfLength : halfWidth;
        const cartZ = step.horizontal ? halfWidth : halfLength;
        for (let h = 0; h < 2; h++) {
          const slot = (first + index + h) % slots;
          let cells = this.walkers.get(slot);
          if (!cells) {
            cells = walkers(this.day.frames[slot]!);
            this.walkers.set(slot, cells);
          }
          const rect = {
            left: x + h * dx + Math.min(dx, 0) - cartX,
            right: x + h * dx + Math.max(dx, 0) + cartX,
            top: z + h * dz + Math.min(dz, 0) - cartZ,
            bottom: z + h * dz + Math.max(dz, 0) + cartZ,
          };
          if (blocked(cells, rect)) {
            return reject(index + h, rect);
          }
          if (
            reserved[index + h]?.some(
              (r) =>
                rect.left <= r.right && rect.right >= r.left && rect.top <= r.bottom && rect.bottom >= r.top,
            )
          )
            return reject(index + h, rect);
          trip[index + h] = rect;
        }
        return true;
      };
      const motion = (i: number) => {
        if (!steps[i]) {
          const { x, y: z } = probe;
          const arrived = advance(probe);
          const horizontal = Math.abs(probe.x - x) > Math.abs(probe.y - z);
          steps.push({
            id: cart.id,
            x,
            z,
            nx: probe.x,
            nz: probe.y,
            arrived,
            horizontal,
            cargo: cart.amount > 0 ? cart.good : null,
          });
        }
        return steps[i]!;
      };
      const stop = (a: Motion) => ({ ...a, nx: a.x, nz: a.z, arrived: false, stationary: true });
      const pauses: number[] = [];
      // Preserve the gaps that other vehicles have already booked around.
      // Speed changes or a fresh street plan can invalidate a reservation.
      const resume = () => {
        if (!underway(cart)) return false;
        const booked = previous.get(cart.id) ?? [];
        for (let i = 0, t = tick; ; t++) {
          const step = motion(i);
          const wait = booked.includes(t);
          if (!clear(wait ? stop(step) : step, 2 * (t - tick))) return false;
          if (!wait && step.arrived) return true;
          if (wait) pauses.push(t);
          else i++;
        }
      };
      // Try driving first, then wait at a safe point for a gap. Cache dead
      // ends by progress and delay. Bound the search on long imported paths.
      const search = (i: number, delay: number): boolean => {
        const t = (i + delay) * 2;
        if (failed.has(i * 16 + delay)) return false;
        const step = motion(i);
        if (i >= 256) {
          for (let j = i; ; j++) {
            const tail = motion(j);
            if (!clear(tail, 2 * (j + delay))) return false;
            if (tail.arrived) {
              trip.length = 2 * (j + delay + 1);
              return true;
            }
          }
        }
        if (clear(step, t) && (step.arrived || search(i + 1, delay))) {
          if (step.arrived) trip.length = t + 2;
          return true;
        }
        if (delay < 6 && (i > 0 || underway(cart)) && clear(stop(step), t) && search(i, delay + 1)) {
          pauses.push(tick + i + delay);
          return true;
        }
        failed.add(i * 16 + delay);
        return false;
      };
      const reroute = () => {
        if (underway(cart) || (tick + cart.id) % 4 !== 0) return false;
        const path = network.detour(cart, conflict);
        if (!path) return false;
        // Test the whole alternate leg before committing any change. Never
        // edit the shared path cached by the game's logistics system.
        const change = { path, x: path[0]!.x, y: path[0]!.y };
        Object.assign(probe, cart, change);
        steps.length = trip.length = 0;
        failed.clear();
        if (!search(0, 0)) return false;
        Object.assign(cart, change);
        this.detours++;
        return true;
      };
      if (!resume()) {
        pauses.length = 0;
        if (!search(0, 0) && !reroute()) {
          // A plan change can invalidate a trip already in progress.
          // Keep the cart at its current position when that space is free.
          if (underway(cart) && clear(stop(steps[0]!), 0)) {
            trip.length = 2;
            pauses.push(tick);
          } else {
            this.waiting++;
            continue;
          }
        }
      }
      for (let i = 0; i < trip.length; i++) (reserved[i] ??= []).push(trip[i]!);
      const wait = pauses.includes(tick);
      const future = pauses.filter((t) => t > tick);
      if (future.length) this.pauses.set(cart.id, future);
      if (!wait) allowed.add(cart.id);
      else this.waiting++;
      this.moving.push(wait ? stop(steps[0]!) : steps[0]!);
    }
    this.walkers.delete(first);
    this.walkers.delete(first + 1);
    return allowed;
  }
}

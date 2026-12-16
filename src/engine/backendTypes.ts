import type { Day, Motion } from "../mobility/types.ts";
import type { Cart, EconomySummary, GameState, GridPos } from "./types.ts";

export type SimulationBackendMode = "auto" | "rust" | "ts";

export interface ProsperityDetailResult {
  bread: boolean;
  cider: boolean;
  tavernHouses: number;
  guildhallHouses: number;
  bonus: number;
  servedHouses: number;
  servedResidents: number;
}

export interface TrafficRouteResult {
  allowed: Set<number>;
  moving: Motion[];
  waiting: number;
  detours: number;
  pauses: Map<number, number[]>;
}

export interface TrafficBackendSession {
  route(tick: number, carts: Cart[], cartSpeed: number): TrafficRouteResult;
  dispose?(): void;
}

export interface SimulationBackend {
  readonly name: "rust";
  findTilePath(
    state: GameState,
    starts: readonly GridPos[],
    goals: readonly GridPos[],
    maxCost: number,
    penalties: Uint8Array | undefined,
    revision: number,
  ): GridPos[] | null;
  freightDetour(state: GameState, cart: Cart, blocked: number, revision: number): GridPos[] | null;
  createTrafficSession(
    state: GameState,
    day: Day,
    initialPauses: Map<number, number[]>,
  ): TrafficBackendSession;
  computeProsperityDetail(state: GameState): ProsperityDetailResult | null;
  computeEconomySummary(state: GameState): EconomySummary | null;
}

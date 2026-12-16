// One row per resident: home, workplace, shop, household member, then
// departure and arrival for each of the three legs in half-minute slots.
export interface Day {
  routines: Uint32Array;
  frames: Float32Array[];
  counts: { working: Int32Array; shopping: Int32Array };
  arrivals: number[][];
  size: number;
  unserved: number;
  wait: number;
  planMs?: number;
}

export interface Motion {
  id: number;
  x: number;
  z: number;
  nx: number;
  nz: number;
  horizontal: boolean;
  cargo?: import('../engine/types.ts').GoodType | null;
  stationary?: boolean;
  arrived: boolean;
}

// Both groups interpolate the last completed tick. Walkers take two steps
// per minute, carts one. The renderer never advances simulation time.
export interface StreetFrame {
  walkers: Float32Array;
  fraction: number;
  carts?: readonly Motion[];
  routines?: Uint32Array;
  slot?: number;
  purchased?: (id: number) => boolean;
  focus?: { x: number; z: number; walkerId?: number };
  cartFraction: number;
}

import type { SimulationBackend, SimulationBackendMode } from "./backendTypes.ts";

export type {
  ProsperityDetailResult,
  SimulationBackend,
  SimulationBackendMode,
  TrafficBackendSession,
  TrafficRouteResult,
} from "./backendTypes.ts";

let mode: SimulationBackendMode = "auto";
let backend: SimulationBackend | null = null;
let lastError: string | null = null;

export function registerSimulationBackend(instance: SimulationBackend | null, error?: string | null): void {
  backend = instance;
  if (error !== undefined) lastError = error;
}

export function setSimulationBackendMode(next: SimulationBackendMode): void {
  mode = next;
}

export function getSimulationBackendMode(): SimulationBackendMode {
  return mode;
}

export function getSimulationBackendError(): string | null {
  return lastError;
}

// Headless users retain the TypeScript rules until the host supplies a backend.
// Never compile Wasm synchronously from inside a simulation tick.
export function getSimulationBackend(): SimulationBackend | null {
  return mode === "ts" ? null : backend;
}

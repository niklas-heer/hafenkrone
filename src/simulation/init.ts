import {
  getSimulationBackend,
  getSimulationBackendError,
  getSimulationBackendMode,
  registerSimulationBackend,
  setSimulationBackendMode,
  type SimulationBackendMode,
} from "../engine/backend.ts";
import {
  createWasmSimulationBackendAsync,
  createWasmSimulationBackendSync,
} from "./wasmBackend.ts";

export {
  getSimulationBackendMode,
  setSimulationBackendMode,
  type SimulationBackendMode,
};

export interface SimulationInitResult {
  backend: "rust" | "ts";
  mode: SimulationBackendMode;
  error?: string;
}

/**
 * Optional async initializer for the Rust/Wasm simulation backend.
 * Safe to call multiple times or omit: compiles the checked-in Wasm payload
 * off the main thread when available, and falls back to the TypeScript
 * reference implementation on any failure.
 */
export async function initSimulation(load = createWasmSimulationBackendAsync): Promise<SimulationInitResult> {
  const mode = getSimulationBackendMode();
  if (mode === "ts") {
    return { backend: "ts", mode };
  }
  try {
    const backend = await load();
    registerSimulationBackend(backend, null);
    return { backend: "rust", mode };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    registerSimulationBackend(null, error);
    return { backend: "ts", mode, error };
  }
}

/** Synchronous variant for tests, benchmarks, and non-async tool scripts. */
export function initSimulationSync(): SimulationInitResult {
  const mode = getSimulationBackendMode();
  if (mode === "ts") {
    return { backend: "ts", mode };
  }
  try {
    const backend = createWasmSimulationBackendSync();
    registerSimulationBackend(backend, null);
    return { backend: "rust", mode };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    registerSimulationBackend(null, error);
    return { backend: "ts", mode, error };
  }
}

export function getSimulationStatus(): SimulationInitResult {
  const active = getSimulationBackend();
  const error = getSimulationBackendError();
  return {
    backend: active ? "rust" : "ts",
    mode: getSimulationBackendMode(),
    ...(error ? { error } : {}),
  };
}

export function resetSimulationBackend(): void {
  registerSimulationBackend(null, null);
}

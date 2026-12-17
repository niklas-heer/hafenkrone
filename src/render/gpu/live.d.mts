import type { ThreeIslandRenderer } from "../threeRenderer.ts";
import type { GameState } from "../../engine/types.ts";

export function install(host: {
  renderer: ThreeIslandRenderer;
  state(): GameState;
  invalidateScene(): void;
  renderFailed(retry?: () => Promise<unknown>): void;
  renderRestored(): void;
}, options: {streets: true; fallback(): void} | {streets: true; webgl: true}): Promise<unknown>;

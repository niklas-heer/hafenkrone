import type { ThreeIslandRenderer } from "../../src/render/threeRenderer.ts";
import type { GameState } from "../../src/engine/types.ts";

export function install(host: {
  renderer: ThreeIslandRenderer;
  state(): GameState;
  invalidateScene(): void;
  renderFailed(): void;
}, options: {streets: true; fallback(): void} | {streets: true; webgl: true}): Promise<unknown>;

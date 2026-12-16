// The complete set of CPU-side building blocks used by the island artwork.
export * from "./base.ts";
export * from "./materials.ts";
export * from "./math.ts";
export * from "./geometry.ts";
export * from "./solids.ts";
export * from "./shapes.ts";
export * from "./scene.ts";
export * from "./obj.ts";
export const nativeScene = true;
// Only the lab batches villagers with the WebGL multi-draw extension.
export const BatchedMesh = null;

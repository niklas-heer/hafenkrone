// Development lab and reference tests only. Browser builds use native/index.ts.
export * from "three";
export { OBJLoader } from "three/addons/loaders/OBJLoader.js";
export { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
export const nativeScene = false;

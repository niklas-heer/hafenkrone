// Identity and lifetime shared by the CPU model builders. Vertex usage and
// sampler codes also cross the boundary to the geometry and effects packers.
export const FrontSide = 0, BackSide = 1, DoubleSide = 2;
export const NormalBlending = 1, AdditiveBlending = 2, CustomBlending = 5;
export const OneFactor = 201, OneMinusSrcAlphaFactor = 205;
export const RepeatWrapping = 1000, ClampToEdgeWrapping = 1001;
export const LinearFilter = 1006, LinearMipmapLinearFilter = 1008, NearestFilter = 1003;
export const UnsignedByteType = 1009, FloatType = 1015, HalfFloatType = 1016;
export const RGBAFormat = 1023, RedFormat = 1028, RGFormat = 1030;
export const StaticDrawUsage = 35044, DynamicDrawUsage = 35048;
export const RGBADepthPacking = 3201;
export const SRGBColorSpace = "srgb", NoColorSpace = "";
export type ColorSpace = typeof SRGBColorSpace | typeof NoColorSpace;
export type Wrapping = typeof RepeatWrapping | typeof ClampToEdgeWrapping;

type EventName = { type: string };
type Listener<T> = { handle(event: EventName & { target: T }): void }["handle"];

export class EventDispatcher {
  private listeners?: Map<string, Set<Listener<this>>>;
  addEventListener(type: string, fn: Listener<this>) {
    const listeners = this.listeners ??= new Map();
    const group = listeners.get(type);
    if (group) group.add(fn);
    else listeners.set(type, new Set([fn]));
  }
  hasEventListener(type: string, fn: Listener<this>) {
    return this.listeners?.get(type)?.has(fn) ?? false;
  }
  removeEventListener(type: string, fn: Listener<this>) {
    this.listeners?.get(type)?.delete(fn);
  }
  dispatchEvent<E extends EventName>(event: E) {
    const group = this.listeners?.get(event.type);
    if (!group?.size) return;
    const message = { ...event, target: this };
    for (const fn of [...group]) fn.call(this, message);
  }
}

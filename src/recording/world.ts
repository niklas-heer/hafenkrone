import type { GameState } from "../engine/types.ts";

// New fields need a privacy decision before the recorder can share them.
const archiveFields = new Set(["version", "active", "progress", "towns"]);
const townFields = new Set(
  Object.keys({
    version: true,
    mode: true,
    story: true,
    neighborhood: true,
    shipping: true,
    expedition: true,
    discoveries: true,
    seed: true,
    rngState: true,
    tick: true,
    speed: true,
    mapWidth: true,
    mapHeight: true,
    tiles: true,
    nextBuildingId: true,
    buildings: true,
    nextCartId: true,
    carts: true,
    mobility: true,
    goods: true,
    gold: true,
    taxLevel: true,
    trader: true,
    droughtTicksRemaining: true,
    nextNoticeId: true,
    notices: true,
    lastIncidentTick: true,
    stats: true,
  } satisfies Record<keyof GameState, true>),
);

// The sim uses identifiers only. In particular, never accept text copied from
// notices or extensions to an imported archive as part of a shared example.
export function gameData(value: unknown, depth = 0): boolean {
  if (depth > 32) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return /^[a-z][a-z0-9_]{0,80}$/.test(value);
  if (Array.isArray(value)) return value.every((item) => gameData(item, depth + 1));
  if (typeof value !== "object") return false;
  for (const [key, item] of Object.entries(value)) {
    if (depth === 0 && !archiveFields.has(key)) return false;
    if (depth === 2 && !townFields.has(key)) return false;
    if (key === "tiles" && depth === 2 && typeof item === "string" && /^[A-Za-z0-9_-]{1,65536}$/.test(item)) continue;
    if (
      !/^[a-zA-Z0-9_]{1,80}$/.test(key) ||
      key === "__proto__" ||
      key === "constructor" ||
      key === "prototype" ||
      !gameData(item, depth + 1)
    )
      return false;
  }
  return true;
}

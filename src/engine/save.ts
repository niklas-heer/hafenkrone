import type { GameState } from "./types.ts";

export const SAVE_STORAGE_KEY = "hafenkrone.save.v1";

export function serializeGameState(state: GameState): string {
  return JSON.stringify(state);
}

export function deserializeGameState(raw: string): GameState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<GameState>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.mapWidth !== "number" ||
      typeof parsed.mapHeight !== "number" ||
      !Array.isArray(parsed.tiles) ||
      !Array.isArray(parsed.buildings) ||
      !Array.isArray(parsed.carts) ||
      !parsed.goods ||
      typeof parsed.gold !== "number"
    ) {
      return null;
    }
    if (parsed.tiles.length !== parsed.mapWidth * parsed.mapHeight) {
      return null;
    }
    return parsed as GameState;
  } catch {
    return null;
  }
}

export function saveToBrowserStorage(state: GameState): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(SAVE_STORAGE_KEY, serializeGameState(state));
    return true;
  } catch {
    return false;
  }
}

export function loadFromBrowserStorage(): GameState | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return deserializeGameState(raw);
  } catch {
    return null;
  }
}

export function clearBrowserStorage(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(SAVE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in private browsing modes
  }
}

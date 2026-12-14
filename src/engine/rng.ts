/**
 * Deterministic 32-bit Mulberry32 PRNG whose internal state can be serialized
 * directly into GameState for exact reproducibility across saves and tests.
 */
export function nextRandom(state: number): { value: number; nextState: number } {
  const nextState = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

export function randomInt(
  state: number,
  minInclusive: number,
  maxInclusive: number,
): { value: number; nextState: number } {
  const { value, nextState } = nextRandom(state);
  const span = maxInclusive - minInclusive + 1;
  return {
    value: minInclusive + Math.floor(value * span),
    nextState,
  };
}

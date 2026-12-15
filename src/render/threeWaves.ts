/** The bay, breaking wakes and boats share these three travelling waves. */
export function sampleWaveY(x: number, z: number, timeSec: number): number {
  return (
    Math.sin(x * 0.44 + timeSec * 1.35) * 0.032 +
    Math.cos(z * 0.36 + timeSec * 1.05) * 0.024 +
    Math.sin((x + z) * 0.28 - timeSec * 0.85) * 0.014
  );
}

/** Expand sin(a+b) once for each fixed point of the water grid. At draw
 * time only the three time phases need trigonometry, regardless of map size. */
export function waveGrid(points: readonly { x: number; z: number; amp: number }[]) {
  const basis = new Float32Array(points.length * 6);
  points.forEach(({ x, z, amp }, i) => {
    const a = x * 0.44, b = z * 0.36, c = (x + z) * 0.28;
    basis[6 * i] = Math.sin(a) * 0.032 * amp;
    basis[6 * i + 1] = Math.cos(a) * 0.032 * amp;
    basis[6 * i + 2] = Math.cos(b) * 0.024 * amp;
    basis[6 * i + 3] = -Math.sin(b) * 0.024 * amp;
    basis[6 * i + 4] = Math.sin(c) * 0.014 * amp;
    basis[6 * i + 5] = -Math.cos(c) * 0.014 * amp;
  });
  return (time: number, indices: Uint32Array, base: Float32Array, positions: Float32Array) => {
    const a = time * 1.35, b = time * 1.05, c = time * 0.85;
    const ax = Math.cos(a), ay = Math.sin(a), bx = Math.cos(b), by = Math.sin(b), cx = Math.cos(c), cy = Math.sin(c);
    for (let i = 0, j = 0; i < indices.length; i++, j += 6) {
      const v = indices[i]!;
      positions[v * 3 + 1] = base[v]! + basis[j]! * ax + basis[j + 1]! * ay +
        basis[j + 2]! * bx + basis[j + 3]! * by + basis[j + 4]! * cx + basis[j + 5]! * cy;
    }
  };
}

import * as THREE from "#island-scene";

export interface CoastalFields {
  /** Coastal exposure in [0, 1]: 0 in sheltered coves/inland, 1 on exposed headlands/capes. */
  exposureGrid: Float32Array;
  /** Blurred water fraction in [0, 1] over a 7x7 tile window. */
  waterRatioGrid: Float32Array;
  /** Blurred woodland interior density in [0, 1] over a 5x5 tile window. */
  forestDepthGrid: Float32Array;
  /** Dominant seeded ocean swell travel direction (unit XZ vector). */
  windDirX: number;
  windDirZ: number;
}

export interface ShorePolyline {
  points: Array<[number, number]>;
  closed: boolean;
}

export interface ShoreRibbonBuildOptions {
  iso: number;
  /** Margin around iso for exact early rejection (must exceed max organic height deviation). */
  heightMargin: number;
  landInset: number;
  seaExtentMin: number;
  seaExtentMax: number;
  yShore: number;
  ySea: number;
  uvScale: number;
  baseColor: number;
  opacity: number;
  renderOrder: number;
  seedOffset: number;
  texture: THREE.Texture | null;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Fast O(mw * mh) separable 2-pass box blur with edge clamping. */
function boxBlurGrid(src: Float32Array, mw: number, mh: number, radius: number): Float32Array {
  const tmp = new Float32Array(mw * mh);
  const dst = new Float32Array(mw * mh);
  const span = radius * 2 + 1;
  const invSpan = 1 / span;

  // Horizontal pass
  for (let y = 0; y < mh; y++) {
    const row = y * mw;
    let sum = 0;
    for (let dx = -radius; dx <= radius; dx++) {
      const cx = dx < 0 ? 0 : dx >= mw ? mw - 1 : dx;
      sum += src[row + cx]!;
    }
    tmp[row] = sum * invSpan;
    for (let x = 1; x < mw; x++) {
      const outX = x - radius - 1;
      const inX = x + radius;
      const rem = src[row + (outX < 0 ? 0 : outX)]!;
      const add = src[row + (inX >= mw ? mw - 1 : inX)]!;
      sum += add - rem;
      tmp[row + x] = sum * invSpan;
    }
  }

  // Vertical pass
  for (let x = 0; x < mw; x++) {
    let sum = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      const cy = dy < 0 ? 0 : dy >= mh ? mh - 1 : dy;
      sum += tmp[cy * mw + x]!;
    }
    dst[x] = sum * invSpan;
    for (let y = 1; y < mh; y++) {
      const outY = y - radius - 1;
      const inY = y + radius;
      const rem = tmp[(outY < 0 ? 0 : outY) * mw + x]!;
      const add = tmp[(inY >= mh ? mh - 1 : inY) * mw + x]!;
      sum += add - rem;
      dst[y * mw + x] = sum * invSpan;
    }
  }

  return dst;
}

/**
 * Precomputes coastal geomorphology fields (sheltered coves vs exposed headlands,
 * windward swell direction, and woodland interior depth) in O(mw * mh) time.
 */
export function computeCoastalFields(
  mw: number,
  mh: number,
  hGrid: Float32Array,
  forestGrid: Float32Array,
  seed: number,
  hash2D: (ix: number, iy: number, seed: number) => number,
): CoastalFields {
  const count = mw * mh;
  const waterMask = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    waterMask[i] = hGrid[i]! < 0 ? 1 : 0;
  }

  const waterRatioGrid = boxBlurGrid(waterMask, mw, mh, 3);
  const forestDepthGrid = boxBlurGrid(forestGrid, mw, mh, 2);

  // Seeded dominant ocean swell direction per island
  const windAngle = hash2D(17, 43, seed + 613) * Math.PI * 2;
  const windDirX = Math.cos(windAngle);
  const windDirZ = Math.sin(windAngle);

  const exposureGrid = new Float32Array(count);
  for (let y = 0; y < mh; y++) {
    const row = y * mw;
    const yPrev = y > 0 ? y - 1 : 0;
    const yNext = y < mh - 1 ? y + 1 : mh - 1;
    for (let x = 0; x < mw; x++) {
      const idx = row + x;
      const wr = waterRatioGrid[idx]!;
      // Approximate outward coastal normal from waterRatio gradient (points toward sea)
      const xPrev = x > 0 ? x - 1 : 0;
      const xNext = x < mw - 1 ? x + 1 : mw - 1;
      const gx = waterRatioGrid[row + xNext]! - waterRatioGrid[row + xPrev]!;
      const gz = waterRatioGrid[yNext * mw + x]! - waterRatioGrid[yPrev * mw + x]!;
      const gLen = Math.hypot(gx, gz);
      const windDot = gLen > 1e-4 ? (gx * windDirX + gz * windDirZ) / gLen : 0;
      // Sheltered coves have low waterRatio (~0.2-0.42), headlands high (~0.56-0.85)
      exposureGrid[idx] = smoothstep(0.24, 0.7, wr + windDot * 0.085);
    }
  }

  return {
    exposureGrid,
    waterRatioGrid,
    forestDepthGrid,
    windDirX,
    windDirZ,
  };
}

interface RawSegment {
  startKey: number;
  endKey: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/**
 * Extracts consistently oriented marching-squares contour segments at elevation `iso`
 * (land > iso on the left, sea <= iso on the right so seaward normal is (-tz, tx))
 * and chains them into smooth continuous closed loops and open polylines.
 */
export function extractChainedShorePolylines(
  mw: number,
  mh: number,
  hGrid: Float32Array,
  sampleHeight: (gx: number, gy: number) => number,
  iso: number,
  heightMargin: number,
  step = 0.5,
): ShorePolyline[] {
  const cols = Math.floor((mw - 1) / step);
  const rows = Math.floor((mh - 1) / step);
  const stride = cols + 1;

  // Conservative tile early-reject accounting for coastal domain warp (up to 1 tile neighbor)
  const tileW = mw - 1;
  const tileH = mh - 1;
  const tileActive = new Uint8Array(tileW * tileH);
  let anyActive = false;
  for (let ty = 0; ty < tileH; ty++) {
    const yLo = Math.max(0, ty - 1);
    const yHi = Math.min(mh - 1, ty + 2);
    for (let tx = 0; tx < tileW; tx++) {
      const xLo = Math.max(0, tx - 1);
      const xHi = Math.min(mw - 1, tx + 2);
      let lo = Infinity;
      let hi = -Infinity;
      for (let yy = yLo; yy <= yHi; yy++) {
        const rOff = yy * mw;
        for (let xx = xLo; xx <= xHi; xx++) {
          const v = hGrid[rOff + xx] ?? -0.9;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
      if (lo <= iso + heightMargin && hi >= iso - heightMargin) {
        tileActive[ty * tileW + tx] = 1;
        anyActive = true;
      }
    }
  }
  if (!anyActive) return [];

  // Lazily sample only sub-grid corners inside active coastal tiles
  const samples = new Float32Array((cols + 1) * (rows + 1));
  samples.fill(Number.NaN);
  const getSample = (c: number, r: number): number => {
    const idx = r * stride + c;
    let v = samples[idx]!;
    if (Number.isNaN(v)) {
      v = sampleHeight(c * step, r * step);
      samples[idx] = v;
    }
    return v;
  };

  const interpEdge = (
    x0: number,
    z0: number,
    h0: number,
    x1: number,
    z1: number,
    h1: number,
  ): [number, number] => {
    const denom = h1 - h0;
    const t = Math.abs(denom) > 1e-6 ? clamp01((iso - h0) / denom) : 0.5;
    return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
  };

  // Unique integer key per sub-grid edge (even = horizontal, odd = vertical)
  const edgeKey = (c: number, r: number, e: number): number => {
    switch (e) {
      case 0:
        return (r * stride + c) * 2;
      case 1:
        return (r * stride + (c + 1)) * 2 + 1;
      case 2:
        return ((r + 1) * stride + c) * 2;
      default:
        return (r * stride + c) * 2 + 1;
    }
  };

  const segments: RawSegment[] = [];
  const byStart = new Map<number, number[]>();
  const incomingCount = new Map<number, number>();

  const pushSeg = (c: number, r: number, eA: number, eB: number, pA: [number, number], pB: [number, number]): void => {
    const startKey = edgeKey(c, r, eA);
    const endKey = edgeKey(c, r, eB);
    const segIdx = segments.length;
    segments.push({ startKey, endKey, ax: pA[0], az: pA[1], bx: pB[0], bz: pB[1] });
    const list = byStart.get(startKey);
    if (list) {
      list.push(segIdx);
    } else {
      byStart.set(startKey, [segIdx]);
    }
    incomingCount.set(endKey, (incomingCount.get(endKey) ?? 0) + 1);
  };

  // Directed marching squares: walking pA -> pB keeps land (> iso) on the left and sea on (+90deg = (-tz, tx)).
  for (let r = 0; r < rows; r++) {
    const z0 = r * step;
    const z1 = z0 + step;
    const ty = Math.min(tileH - 1, Math.floor(z0));
    const tileRowOff = ty * tileW;
    for (let c = 0; c < cols; c++) {
      const x0 = c * step;
      const tx = Math.min(tileW - 1, Math.floor(x0));
      if (!tileActive[tileRowOff + tx]) continue;

      const x1 = x0 + step;
      const hNW = getSample(c, r);
      const hNE = getSample(c + 1, r);
      const hSE = getSample(c + 1, r + 1);
      const hSW = getSample(c, r + 1);

      let mask = 0;
      if (hSW > iso) mask |= 1;
      if (hSE > iso) mask |= 2;
      if (hNE > iso) mask |= 4;
      if (hNW > iso) mask |= 8;
      if (mask === 0 || mask === 15) continue;

      const edgePt = (e: number): [number, number] => {
        switch (e) {
          case 0:
            return interpEdge(x0, z0, hNW, x1, z0, hNE);
          case 1:
            return interpEdge(x1, z0, hNE, x1, z1, hSE);
          case 2:
            return interpEdge(x0, z1, hSW, x1, z1, hSE);
          default:
            return interpEdge(x0, z0, hNW, x0, z1, hSW);
        }
      };

      const emit = (eA: number, eB: number): void => {
        pushSeg(c, r, eA, eB, edgePt(eA), edgePt(eB));
      };

      switch (mask) {
        case 1:
          emit(2, 3);
          break;
        case 2:
          emit(1, 2);
          break;
        case 3:
          emit(1, 3);
          break;
        case 4:
          emit(0, 1);
          break;
        case 5: {
          const hMid = (hNW + hNE + hSE + hSW) * 0.25;
          if (hMid > iso) {
            emit(0, 3);
            emit(2, 1);
          } else {
            emit(2, 3);
            emit(0, 1);
          }
          break;
        }
        case 6:
          emit(0, 2);
          break;
        case 7:
          emit(0, 3);
          break;
        case 8:
          emit(3, 0);
          break;
        case 9:
          emit(2, 0);
          break;
        case 10: {
          const hMid = (hNW + hNE + hSE + hSW) * 0.25;
          if (hMid > iso) {
            emit(3, 2);
            emit(1, 0);
          } else {
            emit(3, 0);
            emit(1, 2);
          }
          break;
        }
        case 11:
          emit(1, 0);
          break;
        case 12:
          emit(3, 1);
          break;
        case 13:
          emit(2, 1);
          break;
        case 14:
          emit(3, 2);
          break;
      }
    }
  }

  if (segments.length === 0) return [];

  const used = new Uint8Array(segments.length);
  const polylines: ShorePolyline[] = [];

  const traceChain = (startSegIdx: number): void => {
    const first = segments[startSegIdx]!;
    used[startSegIdx] = 1;
    const pts: Array<[number, number]> = [
      [first.ax, first.az],
      [first.bx, first.bz],
    ];
    let currEndKey = first.endKey;
    let closed = false;

    while (true) {
      if (currEndKey === first.startKey) {
        closed = true;
        break;
      }
      const candidates = byStart.get(currEndKey);
      if (!candidates) break;
      let nextIdx = -1;
      for (let i = 0; i < candidates.length; i++) {
        const ci = candidates[i]!;
        if (!used[ci]) {
          nextIdx = ci;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const seg = segments[nextIdx]!;
      const last = pts[pts.length - 1]!;
      if (Math.hypot(seg.bx - last[0], seg.bz - last[1]) > 1e-4) {
        pts.push([seg.bx, seg.bz]);
      }
      currEndKey = seg.endKey;
    }

    if (closed && pts.length > 2) {
      const head = pts[0]!;
      const tail = pts[pts.length - 1]!;
      if (Math.hypot(head[0] - tail[0], head[1] - tail[1]) < 1e-3) {
        pts.pop();
      }
    }

    if (pts.length >= (closed ? 4 : 2)) {
      polylines.push({ points: pts, closed });
    }
  };

  // First trace open chains starting at boundary vertices (no incoming edge)
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    const startKey = segments[i]!.startKey;
    if (!incomingCount.has(startKey)) {
      traceChain(i);
    }
  }
  // Then trace all remaining closed island/cove/islet loops
  for (let i = 0; i < segments.length; i++) {
    if (!used[i]) {
      traceChain(i);
    }
  }

  // Two gentle smoothing passes remove 45/90-degree grid staircasing while hugging shore contours
  for (let p = 0; p < polylines.length; p++) {
    const poly = polylines[p]!;
    const n = poly.points.length;
    if (n < 3) continue;
    let curr = poly.points;
    for (let pass = 0; pass < 2; pass++) {
      const next: Array<[number, number]> = new Array(n);
      for (let i = 0; i < n; i++) {
        if (!poly.closed && (i === 0 || i === n - 1)) {
          next[i] = [curr[i]![0], curr[i]![1]];
          continue;
        }
        const prevPt = curr[(i - 1 + n) % n]!;
        const selfPt = curr[i]!;
        const nextPt = curr[(i + 1) % n]!;
        next[i] = [
          prevPt[0] * 0.22 + selfPt[0] * 0.56 + nextPt[0] * 0.22,
          prevPt[1] * 0.22 + selfPt[1] * 0.56 + nextPt[1] * 0.22,
        ];
      }
      curr = next;
    }
    poly.points = curr;
  }

  return polylines;
}

/**
 * Builds a single-draw-call seamless chained coastal surf or ripple ribbon along the
 * extracted elevation contour, with mitered seaward normals, continuous arc-length UVs,
 * and per-vertex coastal exposure & wave phase attributes for organic asynchronous surf.
 */
export function buildChainedShoreContourMesh(
  mw: number,
  mh: number,
  seed: number,
  hGrid: Float32Array,
  fields: CoastalFields,
  sampleHeight: (gx: number, gy: number) => number,
  sampleExposure: (gx: number, gy: number) => number,
  smoothNoise2D: (x: number, y: number, seed: number) => number,
  opts: ShoreRibbonBuildOptions,
): { mesh: THREE.Mesh; texture: THREE.Texture | null; polylineCount: number } | null {
  const polylines = extractChainedShorePolylines(mw, mh, hGrid, sampleHeight, opts.iso, opts.heightMargin);
  if (polylines.length === 0) return null;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const phases: number[] = [];
  const exposures: number[] = [];
  const indices: number[] = [];
  let vertCount = 0;

  const eps = 0.25;
  const { windDirX, windDirZ } = fields;

  for (let pIdx = 0; pIdx < polylines.length; pIdx++) {
    const { points, closed } = polylines[pIdx]!;
    const n = points.length;
    if (n < 2) continue;

    // Precompute segment lengths and total arc length
    const segCount = closed ? n : n - 1;
    const segLens = new Float32Array(segCount);
    const segNormX = new Float32Array(segCount);
    const segNormZ = new Float32Array(segCount);
    let totalLen = 0;

    for (let i = 0; i < segCount; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % n]!;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      segLens[i] = len;
      totalLen += len;
      if (len > 1e-5) {
        // Seaward normal for directed segment a -> b: (-dz, dx) / len
        segNormX[i] = -dz / len;
        segNormZ[i] = dx / len;
      }
    }
    if (totalLen < 0.25) continue;

    // Snap closed-loop UV scale to an integer period so the ribbon texture has zero wrap seam
    const uPerUnit = closed
      ? Math.max(1, Math.round(totalLen * opts.uvScale)) / totalLen
      : opts.uvScale;

    const ringCount = closed ? n + 1 : n;
    const baseVert = vertCount;
    let distAccum = 0;

    for (let ri = 0; ri < ringCount; ri++) {
      const i = ri % n;
      const pt = points[i]!;
      const x = pt[0];
      const z = pt[1];
      if (ri > 0) {
        distAccum += segLens[(ri - 1) % segCount]!;
      }

      // Compute smooth mitered seaward normal from adjacent segments + local height gradient
      let n1x = 0;
      let n1z = 0;
      let n2x = 0;
      let n2z = 0;
      if (closed) {
        const prevSeg = (i - 1 + n) % n;
        n1x = segNormX[prevSeg]!;
        n1z = segNormZ[prevSeg]!;
        n2x = segNormX[i]!;
        n2z = segNormZ[i]!;
      } else if (i === 0) {
        n1x = n2x = segNormX[0]!;
        n1z = n2z = segNormZ[0]!;
      } else if (i === n - 1) {
        n1x = n2x = segNormX[segCount - 1]!;
        n1z = n2z = segNormZ[segCount - 1]!;
      } else {
        n1x = segNormX[i - 1]!;
        n1z = segNormZ[i - 1]!;
        n2x = segNormX[i]!;
        n2z = segNormZ[i]!;
      }

      let nx = n1x + n2x;
      let nz = n1z + n2z;
      const avgLen = Math.hypot(nx, nz);
      if (avgLen > 1e-4) {
        nx /= avgLen;
        nz /= avgLen;
      } else {
        nx = n2x;
        nz = n2z;
      }

      // Blend subtly with terrain downhill gradient for rock-solid outward alignment
      const gx = sampleHeight(x + eps, z) - sampleHeight(x - eps, z);
      const gz = sampleHeight(x, z + eps) - sampleHeight(x, z - eps);
      const gLen = Math.hypot(gx, gz);
      if (gLen > 1e-4) {
        const gnx = -gx / gLen;
        const gnz = -gz / gLen;
        if (gnx * nx + gnz * nz > 0) {
          nx = nx * 0.8 + gnx * 0.2;
          nz = nz * 0.8 + gnz * 0.2;
          const nl = Math.hypot(nx, nz) || 1;
          nx /= nl;
          nz /= nl;
        }
      }

      const cosHalf = Math.max(0.72, nx * n2x + nz * n2z);
      const miter = Math.min(1.36, 1 / cosHalf);

      const exposure = clamp01(sampleExposure(x, z));
      const surfNoise = smoothNoise2D(x * 0.21, z * 0.21, seed + opts.seedOffset);
      const breakNoise = smoothNoise2D(x * 0.11, z * 0.11, seed + opts.seedOffset + 97);

      // Exposed headlands get broader lively surf; sheltered coves get narrower delicate edging
      const extentFactor = clamp01(0.24 + exposure * 0.56 + (surfNoise - 0.35) * 0.45);
      const seaExtent = (opts.seaExtentMin + (opts.seaExtentMax - opts.seaExtentMin) * extentFactor) * miter;
      const landInset = opts.landInset * (0.78 + exposure * 0.34);

      // Spatially coherent traveling wave phase across coves and headlands
      const wavePhase =
        (x * windDirX + z * windDirZ) * 0.23 +
        smoothNoise2D(x * 0.085, z * 0.085, seed + opts.seedOffset + 37) * 4.5 +
        (surfNoise - 0.5) * 1.1;

      const shoreLuma = 0.8 + exposure * 0.12 + surfNoise * 0.08;
      const seaLuma = 0.72 + exposure * 0.12 + breakNoise * 0.14;

      const u = distAccum * uPerUnit;
      positions.push(
        x + nx * landInset,
        opts.yShore,
        z + nz * landInset,
        x + nx * seaExtent,
        opts.ySea,
        z + nz * seaExtent,
      );
      uvs.push(u, 0, u, 1);
      colors.push(
        shoreLuma,
        shoreLuma,
        shoreLuma,
        seaLuma * 0.93,
        seaLuma * 0.99,
        seaLuma,
      );
      phases.push(wavePhase, wavePhase);
      exposures.push(exposure, exposure);
      vertCount += 2;
    }

    for (let ri = 0; ri < ringCount - 1; ri++) {
      const v0 = baseVert + ri * 2;
      const v1 = v0 + 1;
      const v2 = v0 + 2;
      const v3 = v0 + 3;
      indices.push(v0, v1, v2, v2, v1, v3);
    }
  }

  if (vertCount === 0 || indices.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("aWavePhase", new THREE.Float32BufferAttribute(phases, 1));
  geo.setAttribute("aCoastExposure", new THREE.Float32BufferAttribute(exposures, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshBasicMaterial({
    map: opts.texture,
    color: opts.baseColor,
    vertexColors: true,
    transparent: true,
    opacity: opts.opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = opts.renderOrder;
  return { mesh, texture: opts.texture, polylineCount: polylines.length };
}

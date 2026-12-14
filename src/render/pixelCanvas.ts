/**
 * Pure-TypeScript integer pixel buffer for crisp 32-bit isometric pixel art.
 * Zero DOM dependencies so sprite baking is deterministic and unit-testable in Node.
 */

export type RGBA = readonly [number, number, number, number];

export function hexToRgba(hex: string, alpha = 255): RGBA {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b, alpha];
}

export class PixelBuffer {
  public readonly width: number;
  public readonly height: number;
  public readonly data: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  public px(x: number, y: number, color: RGBA): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    const idx = (iy * this.width + ix) * 4;
    const a = color[3];
    if (a === 255) {
      this.data[idx] = color[0];
      this.data[idx + 1] = color[1];
      this.data[idx + 2] = color[2];
      this.data[idx + 3] = 255;
      return;
    }
    if (a <= 0) return;

    const srcA = a / 255;
    const dstA = (this.data[idx + 3] ?? 0) / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 0) return;

    this.data[idx] = Math.round((color[0] * srcA + (this.data[idx] ?? 0) * dstA * (1 - srcA)) / outA);
    this.data[idx + 1] = Math.round(
      (color[1] * srcA + (this.data[idx + 1] ?? 0) * dstA * (1 - srcA)) / outA,
    );
    this.data[idx + 2] = Math.round(
      (color[2] * srcA + (this.data[idx + 2] ?? 0) * dstA * (1 - srcA)) / outA,
    );
    this.data[idx + 3] = Math.round(outA * 255);
  }

  public getAlpha(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.data[(y * this.width + x) * 4 + 3] ?? 0;
  }

  public rect(x: number, y: number, w: number, h: number, color: RGBA): void {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.px(x0 + dx, y0 + dy, color);
      }
    }
  }

  public line(x0: number, y0: number, x1: number, y1: number, color: RGBA): void {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      this.px(ix0, iy0, color);
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        ix0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        iy0 += sy;
      }
    }
  }

  public fillEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    colorFn: (x: number, y: number) => RGBA,
  ): void {
    const minX = Math.floor(cx - rx);
    const maxX = Math.ceil(cx + rx);
    const minY = Math.floor(cy - ry);
    const maxY = Math.ceil(cy + ry);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1) {
          this.px(x, y, colorFn(x, y));
        }
      }
    }
  }

  public fillPolygon(
    points: ReadonlyArray<readonly [number, number]>,
    colorFn: (x: number, y: number) => RGBA,
  ): void {
    if (points.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, py] of points) {
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const yStart = Math.floor(minY);
    const yEnd = Math.ceil(maxY);

    for (let y = yStart; y <= yEnd; y++) {
      const scanY = y + 0.5;
      const nodes: number[] = [];
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const pi = points[i]!;
        const pj = points[j]!;
        if ((pi[1] < scanY && pj[1] >= scanY) || (pj[1] < scanY && pi[1] >= scanY)) {
          const x = pi[0] + ((scanY - pi[1]) / (pj[1] - pi[1])) * (pj[0] - pi[0]);
          nodes.push(x);
        }
      }
      nodes.sort((a, b) => a - b);
      for (let i = 0; i < nodes.length - 1; i += 2) {
        const x0 = Math.ceil(nodes[i]! - 0.5);
        const x1 = Math.floor(nodes[i + 1]! - 0.5);
        for (let x = x0; x <= x1; x++) {
          this.px(x, y, colorFn(x, y));
        }
      }
    }
  }

  public fillIsoDiamond(
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    colorFn: (x: number, y: number) => RGBA,
  ): void {
    this.fillPolygon(
      [
        [cx, cy - hh],
        [cx + hw, cy],
        [cx, cy + hh],
        [cx - hw, cy],
      ],
      colorFn,
    );
  }

  /**
   * Draws an isometric 3D block with sunlit left wall, shaded right wall, and optional flat top.
   */
  public fillIsoBox(
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    height: number,
    leftFn: (x: number, y: number, relX: number, relY: number) => RGBA,
    rightFn: (x: number, y: number, relX: number, relY: number) => RGBA,
    topFn: ((x: number, y: number) => RGBA) | null,
    seamColor?: RGBA,
  ): void {
    // Left face (sunlit west/south-west) — relY follows the isometric wall slope
    this.fillPolygon(
      [
        [cx - hw, cy],
        [cx, cy + hh],
        [cx, cy + hh - height],
        [cx - hw, cy - height],
      ],
      (x, y) => {
        const relX = x - (cx - hw);
        const topEdgeY = cy - height + (relX / hw) * hh;
        return leftFn(x, y, relX, y - topEdgeY);
      },
    );

    // Right face (shaded east/south-east) — relY follows the isometric wall slope
    this.fillPolygon(
      [
        [cx, cy + hh],
        [cx + hw, cy],
        [cx + hw, cy - height],
        [cx, cy + hh - height],
      ],
      (x, y) => {
        const relX = x - cx;
        const topEdgeY = cy - height + ((hw - relX) / hw) * hh;
        return rightFn(x, y, relX, y - topEdgeY);
      },
    );

    if (topFn) {
      this.fillIsoDiamond(cx, cy - height, hw, hh, topFn);
    }

    if (seamColor) {
      // Crisp 1px architectural edges
      this.line(cx, cy + hh, cx, cy + hh - height, seamColor);
      this.line(cx - hw, cy, cx, cy + hh, seamColor);
      this.line(cx, cy + hh, cx + hw, cy, seamColor);
      this.line(cx - hw, cy, cx - hw, cy - height, seamColor);
      this.line(cx + hw, cy, cx + hw, cy - height, seamColor);
    }
  }

  /**
   * Draws a classic pitched isometric gabled roof (aligned along the NE-SW axis)
   * with textured shingle/thatch rows and a sunlit ridge line.
   */
  public fillGabledRoof(
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    wallHeight: number,
    ridgeHeight: number,
    slopeLeftFn: (x: number, y: number) => RGBA,
    slopeRightFn: (x: number, y: number) => RGBA,
    gableWallFn: (x: number, y: number) => RGBA,
    ridgeColor: RGBA,
    outlineColor: RGBA,
  ): void {
    const eaveY = cy - wallHeight;
    const ov = 2; // cozy roof overhang
    const ridgeTopX = cx - hw / 2;
    const ridgeTopY = eaveY - hh / 2 - ridgeHeight;
    const ridgeFrontX = cx + hw / 2;
    const ridgeFrontY = eaveY + hh / 2 - ridgeHeight;

    // Front gable triangle (facing south-east)
    this.fillPolygon(
      [
        [cx, eaveY + hh],
        [cx + hw, eaveY],
        [ridgeFrontX, ridgeFrontY],
      ],
      gableWallFn,
    );

    // Sunlit front-left roof slope
    this.fillPolygon(
      [
        [cx - hw - ov, eaveY + 1],
        [cx, eaveY + hh + 1],
        [ridgeFrontX + 1, ridgeFrontY],
        [ridgeTopX - 1, ridgeTopY],
      ],
      slopeLeftFn,
    );

    // Shaded back-right roof slope (visible peeking above ridge)
    this.fillPolygon(
      [
        [cx, eaveY - hh - 1],
        [cx + hw + ov, eaveY + 1],
        [ridgeFrontX + 1, ridgeFrontY],
        [ridgeTopX - 1, ridgeTopY],
      ],
      slopeRightFn,
    );

    // Roof outlines and sunlit ridge beam
    this.line(cx - hw - ov, eaveY + 1, cx, eaveY + hh + 1, outlineColor);
    this.line(cx, eaveY + hh + 1, ridgeFrontX + 1, ridgeFrontY, outlineColor);
    this.line(cx + hw + ov, eaveY + 1, ridgeFrontX + 1, ridgeFrontY, outlineColor);
    this.line(cx - hw - ov, eaveY + 1, ridgeTopX - 1, ridgeTopY, outlineColor);
    this.line(ridgeTopX - 1, ridgeTopY, ridgeFrontX + 1, ridgeFrontY, ridgeColor);
  }

  /**
   * Adds a crisp 1px dark-brown pixel-art contour around opaque pixels
   * (excluding soft semi-transparent ground shadows).
   */
  public applySilhouetteOutline(outlineColor: RGBA): void {
    const toOutline: Array<[number, number]> = [];
    for (let y = 1; y < this.height - 1; y++) {
      for (let x = 1; x < this.width - 1; x++) {
        if (this.getAlpha(x, y) >= 200) continue;
        const touchesOpaque =
          this.getAlpha(x - 1, y) >= 200 ||
          this.getAlpha(x + 1, y) >= 200 ||
          this.getAlpha(x, y - 1) >= 200 ||
          this.getAlpha(x, y + 1) >= 200;
        if (touchesOpaque) {
          toOutline.push([x, y]);
        }
      }
    }
    for (const [x, y] of toOutline) {
      this.px(x, y, outlineColor);
    }
  }

  public countOpaquePixels(): number {
    let count = 0;
    for (let i = 3; i < this.data.length; i += 4) {
      if ((this.data[i] ?? 0) >= 200) count++;
    }
    return count;
  }

  public toCanvas(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const img = ctx.createImageData(this.width, this.height);
      img.data.set(this.data);
      ctx.putImageData(img, 0, 0);
    }
    return canvas;
  }
}

export function hash2d(x: number, y: number, seed = 0): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) % 100;
}

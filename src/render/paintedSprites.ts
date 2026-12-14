import type { BuildingType, CitizenTier } from "../engine/types.ts";

/**
 * High-resolution (2x Retina) warm hand-painted isometric sprite baker (Style A).
 * Uses smooth anti-aliased brushwork, warm golden afternoon gradients,
 * fine sepia-umber ink contours (#452e1d), and soft contact shadows.
 */

export interface PaintedSprite {
  canvas: HTMLCanvasElement;
  /** Logical CSS width/height when blitted at 1x zoom (canvas is 2x backing resolution). */
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
}

export interface PaintedSpriteAtlas {
  trees: PaintedSprite[];
  buildings: Record<string, PaintedSprite>;
  cartEmpty: PaintedSprite;
  cartLoaded: PaintedSprite;
  traderShip: PaintedSprite;
  seagulls: PaintedSprite[];
}

const SCALE = 2; // 2x oversampled for crisp iPad Retina rendering
const INK = "#452e1d";

export function buildingSpriteKey(type: BuildingType, tier: CitizenTier = 1): string {
  return type === "house" ? `house_${tier}` : type;
}

function makeSprite(
  width: number,
  height: number,
  anchorX: number,
  anchorY: number,
  draw: (ctx: CanvasRenderingContext2D, cx: number, cy: number) => void,
): PaintedSprite {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * SCALE);
  canvas.height = Math.round(height * SCALE);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.scale(SCALE, SCALE);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    draw(ctx, anchorX, anchorY);
  }
  return { canvas, width, height, anchorX, anchorY };
}

export function createPaintedSpriteAtlas(): PaintedSpriteAtlas {
  return {
    trees: [0, 1, 2, 3].map((v) => paintTreeCluster(v)),
    buildings: {
      kontor: paintKontor(),
      house_1: paintHouseTier1(),
      house_2: paintHouseTier2(),
      house_3: paintHouseTier3(),
      woodcutter: paintWoodcutter(),
      fishery: paintFishery(),
      sheep_farm: paintSheepFarm(),
      weaver: paintWeaver(),
      market: paintMarket(),
      chapel: paintChapel(),
      fire_station: paintFireStation(),
      healer: paintHealer(),
    },
    cartEmpty: paintCart(false),
    cartLoaded: paintCart(true),
    traderShip: paintTraderShip(),
    seagulls: [paintSeagull(false), paintSeagull(true)],
  };
}

// --- Painterly Drawing Helpers ---

function drawContactShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha = 0.28,
): void {
  ctx.save();
  ctx.translate(cx + 3, cy + 3);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
  grad.addColorStop(0, `rgba(38, 42, 22, ${alpha})`);
  grad.addColorStop(0.7, `rgba(38, 42, 22, ${alpha * 0.55})`);
  grad.addColorStop(1, "rgba(38, 42, 22, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

interface HouseBoxOpts {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  wallH: number;
  plinthH?: number;
  leftTop: string;
  leftBot: string;
  rightTop: string;
  rightBot: string;
  fachwerk?: boolean;
}

function drawPaintedWalls(ctx: CanvasRenderingContext2D, o: HouseBoxOpts): void {
  const { cx, cy, hw, hh, wallH } = o;
  const plinthH = o.plinthH ?? 0;

  // Left sunlit wall
  const gLeft = ctx.createLinearGradient(cx - hw, cy - wallH, cx, cy + hh);
  gLeft.addColorStop(0, o.leftTop);
  gLeft.addColorStop(1, o.leftBot);
  ctx.fillStyle = gLeft;
  ctx.beginPath();
  ctx.moveTo(cx - hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx, cy + hh - wallH);
  ctx.lineTo(cx - hw, cy - wallH);
  ctx.closePath();
  ctx.fill();

  // Right shaded wall
  const gRight = ctx.createLinearGradient(cx, cy - wallH, cx + hw, cy + hh);
  gRight.addColorStop(0, o.rightTop);
  gRight.addColorStop(1, o.rightBot);
  ctx.fillStyle = gRight;
  ctx.beginPath();
  ctx.moveTo(cx, cy + hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx + hw, cy - wallH);
  ctx.lineTo(cx, cy + hh - wallH);
  ctx.closePath();
  ctx.fill();

  // Stone foundation plinth
  if (plinthH > 0) {
    ctx.fillStyle = "#b8ae99";
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx, cy + hh - plinthH);
    ctx.lineTo(cx - hw, cy - plinthH);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#988e7b";
    ctx.beginPath();
    ctx.moveTo(cx, cy + hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx + hw, cy - plinthH);
    ctx.lineTo(cx, cy + hh - plinthH);
    ctx.closePath();
    ctx.fill();

    // Subtle masonry stone lines
    ctx.strokeStyle = "rgba(70, 56, 40, 0.35)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy - plinthH);
    ctx.lineTo(cx, cy + hh - plinthH);
    ctx.lineTo(cx + hw, cy - plinthH);
    ctx.stroke();
  }

  // Classic European half-timbering (Fachwerk) following true isometric slopes
  if (o.fachwerk) {
    const beamTop = wallH;
    const beamBot = plinthH;
    const beamMid = (beamTop + beamBot) / 2;

    ctx.strokeStyle = "#624126";
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    // Horizontal cross-beam following isometric wall slope
    ctx.moveTo(cx - hw, cy - beamMid);
    ctx.lineTo(cx, cy + hh - beamMid);
    ctx.lineTo(cx + hw, cy - beamMid);

    // Center vertical posts
    ctx.moveTo(cx - hw * 0.5, cy + hh * 0.5 - beamBot);
    ctx.lineTo(cx - hw * 0.5, cy + hh * 0.5 - beamTop);
    ctx.moveTo(cx + hw * 0.5, cy + hh * 0.5 - beamBot);
    ctx.lineTo(cx + hw * 0.5, cy + hh * 0.5 - beamTop);

    // Diagonal Fachwerk braces on upper panels
    ctx.moveTo(cx - hw, cy - beamMid);
    ctx.lineTo(cx - hw * 0.5, cy + hh * 0.5 - beamTop);
    ctx.moveTo(cx, cy + hh - beamMid);
    ctx.lineTo(cx + hw * 0.5, cy + hh * 0.5 - beamTop);
    ctx.stroke();
  }

  // Warm sepia ink wall contours
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(cx - hw, cy - wallH);
  ctx.lineTo(cx - hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx + hw, cy - wallH);
  ctx.moveTo(cx, cy + hh);
  ctx.lineTo(cx, cy + hh - wallH);
  ctx.stroke();
}

interface GabledRoofOpts {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  wallH: number;
  ridgeH: number;
  frontTop: string;
  frontBot: string;
  backTop: string;
  backBot: string;
  gableColor: string;
  ridgeColor: string;
  tileRows?: number;
  overhang?: number;
}

function drawPaintedGabledRoof(ctx: CanvasRenderingContext2D, o: GabledRoofOpts): void {
  const { cx, cy, hw, hh, wallH, ridgeH } = o;
  const ov = o.overhang ?? 3;
  const eaveY = cy - wallH;
  const rBackX = cx - hw * 0.5;
  const rBackY = eaveY - hh * 0.5 - ridgeH;
  const rFrontX = cx + hw * 0.5;
  const rFrontY = eaveY + hh * 0.5 - ridgeH;

  // Shaded back-right slope peeking over ridge
  const gBack = ctx.createLinearGradient(rBackX, rBackY, cx + hw, eaveY);
  gBack.addColorStop(0, o.backTop);
  gBack.addColorStop(1, o.backBot);
  ctx.fillStyle = gBack;
  ctx.beginPath();
  ctx.moveTo(cx, eaveY - hh - 1.5);
  ctx.lineTo(cx + hw + ov, eaveY + 1.5);
  ctx.lineTo(rFrontX + 1.5, rFrontY);
  ctx.lineTo(rBackX - 1.5, rBackY);
  ctx.closePath();
  ctx.fill();

  // Front gable triangle (facing south-east) with timber gable truss
  ctx.fillStyle = o.gableColor;
  ctx.beginPath();
  ctx.moveTo(cx, eaveY + hh);
  ctx.lineTo(cx + hw, eaveY);
  ctx.lineTo(rFrontX, rFrontY);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "#624126";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx + hw * 0.5, eaveY + hh * 0.5);
  ctx.lineTo(rFrontX, rFrontY);
  ctx.moveTo(cx + hw * 0.25, eaveY + hh * 0.75 - ridgeH * 0.45);
  ctx.lineTo(cx + hw * 0.75, eaveY + hh * 0.25 - ridgeH * 0.45);
  ctx.stroke();

  // Sunlit front-left roof slope (main visible roof plane)
  const gFront = ctx.createLinearGradient(rBackX, rBackY, cx - hw, eaveY + hh);
  gFront.addColorStop(0, o.frontTop);
  gFront.addColorStop(1, o.frontBot);
  ctx.fillStyle = gFront;
  ctx.beginPath();
  ctx.moveTo(cx - hw - ov, eaveY + 1.5);
  ctx.lineTo(cx, eaveY + hh + 1.5);
  ctx.lineTo(rFrontX + 1.5, rFrontY);
  ctx.lineTo(rBackX - 1.5, rBackY);
  ctx.closePath();
  ctx.fill();

  // Painterly curved tile / shingle horizontal rows
  const rows = o.tileRows ?? 4;
  ctx.strokeStyle = "rgba(74, 34, 18, 0.26)";
  ctx.lineWidth = 0.9;
  for (let i = 1; i < rows; i++) {
    const t = i / rows;
    const lx = rBackX - 1.5 + (cx - hw - ov - (rBackX - 1.5)) * t;
    const ly = rBackY + (eaveY + 1.5 - rBackY) * t;
    const rx = rFrontX + 1.5 + (cx - (rFrontX + 1.5)) * t;
    const ry = rFrontY + (eaveY + hh + 1.5 - rFrontY) * t;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(rx, ry);
    ctx.stroke();
  }

  // Sunlit ridge tile highlight
  ctx.strokeStyle = o.ridgeColor;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(rBackX - 1, rBackY);
  ctx.lineTo(rFrontX + 1, rFrontY);
  ctx.stroke();

  // Sepia ink roof silhouette outline
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(cx - hw - ov, eaveY + 1.5);
  ctx.lineTo(cx, eaveY + hh + 1.5);
  ctx.lineTo(rFrontX + 1.5, rFrontY);
  ctx.lineTo(cx + hw + ov, eaveY + 1.5);
  ctx.moveTo(cx - hw - ov, eaveY + 1.5);
  ctx.lineTo(rBackX - 1.5, rBackY);
  ctx.lineTo(rFrontX + 1.5, rFrontY);
  ctx.stroke();
}

function drawWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  lit = false,
): void {
  ctx.fillStyle = lit ? "#f8d474" : "#4a3c32";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "#5c3d24";
  ctx.lineWidth = 0.9;
  ctx.strokeRect(x, y, w, h);
  if (lit) {
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w / 2, y + h);
    ctx.moveTo(x, y + h / 2);
    ctx.lineTo(x + w, y + h / 2);
    ctx.stroke();
  }
}

function drawChimney(ctx: CanvasRenderingContext2D, x: number, y: number, h: number): void {
  ctx.fillStyle = "#c8bead";
  ctx.fillRect(x - 2.5, y - h, 5, h);
  ctx.fillStyle = "#9c9180";
  ctx.fillRect(x, y - h, 2.5, h);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 2.5, y - h, 5, h);
  ctx.fillStyle = "#7a533b";
  ctx.fillRect(x - 3.2, y - h - 1.5, 6.4, 2);
}

// --- Tree Clusters (Lush Painterly Pines & Sunlit Oaks) ---

function paintPine(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  drawContactShadow(ctx, x, y + 1, 11 * scale, 5.5 * scale, 0.25);

  // Textured warm bark trunk
  ctx.fillStyle = "#69452a";
  ctx.fillRect(x - 2 * scale, y - 9 * scale, 4 * scale, 10 * scale);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.strokeRect(x - 2 * scale, y - 9 * scale, 4 * scale, 10 * scale);

  // Layered painterly spruce boughs (bottom dark -> top golden-green sunlit)
  const layers = [
    { dy: 7, w: 12.5, h: 12, c1: "#3c7639", c2: "#264f2a" },
    { dy: 14, w: 10.2, h: 11, c1: "#4d8d44", c2: "#2f6132" },
    { dy: 21, w: 7.5, h: 10, c1: "#68a84f", c2: "#3c773a" },
  ];

  for (const l of layers) {
    const ty = y - l.dy * scale;
    const lw = l.w * scale;
    const lh = l.h * scale;
    const grad = ctx.createLinearGradient(x - lw, ty - lh, x + lw, ty);
    grad.addColorStop(0, l.c1);
    grad.addColorStop(1, l.c2);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x, ty - lh);
    ctx.quadraticCurveTo(x - lw * 0.65, ty - lh * 0.3, x - lw, ty);
    ctx.quadraticCurveTo(x, ty + 3 * scale, x + lw, ty);
    ctx.quadraticCurveTo(x + lw * 0.65, ty - lh * 0.3, x, ty - lh);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#2b4623";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function paintOak(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  drawContactShadow(ctx, x, y + 1, 13 * scale, 6.5 * scale, 0.26);

  // Trunk & roots
  ctx.fillStyle = "#6c482b";
  ctx.beginPath();
  ctx.moveTo(x - 2.4 * scale, y - 12 * scale);
  ctx.lineTo(x - 3.6 * scale, y + 1);
  ctx.lineTo(x + 3.6 * scale, y + 1);
  ctx.lineTo(x + 2.4 * scale, y - 12 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Painterly multi-puff rounded oak crown with warm sunlit upper-left highlight
  const puffs = [
    { ox: 4, oy: -16, r: 9.5, c1: "#4d863c", c2: "#2e5c2b" },
    { ox: -5, oy: -17, r: 9.2, c1: "#6aa44a", c2: "#3d7434" },
    { ox: 0, oy: -22, r: 10.5, c1: "#8bc058", c2: "#4b853c" },
    { ox: -3, oy: -25, r: 6.2, c1: "#a9d468", c2: "#73ae4e" },
  ];

  for (const p of puffs) {
    const px = x + p.ox * scale;
    const py = y + p.oy * scale;
    const r = p.r * scale;
    const g = ctx.createRadialGradient(px - r * 0.35, py - r * 0.35, r * 0.1, px, py, r);
    g.addColorStop(0, p.c1);
    g.addColorStop(1, p.c2);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(42, 68, 30, 0.55)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function paintTreeCluster(variant: number): PaintedSprite {
  return makeSprite(96, 86, 48, 62, (ctx, cx, cy) => {
    if (variant === 0) {
      paintPine(ctx, cx - 15, cy - 5, 0.92);
      paintOak(ctx, cx + 12, cy - 3, 0.95);
      paintPine(ctx, cx + 1, cy + 7, 1.04);
    } else if (variant === 1) {
      paintOak(ctx, cx - 12, cy - 4, 0.98);
      paintPine(ctx, cx + 14, cy - 2, 0.9);
      paintOak(ctx, cx + 2, cy + 7, 0.92);
    } else if (variant === 2) {
      paintPine(ctx, cx - 14, cy - 2, 0.88);
      paintPine(ctx, cx + 12, cy - 5, 0.96);
      paintPine(ctx, cx - 1, cy + 8, 1.06);
    } else {
      paintOak(ctx, cx - 14, cy - 3, 0.9);
      paintOak(ctx, cx + 13, cy - 4, 0.94);
      paintPine(ctx, cx + 1, cy + 7, 0.96);
    }
  });
}

// --- Building Sprites (Warm Style A Hand-Painted European Architecture) ---

function paintKontor(): PaintedSprite {
  return makeSprite(118, 108, 59, 76, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 8, 44, 21, 0.32);

    // Dressed stone harbor quay extending into the water
    const qhw = 38;
    const qhh = 19;
    const qh = 9;
    // Quay top stone slab
    ctx.fillStyle = "#cfc7b4";
    ctx.beginPath();
    ctx.moveTo(cx, cy + 6 - qhh - qh);
    ctx.lineTo(cx + qhw, cy + 6 - qh);
    ctx.lineTo(cx, cy + 6 + qhh - qh);
    ctx.lineTo(cx - qhw, cy + 6 - qh);
    ctx.closePath();
    ctx.fill();
    // Quay walls
    ctx.fillStyle = "#b5ac98";
    ctx.beginPath();
    ctx.moveTo(cx - qhw, cy + 6 - qh);
    ctx.lineTo(cx, cy + 6 + qhh - qh);
    ctx.lineTo(cx, cy + 6 + qhh);
    ctx.lineTo(cx - qhw, cy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#948a78";
    ctx.beginPath();
    ctx.moveTo(cx, cy + 6 + qhh - qh);
    ctx.lineTo(cx + qhw, cy + 6 - qh);
    ctx.lineTo(cx + qhw, cy + 6);
    ctx.lineTo(cx, cy + 6 + qhh);
    ctx.closePath();
    ctx.fill();
    // Cut stone masonry lines & steps
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - qhw, cy + 6 - qh);
    ctx.lineTo(cx, cy + 6 + qhh - qh);
    ctx.lineTo(cx + qhw, cy + 6 - qh);
    ctx.lineTo(cx, cy + 6 - qhh - qh);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - qhw, cy + 6 - qh);
    ctx.lineTo(cx - qhw, cy + 6);
    ctx.lineTo(cx, cy + 6 + qhh);
    ctx.lineTo(cx + qhw, cy + 6);
    ctx.lineTo(cx + qhw, cy + 6 - qh);
    ctx.moveTo(cx, cy + 6 + qhh - qh);
    ctx.lineTo(cx, cy + 6 + qhh);
    ctx.stroke();

    // Main stone-base & oak-timbered Kontor warehouse
    drawPaintedWalls(ctx, {
      cx: cx - 5,
      cy: cy - 3,
      hw: 24,
      hh: 12,
      wallH: 22,
      plinthH: 9,
      leftTop: "#c9a06c",
      leftBot: "#ad814f",
      rightTop: "#a47a4b",
      rightBot: "#855e36",
      fachwerk: true,
    });

    // Arched stone warehouse entrance
    ctx.fillStyle = "#3f2e22";
    ctx.beginPath();
    ctx.arc(cx + 7, cy + 1, 5, Math.PI, 0);
    ctx.lineTo(cx + 12, cy + 5);
    ctx.lineTo(cx + 2, cy + 5);
    ctx.closePath();
    ctx.fill();

    // Rich shingled roof with cargo hoist dormer
    drawPaintedGabledRoof(ctx, {
      cx: cx - 5,
      cy: cy - 3,
      hw: 24,
      hh: 12,
      wallH: 22,
      ridgeH: 16,
      frontTop: "#a3683b",
      frontBot: "#7a4724",
      backTop: "#7d4a26",
      backBot: "#5c3419",
      gableColor: "#c49b66",
      ridgeColor: "#d6a46d",
      tileRows: 5,
      overhang: 3.5,
    });

    // Wooden harbor crane on stone quay
    ctx.strokeStyle = "#5c3b20";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 24, cy + 5);
    ctx.lineTo(cx - 24, cy - 16);
    ctx.lineTo(cx - 34, cy - 10);
    ctx.stroke();
    ctx.strokeStyle = "#d9c6a3";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 33, cy - 10);
    ctx.lineTo(cx - 33, cy + 2);
    ctx.stroke();

    // Stacked crates, sacks & barrels on pier
    ctx.fillStyle = "#c99552";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.fillRect(cx - 17, cy + 3, 8, 7);
    ctx.strokeRect(cx - 17, cy + 3, 8, 7);
    ctx.fillStyle = "#b57d3c";
    ctx.fillRect(cx - 8, cy + 6, 7, 6);
    ctx.strokeRect(cx - 8, cy + 6, 7, 6);
    ctx.fillStyle = "#dfcca4";
    ctx.beginPath();
    ctx.ellipse(cx + 18, cy + 2, 4, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Golden harbor banner
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 37);
    ctx.lineTo(cx - 5, cy - 50);
    ctx.stroke();
    ctx.fillStyle = "#ebb948";
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 50);
    ctx.quadraticCurveTo(cx + 3, cy - 48, cx + 10, cy - 46);
    ctx.quadraticCurveTo(cx + 3, cy - 43, cx - 5, cy - 42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
}

function paintHouseTier1(): PaintedSprite {
  return makeSprite(96, 86, 48, 62, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 3, 27, 13, 0.27);

    // Small fenced kitchen garden patch beside cottage
    ctx.fillStyle = "#91724c";
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy + 2);
    ctx.lineTo(cx - 4, cy + 7);
    ctx.lineTo(cx - 14, cy + 12);
    ctx.lineTo(cx - 24, cy + 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#7a5834";
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = "#6ca346";
    ctx.beginPath();
    ctx.arc(cx - 16, cy + 6, 2.3, 0, Math.PI * 2);
    ctx.arc(cx - 11, cy + 8, 2.2, 0, Math.PI * 2);
    ctx.fill();

    drawPaintedWalls(ctx, {
      cx: cx + 3,
      cy: cy + 1,
      hw: 17,
      hh: 8.5,
      wallH: 13,
      plinthH: 3.5,
      leftTop: "#f5ebd4",
      leftBot: "#e3d3b1",
      rightTop: "#dfd0b0",
      rightBot: "#cbb995",
      fachwerk: true,
    });

    drawWindow(ctx, cx - 6, cy - 5, 4, 4.5, false);
    drawWindow(ctx, cx + 9, cy - 5, 4, 4.5, true);

    drawPaintedGabledRoof(ctx, {
      cx: cx + 3,
      cy: cy + 1,
      hw: 17,
      hh: 8.5,
      wallH: 13,
      ridgeH: 12,
      frontTop: "#d99d52",
      frontBot: "#b07634",
      backTop: "#aa7234",
      backBot: "#855422",
      gableColor: "#e8dac0",
      ridgeColor: "#ebd08b",
      tileRows: 4,
    });

    drawChimney(ctx, cx - 2, cy - 21, 8);
  });
}

function paintHouseTier2(): PaintedSprite {
  return makeSprite(98, 92, 49, 66, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 4, 30, 15, 0.29);

    drawPaintedWalls(ctx, {
      cx,
      cy: cy + 2,
      hw: 21,
      hh: 10.5,
      wallH: 19,
      plinthH: 5.5,
      leftTop: "#f7efdb",
      leftBot: "#e6d8b9",
      rightTop: "#e3d4b5",
      rightBot: "#cebe9d",
      fachwerk: true,
    });

    // Warm sunlit windows & red flower boxes
    drawWindow(ctx, cx - 13, cy - 10, 4.5, 5, true);
    ctx.fillStyle = "#c94c38";
    ctx.fillRect(cx - 13.5, cy - 5, 5.5, 1.8);
    drawWindow(ctx, cx + 8, cy - 10, 4.5, 5, true);
    drawWindow(ctx, cx + 14, cy - 13, 4, 4.5, false);

    drawPaintedGabledRoof(ctx, {
      cx,
      cy: cy + 2,
      hw: 21,
      hh: 10.5,
      wallH: 19,
      ridgeH: 14,
      frontTop: "#d66840",
      frontBot: "#aa4424",
      backTop: "#a44224",
      backBot: "#7d2e17",
      gableColor: "#ebdec2",
      ridgeColor: "#ebaa7a",
      tileRows: 5,
    });

    drawChimney(ctx, cx + 5, cy - 29, 9);
  });
}

function paintHouseTier3(): PaintedSprite {
  return makeSprite(104, 106, 52, 76, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 4, 33, 16, 0.31);

    drawPaintedWalls(ctx, {
      cx,
      cy: cy + 2,
      hw: 23,
      hh: 11.5,
      wallH: 27,
      plinthH: 8,
      leftTop: "#faf3e3",
      leftBot: "#eae0c7",
      rightTop: "#e8dcc0",
      rightBot: "#d2c3a3",
      fachwerk: true,
    });

    // Double rows of golden mullioned merchant windows & arched stone door
    drawWindow(ctx, cx - 15, cy - 18, 5, 6, true);
    drawWindow(ctx, cx - 7, cy - 14, 5, 6, true);
    drawWindow(ctx, cx + 6, cy - 15, 5, 6, true);
    drawWindow(ctx, cx + 14, cy - 19, 5, 6, true);
    ctx.fillStyle = "#52351e";
    ctx.beginPath();
    ctx.arc(cx - 10, cy - 3, 3.2, Math.PI, 0);
    ctx.lineTo(cx - 6.8, cy + 3);
    ctx.lineTo(cx - 13.2, cy + 3);
    ctx.closePath();
    ctx.fill();

    drawPaintedGabledRoof(ctx, {
      cx,
      cy: cy + 2,
      hw: 23,
      hh: 11.5,
      wallH: 27,
      ridgeH: 17,
      frontTop: "#c84c34",
      frontBot: "#932f1e",
      backTop: "#912f1f",
      backBot: "#6b2014",
      gableColor: "#f0e5cd",
      ridgeColor: "#eab874",
      tileRows: 6,
      overhang: 3.5,
    });

    // Charming rooftop dormer window
    ctx.fillStyle = "#f4ebd5";
    ctx.fillRect(cx - 9, cy - 34, 7, 7);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 9, cy - 34, 7, 7);
    drawWindow(ctx, cx - 7.5, cy - 32.5, 4, 4, true);
    ctx.fillStyle = "#b03d27";
    ctx.beginPath();
    ctx.moveTo(cx - 10.5, cy - 34);
    ctx.lineTo(cx - 5.5, cy - 39);
    ctx.lineTo(cx - 0.5, cy - 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    drawChimney(ctx, cx + 6, cy - 41, 10);
  });
}

function paintWoodcutter(): PaintedSprite {
  return makeSprite(98, 86, 49, 62, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 3, 28, 14, 0.27);

    // Rustic timber log cabin
    drawPaintedWalls(ctx, {
      cx: cx - 5,
      cy: cy + 1,
      hw: 17,
      hh: 8.5,
      wallH: 14,
      leftTop: "#b88450",
      leftBot: "#916236",
      rightTop: "#8e5f34",
      rightBot: "#6e4724",
      fachwerk: false,
    });

    // Horizontal log striations
    ctx.strokeStyle = "rgba(62, 36, 18, 0.35)";
    ctx.lineWidth = 1;
    for (let h = 3; h < 13; h += 3.2) {
      ctx.beginPath();
      ctx.moveTo(cx - 22, cy + 1 - h);
      ctx.lineTo(cx - 5, cy + 9.5 - h);
      ctx.lineTo(cx + 12, cy + 1 - h);
      ctx.stroke();
    }

    drawPaintedGabledRoof(ctx, {
      cx: cx - 5,
      cy: cy + 1,
      hw: 17,
      hh: 8.5,
      wallH: 14,
      ridgeH: 11,
      frontTop: "#9c7448",
      frontBot: "#725230",
      backTop: "#70502f",
      backBot: "#52391f",
      gableColor: "#a87948",
      ridgeColor: "#c9a270",
      tileRows: 4,
    });

    // Stacked cut timber logs & chopping block
    const drawLog = (lx: number, ly: number): void => {
      ctx.fillStyle = "#8a5a32";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(lx + 4, ly - 1.5, 6, 2.6, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#e3c594";
      ctx.beginPath();
      ctx.arc(lx, ly, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    drawLog(cx + 12, cy + 5);
    drawLog(cx + 17, cy + 7);
    drawLog(cx + 14.5, cy + 2);
  });
}

function paintFishery(): PaintedSprite {
  return makeSprite(106, 90, 53, 62, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx + 3, cy + 7, 34, 16, 0.28);

    // Timber jetty planks on pilings
    ctx.fillStyle = "#c29460";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + 4, cy - 6);
    ctx.lineTo(cx + 30, cy + 7);
    ctx.lineTo(cx + 4, cy + 20);
    ctx.lineTo(cx - 22, cy + 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Wooden pilings
    ctx.fillStyle = "#6d4827";
    for (const [px, py] of [
      [cx - 18, cy + 9],
      [cx + 4, cy + 19],
      [cx + 26, cy + 9],
    ]) {
      ctx.fillRect(px! - 2, py!, 4, 8);
      ctx.strokeRect(px! - 2, py!, 4, 8);
    }

    // Weathered fisherman's hut
    drawPaintedWalls(ctx, {
      cx: cx - 5,
      cy: cy + 1,
      hw: 15,
      hh: 7.5,
      wallH: 13,
      leftTop: "#cfa573",
      leftBot: "#ad8253",
      rightTop: "#a47a4c",
      rightBot: "#825d36",
    });

    drawPaintedGabledRoof(ctx, {
      cx: cx - 5,
      cy: cy + 1,
      hw: 15,
      hh: 7.5,
      wallH: 13,
      ridgeH: 10,
      frontTop: "#d1ab62",
      frontBot: "#a47e3c",
      backTop: "#967236",
      backBot: "#735424",
      gableColor: "#b88d5d",
      ridgeColor: "#e6ca86",
      tileRows: 4,
    });

    // Moored wooden rowboat beside the pier
    ctx.save();
    ctx.translate(cx + 20, cy + 17);
    ctx.rotate(-0.35);
    ctx.fillStyle = "#8a5a30";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 11, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#b58352";
    ctx.beginPath();
    ctx.ellipse(0, -0.8, 8.5, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
}

function paintSheepFarm(): PaintedSprite {
  return makeSprite(104, 90, 52, 62, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 4, 33, 16, 0.24);

    // Subtle sunlit pasture grass base
    ctx.fillStyle = "rgba(138, 178, 76, 0.65)";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 16);
    ctx.lineTo(cx + 32, cy);
    ctx.lineTo(cx, cy + 16);
    ctx.lineTo(cx - 32, cy);
    ctx.closePath();
    ctx.fill();

    const drawRail = (x1: number, y1: number, x2: number, y2: number): void => {
      ctx.strokeStyle = "#7a522e";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x1, y1 - 2);
      ctx.lineTo(x2, y2 - 2);
      ctx.moveTo(x1, y1 - 5.5);
      ctx.lineTo(x2, y2 - 5.5);
      ctx.stroke();
      for (let i = 0; i <= 4; i++) {
        const px = x1 + ((x2 - x1) * i) / 4;
        const py = y1 + ((y2 - y1) * i) / 4;
        ctx.fillStyle = "#5c3b1e";
        ctx.fillRect(px - 1, py - 7, 2.2, 7.5);
      }
    };

    // Back paddock rails
    drawRail(cx - 30, cy, cx, cy - 15);
    drawRail(cx, cy - 15, cx + 30, cy);

    // Cozy barn at rear-left corner
    drawPaintedWalls(ctx, {
      cx: cx - 10,
      cy: cy - 6,
      hw: 13,
      hh: 6.5,
      wallH: 12,
      leftTop: "#efe2c6",
      leftBot: "#d9c8a6",
      rightTop: "#d4c3a2",
      rightBot: "#bcae8e",
      fachwerk: true,
    });
    drawPaintedGabledRoof(ctx, {
      cx: cx - 10,
      cy: cy - 6,
      hw: 13,
      hh: 6.5,
      wallH: 12,
      ridgeH: 8.5,
      frontTop: "#cb5f3b",
      frontBot: "#9d3e21",
      backTop: "#963b20",
      backBot: "#732914",
      gableColor: "#e3d3b4",
      ridgeColor: "#e6a374",
      tileRows: 3,
    });

    // Three shaded fluffy white grazing sheep
    const sheepList = [
      [cx + 8, cy - 1],
      [cx - 3, cy + 6],
      [cx + 13, cy + 5],
    ] as const;
    for (const [sx, sy] of sheepList) {
      drawContactShadow(ctx, sx, sy + 2, 5.5, 2.6, 0.25);
      ctx.fillStyle = "#f9f5eb";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 5, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#45392f";
      ctx.beginPath();
      ctx.arc(sx + 4.2, sy - 0.8, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Front paddock rails
    drawRail(cx - 30, cy, cx, cy + 15);
    drawRail(cx, cy + 15, cx + 30, cy);
  });
}

function paintWeaver(): PaintedSprite {
  return makeSprite(102, 92, 51, 66, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 3, 30, 15, 0.29);

    drawPaintedWalls(ctx, {
      cx: cx - 3,
      cy: cy + 1,
      hw: 20,
      hh: 10,
      wallH: 17,
      plinthH: 4,
      leftTop: "#f5ebd5",
      leftBot: "#e3d4b4",
      rightTop: "#dfd0b0",
      rightBot: "#cbb997",
      fachwerk: true,
    });
    drawWindow(ctx, cx - 13, cy - 8, 5, 5, true);

    drawPaintedGabledRoof(ctx, {
      cx: cx - 3,
      cy: cy + 1,
      hw: 20,
      hh: 10,
      wallH: 17,
      ridgeH: 13,
      frontTop: "#6d849c",
      frontBot: "#4b5f75",
      backTop: "#495c70",
      backBot: "#354454",
      gableColor: "#e6d8bc",
      ridgeColor: "#9eb4c9",
      tileRows: 5,
    });

    // Dyed crimson & marigold cloth draped over wooden drying racks
    ctx.strokeStyle = "#5c3b1e";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + 19, cy + 8);
    ctx.lineTo(cx + 19, cy - 6);
    ctx.lineTo(cx + 28, cy - 2);
    ctx.lineTo(cx + 28, cy + 11);
    ctx.stroke();

    ctx.fillStyle = "#cc4635";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.fillRect(cx + 20, cy - 4, 4, 9);
    ctx.strokeRect(cx + 20, cy - 4, 4, 9);
    ctx.fillStyle = "#ebb946";
    ctx.fillRect(cx + 24, cy - 2, 4, 9);
    ctx.strokeRect(cx + 24, cy - 2, 4, 9);
  });
}

function paintMarket(): PaintedSprite {
  return makeSprite(108, 92, 54, 64, (ctx, cx, cy) => {
    // Warm sunlit cobblestone plaza diamond
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 38);
    grad.addColorStop(0, "#ddd2bc");
    grad.addColorStop(1, "#bfb298");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 19);
    ctx.lineTo(cx + 38, cy);
    ctx.lineTo(cx, cy + 19);
    ctx.lineTo(cx - 38, cy);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#91846b";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Subtle cobble stones
    ctx.fillStyle = "rgba(112, 98, 76, 0.25)";
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.ellipse(cx + i * 8, cy + (i % 2) * 4, 3, 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const drawStall = (sx: number, sy: number, stripe: string): void => {
      drawContactShadow(ctx, sx, sy + 2, 11, 5, 0.24);
      ctx.fillStyle = "#8a5f37";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.fillRect(sx - 8, sy - 7, 16, 7);
      ctx.strokeRect(sx - 8, sy - 7, 16, 7);

      // Striped canvas awning
      ctx.beginPath();
      ctx.moveTo(sx - 11, sy - 7);
      ctx.lineTo(sx + 11, sy - 7);
      ctx.lineTo(sx + 8, sy - 15);
      ctx.lineTo(sx - 8, sy - 15);
      ctx.closePath();
      ctx.fillStyle = "#faf3e0";
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = stripe;
      for (let rx = sx - 10; rx <= sx + 10; rx += 6) {
        ctx.fillRect(rx, sy - 16, 3, 10);
      }
      ctx.restore();
      ctx.stroke();
    };

    drawStall(cx - 15, cy - 2, "#c84c35");
    drawStall(cx + 15, cy - 3, "#d69a34");
    drawStall(cx + 12, cy + 10, "#3b6e9c");

    // Stone village well with timber canopy in center
    drawContactShadow(ctx, cx - 2, cy + 7, 8, 4, 0.26);
    ctx.fillStyle = "#a89f8d";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(cx - 2, cy + 5, 7, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#488fa6";
    ctx.beginPath();
    ctx.ellipse(cx - 2, cy + 4.2, 4.5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#5c3b1e";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy + 4);
    ctx.lineTo(cx - 7, cy - 6);
    ctx.moveTo(cx + 3, cy + 4);
    ctx.lineTo(cx + 3, cy - 6);
    ctx.stroke();
    ctx.fillStyle = "#b85035";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - 5);
    ctx.lineTo(cx - 2, cy - 11);
    ctx.lineTo(cx + 6, cy - 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
}

function paintChapel(): PaintedSprite {
  return makeSprite(106, 112, 53, 80, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 4, 32, 16, 0.3);

    // Pale limestone nave
    drawPaintedWalls(ctx, {
      cx: cx + 5,
      cy: cy + 2,
      hw: 20,
      hh: 10,
      wallH: 18,
      plinthH: 4,
      leftTop: "#efe9dc",
      leftBot: "#dad2c0",
      rightTop: "#d6cebc",
      rightBot: "#bfb6a3",
    });

    // Arched stained-glass window
    ctx.fillStyle = "#4576a8";
    ctx.beginPath();
    ctx.arc(cx + 14, cy - 8, 2.5, Math.PI, 0);
    ctx.lineTo(cx + 16.5, cy - 2);
    ctx.lineTo(cx + 11.5, cy - 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    drawPaintedGabledRoof(ctx, {
      cx: cx + 5,
      cy: cy + 2,
      hw: 20,
      hh: 10,
      wallH: 18,
      ridgeH: 12,
      frontTop: "#cb5f3b",
      frontBot: "#9b3d20",
      backTop: "#943a1f",
      backBot: "#6f2814",
      gableColor: "#e3dbca",
      ridgeColor: "#e6a478",
      tileRows: 5,
    });

    // Tall limestone bell tower
    drawPaintedWalls(ctx, {
      cx: cx - 13,
      cy: cy - 3,
      hw: 10,
      hh: 5,
      wallH: 35,
      leftTop: "#f3ede1",
      leftBot: "#ded6c5",
      rightTop: "#dad2c1",
      rightBot: "#c2b9a6",
    });
    // Arched belfry windows
    ctx.fillStyle = "#3f3229";
    ctx.fillRect(cx - 19, cy - 33, 3.5, 6);
    ctx.fillRect(cx - 9, cy - 33, 3.5, 6);

    // Steep terracotta spire
    ctx.fillStyle = "#c85435";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - 13, cy - 55);
    ctx.lineTo(cx - 24, cy - 38);
    ctx.lineTo(cx - 13, cy - 33);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#91351e";
    ctx.beginPath();
    ctx.moveTo(cx - 13, cy - 55);
    ctx.lineTo(cx - 2, cy - 38);
    ctx.lineTo(cx - 13, cy - 33);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Golden spire cross
    ctx.strokeStyle = "#e8b948";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 13, cy - 55);
    ctx.lineTo(cx - 13, cy - 64);
    ctx.moveTo(cx - 16.5, cy - 61);
    ctx.lineTo(cx - 9.5, cy - 61);
    ctx.stroke();
  });
}

function paintFireStation(): PaintedSprite {
  return makeSprite(104, 104, 52, 74, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 4, 31, 15, 0.29);

    drawPaintedWalls(ctx, {
      cx: cx - 3,
      cy: cy + 2,
      hw: 20,
      hh: 10,
      wallH: 17,
      plinthH: 4,
      leftTop: "#f5ebd4",
      leftBot: "#e3d3b1",
      rightTop: "#dfd0b0",
      rightBot: "#cab894",
      fachwerk: true,
    });

    // Red wooden carriage bay doors
    ctx.fillStyle = "#b83a2a";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.fillRect(cx - 16, cy - 6, 9, 9);
    ctx.strokeRect(cx - 16, cy - 6, 9, 9);

    drawPaintedGabledRoof(ctx, {
      cx: cx - 3,
      cy: cy + 2,
      hw: 20,
      hh: 10,
      wallH: 17,
      ridgeH: 12,
      frontTop: "#cc4430",
      frontBot: "#962a1b",
      backTop: "#91291b",
      backBot: "#6b1c12",
      gableColor: "#e6d8bc",
      ridgeColor: "#e69c78",
      tileRows: 5,
    });

    // Wooden lookout bell tower
    drawPaintedWalls(ctx, {
      cx: cx + 13,
      cy: cy - 4,
      hw: 7.5,
      hh: 3.8,
      wallH: 30,
      leftTop: "#b88450",
      leftBot: "#916236",
      rightTop: "#8e5f34",
      rightBot: "#6e4724",
    });
    // Brass alarm bell
    ctx.fillStyle = "#ebb948";
    ctx.beginPath();
    ctx.arc(cx + 13, cy - 30, 2.8, 0, Math.PI * 2);
    ctx.fill();
    // Tower roof
    ctx.fillStyle = "#c43f2c";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + 13, cy - 44);
    ctx.lineTo(cx + 4, cy - 33);
    ctx.lineTo(cx + 22, cy - 33);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Water barrels out front
    for (const [bx, by] of [
      [cx - 21, cy + 5],
      [cx - 15, cy + 8],
    ]) {
      ctx.fillStyle = "#8a5a30";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.fillRect(bx! - 3, by! - 4, 6, 7);
      ctx.strokeRect(bx! - 3, by! - 4, 6, 7);
      ctx.fillStyle = "#4898b0";
      ctx.beginPath();
      ctx.ellipse(bx!, by! - 4, 3, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function paintHealer(): PaintedSprite {
  return makeSprite(102, 94, 51, 66, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 4, 30, 15, 0.28);

    drawPaintedWalls(ctx, {
      cx,
      cy: cy + 2,
      hw: 20,
      hh: 10,
      wallH: 18,
      plinthH: 4,
      leftTop: "#fbf8f0",
      leftBot: "#ece6d8",
      rightTop: "#e6dfd0",
      rightBot: "#d2cab8",
      fachwerk: true,
    });

    // Warm forest-green roof
    drawPaintedGabledRoof(ctx, {
      cx,
      cy: cy + 2,
      hw: 20,
      hh: 10,
      wallH: 18,
      ridgeH: 13,
      frontTop: "#52996a",
      frontBot: "#346e48",
      backTop: "#336945",
      backBot: "#244d32",
      gableColor: "#f3efe4",
      ridgeColor: "#92cc9e",
      tileRows: 5,
    });

    // White emblem with green apothecary cross
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx - 10, cy - 8, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#2f804e";
    ctx.fillRect(cx - 13, cy - 9, 6, 2);
    ctx.fillRect(cx - 11, cy - 11, 2, 6);

    // Lush herb garden bed
    ctx.fillStyle = "#6ca84c";
    ctx.strokeStyle = "#4c7a33";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx + 15, cy + 8, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
}

// --- Moving Entities ---

function paintCart(loaded: boolean): PaintedSprite {
  return makeSprite(36, 32, 18, 22, (ctx, cx, cy) => {
    drawContactShadow(ctx, cx, cy + 2, 9, 4, 0.28);

    // Wooden two-wheeled handcart
    ctx.fillStyle = "#9c6b3b";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.1;
    ctx.fillRect(cx - 7, cy - 5, 12, 6);
    ctx.strokeRect(cx - 7, cy - 5, 12, 6);
    // Spoked wooden wheel
    ctx.fillStyle = "#6b4523";
    ctx.beginPath();
    ctx.arc(cx - 2, cy + 1, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (loaded) {
      ctx.fillStyle = "#d9a252";
      ctx.fillRect(cx - 6, cy - 9, 6, 5);
      ctx.strokeRect(cx - 6, cy - 9, 6, 5);
      ctx.fillStyle = "#e6d2a8";
      ctx.beginPath();
      ctx.arc(cx + 2, cy - 6, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Friendly villager pushing cart
    ctx.fillStyle = "#3f6e99";
    ctx.fillRect(cx + 6, cy - 6, 4, 6);
    ctx.strokeRect(cx + 6, cy - 6, 4, 6);
    ctx.fillStyle = "#f2cfa8";
    ctx.beginPath();
    ctx.arc(cx + 8, cy - 8.5, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
}

function paintTraderShip(): PaintedSprite {
  return makeSprite(108, 96, 54, 68, (ctx, cx, cy) => {
    // Soft painterly turquoise-white water wake
    ctx.strokeStyle = "rgba(232, 248, 248, 0.55)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 9, 31, 9, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Curved wooden merchant cog hull
    const hullGrad = ctx.createLinearGradient(cx, cy - 6, cx, cy + 12);
    hullGrad.addColorStop(0, "#a8713e");
    hullGrad.addColorStop(1, "#69411e");
    ctx.fillStyle = hullGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 29, cy - 5);
    ctx.quadraticCurveTo(cx, cy + 1, cx + 30, cy - 4);
    ctx.quadraticCurveTo(cx + 25, cy + 12, cx + 16, cy + 12);
    ctx.lineTo(cx - 18, cy + 12);
    ctx.quadraticCurveTo(cx - 26, cy + 10, cx - 29, cy - 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Wooden stern castle
    ctx.fillStyle = "#8a5a2e";
    ctx.fillRect(cx - 28, cy - 12, 13, 8);
    ctx.strokeRect(cx - 28, cy - 12, 13, 8);

    // Mast, yardarm & rigging
    ctx.strokeStyle = "#4d311a";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 2);
    ctx.lineTo(cx, cy - 48);
    ctx.stroke();

    ctx.strokeStyle = "rgba(75, 52, 34, 0.55)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 44);
    ctx.lineTo(cx - 20, cy - 5);
    ctx.moveTo(cx, cy - 44);
    ctx.lineTo(cx + 22, cy - 4);
    ctx.stroke();

    // Billowing warm cream sail with painterly fold shading & golden heraldic stripe
    const sailGrad = ctx.createLinearGradient(cx - 18, cy - 38, cx + 22, cy - 10);
    sailGrad.addColorStop(0, "#fcf6e6");
    sailGrad.addColorStop(0.65, "#efe2c6");
    sailGrad.addColorStop(1, "#d8c6a2");
    ctx.fillStyle = sailGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy - 38);
    ctx.quadraticCurveTo(cx + 2, cy - 41, cx + 19, cy - 38);
    ctx.quadraticCurveTo(cx + 25, cy - 22, cx + 17, cy - 9);
    ctx.quadraticCurveTo(cx + 1, cy - 12, cx - 16, cy - 9);
    ctx.quadraticCurveTo(cx - 10, cy - 23, cx - 18, cy - 38);
    ctx.closePath();
    ctx.fill();

    // Heraldic gold stripe across sail
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#dda53a";
    ctx.fillRect(cx - 22, cy - 26, 48, 5);
    ctx.restore();
    ctx.stroke();

    // Crimson masthead pennant
    ctx.fillStyle = "#c94230";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 48);
    ctx.quadraticCurveTo(cx + 8, cy - 46, cx + 16, cy - 44);
    ctx.quadraticCurveTo(cx + 8, cy - 42, cx, cy - 41);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
}

function paintSeagull(wingsUp: boolean): PaintedSprite {
  return makeSprite(18, 14, 9, 7, (ctx, cx, cy) => {
    ctx.strokeStyle = "#f9f7ef";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (wingsUp) {
      ctx.moveTo(cx - 6, cy - 3);
      ctx.quadraticCurveTo(cx - 2, cy - 1, cx, cy + 1);
      ctx.quadraticCurveTo(cx + 2, cy - 1, cx + 6, cy - 3);
    } else {
      ctx.moveTo(cx - 6, cy + 2);
      ctx.quadraticCurveTo(cx - 2, cy - 1, cx, cy);
      ctx.quadraticCurveTo(cx + 2, cy - 1, cx + 6, cy + 2);
    }
    ctx.stroke();
  });
}

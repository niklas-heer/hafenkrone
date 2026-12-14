import { BUILDING_DEFS } from "../engine/buildings.ts";
import {
  HEX_H,
  HEX_W,
  hexDistance,
  hexNeighbors,
  hexPolygonPoints,
  hexToWorld,
  worldToHex,
} from "../engine/hex.ts";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import { canPlaceBuilding, isWithinTerritory } from "../engine/simulation.ts";
import type { Building, BuildingType, Cart, GameState, GoodType, GridPos, Tile } from "../engine/types.ts";
import {
  buildingSpriteKey,
  createPaintedSpriteAtlas,
  type PaintedSprite,
  type PaintedSpriteAtlas,
} from "./paintedSprites.ts";
import { bakePaintedTerrain, type PaintedTerrainData } from "./paintedTerrain.ts";
import { ExternalSpriteBank, type LoadedImageSprite } from "./spriteLoader.ts";

export const TILE_W = HEX_W;
export const TILE_H = HEX_H;

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface RenderOverlayState {
  selectedTool: BuildingType | "demolish" | null;
  previewPos: GridPos | null;
  selectedBuildingId: number | null;
}

export function gridToWorld(gx: number, gy: number): { x: number; y: number } {
  return hexToWorld(gx, gy);
}

export function screenToGrid(
  screenX: number,
  screenY: number,
  viewportW: number,
  viewportH: number,
  camera: Camera,
): GridPos {
  const worldX = (screenX - viewportW / 2) / camera.zoom + camera.x;
  const worldY = (screenY - viewportH / 2) / camera.zoom + camera.y;
  return worldToHex(worldX, worldY);
}

interface BakedTerrainLayer {
  seed: number;
  terrainHash: number;
  canvas: HTMLCanvasElement;
  originX: number;
  originY: number;
  worldWidth: number;
  worldHeight: number;
}

export class IsoRenderer {
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private atlas: PaintedSpriteAtlas;
  private externalSprites: ExternalSpriteBank;
  private terrainLayer: BakedTerrainLayer | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D Canvas context unavailable");
    }
    this.ctx = ctx;
    this.atlas = createPaintedSpriteAtlas();
    this.externalSprites = new ExternalSpriteBank();
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(width * dpr));
    this.canvas.height = Math.max(1, Math.floor(height * dpr));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = "high";
  }

  private ensureTerrainLayer(state: GameState): BakedTerrainLayer {
    let forestCount = 0;
    for (const t of state.tiles) {
      if (t.terrain === "forest") forestCount++;
    }
    if (
      this.terrainLayer &&
      this.terrainLayer.seed === state.seed &&
      this.terrainLayer.terrainHash === forestCount
    ) {
      return this.terrainLayer;
    }

    const scale = 0.5;
    const baked: PaintedTerrainData = bakePaintedTerrain(state, scale);
    const off = document.createElement("canvas");
    off.width = baked.width;
    off.height = baked.height;
    const octx = off.getContext("2d");
    if (octx) {
      const img = octx.createImageData(baked.width, baked.height);
      img.data.set(baked.rgba);
      octx.putImageData(img, 0, 0);
    }

    this.terrainLayer = {
      seed: state.seed,
      terrainHash: forestCount,
      canvas: off,
      originX: baked.originX,
      originY: baked.originY,
      worldWidth: baked.width / scale,
      worldHeight: baked.height / scale,
    };
    return this.terrainLayer;
  }

  public render(
    state: GameState,
    camera: Camera,
    overlay: RenderOverlayState,
    timeMs: number,
  ): void {
    const ctx = this.ctx;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const seaGrad = ctx.createLinearGradient(0, 0, 0, height);
    seaGrad.addColorStop(0, "#1c4d6e");
    seaGrad.addColorStop(1, "#163d59");
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // 1. Continuous organic hand-painted island terrain
    const terrain = this.ensureTerrainLayer(state);
    ctx.drawImage(
      terrain.canvas,
      terrain.originX,
      terrain.originY,
      terrain.worldWidth,
      terrain.worldHeight,
    );

    // 2. Subtle animated ocean glints
    this.drawAnimatedWaterRipples(ctx, state, timeMs);

    const buildingById = new Map<number, Building>();
    for (const b of state.buildings) {
      buildingById.set(b.id, b);
    }

    // 3. Subtle board-game hex weave across buildable land (stronger during build mode)
    this.drawHexGridOverlay(ctx, state, overlay.selectedTool !== null && overlay.selectedTool !== "demolish");

    // 4. Crisp hex-ring service & influence radii
    this.drawRadiusHints(ctx, state, overlay, buildingById);

    // 5. Smooth 6-way curving hex village lanes
    this.drawPaintedHexRoads(ctx, state, buildingById);

    // 6. Depth-sorted painterly sprites + living Siedler Wuselfaktor animations
    interface Drawable {
      depth: number;
      draw: () => void;
    }
    const drawables: Drawable[] = [];

    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile) continue;
        const pos = hexToWorld(x, y);

        if (tile.terrain === "forest" && tile.buildingId === null) {
          drawables.push({
            depth: pos.y + 1,
            draw: () => this.drawForest(ctx, tile, timeMs),
          });
        }

        if (tile.buildingId !== null) {
          const b = buildingById.get(tile.buildingId);
          if (b && b.type !== "road") {
            const isSelected = overlay.selectedBuildingId === b.id;
            drawables.push({
              depth: pos.y + 4,
              draw: () => this.drawBuilding(ctx, b, timeMs, isSelected),
            });
          }
        }
      }
    }

    for (const cart of state.carts) {
      const pos = hexToWorld(cart.x, cart.y);
      drawables.push({
        depth: pos.y + 8,
        draw: () => this.drawCarrier(ctx, cart, timeMs),
      });
    }

    if (state.trader.phase !== "away") {
      const pos = hexToWorld(state.trader.x, state.trader.y);
      drawables.push({
        depth: pos.y + 14,
        draw: () => this.drawTraderShip(ctx, state.trader.x, state.trader.y, timeMs),
      });
    }

    drawables.sort((a, b) => a.depth - b.depth);
    for (const item of drawables) {
      item.draw();
    }

    // 7. Gliding seagulls overhead
    this.drawSeagulls(ctx, state, timeMs);

    // 8. Placement / demolish hex preview
    if (overlay.previewPos && overlay.selectedTool) {
      this.drawPreview(ctx, state, overlay.selectedTool, overlay.previewPos, timeMs);
    }

    ctx.restore();

    if (state.droughtTicksRemaining > 0) {
      ctx.fillStyle = "rgba(235, 175, 70, 0.08)";
      ctx.fillRect(0, 0, width, height);
    }
  }

  private drawSprite(
    ctx: CanvasRenderingContext2D,
    sprite: PaintedSprite,
    wx: number,
    wy: number,
  ): void {
    ctx.drawImage(
      sprite.canvas,
      wx - sprite.anchorX,
      wy - sprite.anchorY,
      sprite.width,
      sprite.height,
    );
  }

  private drawImageSprite(
    ctx: CanvasRenderingContext2D,
    sprite: LoadedImageSprite,
    wx: number,
    wy: number,
    withShadow = true,
    swayAngle = 0,
  ): void {
    const aspect = sprite.image.naturalHeight / sprite.image.naturalWidth;
    const drawW = sprite.displayWidth;
    const drawH = drawW * aspect;

    if (withShadow) {
      ctx.save();
      ctx.translate(wx + 2, wy + 3);
      ctx.scale(1, sprite.shadowRy / sprite.shadowRx);
      const grad = ctx.createRadialGradient(0, 0, sprite.shadowRx * 0.2, 0, 0, sprite.shadowRx);
      grad.addColorStop(0, "rgba(32, 38, 20, 0.30)");
      grad.addColorStop(0.7, "rgba(32, 38, 20, 0.14)");
      grad.addColorStop(1, "rgba(32, 38, 20, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, sprite.shadowRx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const dx = -drawW / 2;
    const dy = -drawH * sprite.anchorYRatio;
    ctx.save();
    ctx.translate(wx, wy);
    if (swayAngle !== 0) {
      ctx.rotate(swayAngle);
    }
    if (sprite.flipX) {
      ctx.scale(-1, 1);
    }
    ctx.drawImage(sprite.image, dx, dy, drawW, drawH);
    ctx.restore();
  }

  private drawAnimatedWaterRipples(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    timeMs: number,
  ): void {
    ctx.save();
    ctx.lineCap = "round";
    for (let y = 0; y < state.mapHeight; y += 2) {
      for (let x = 0; x < state.mapWidth; x += 2) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile || (tile.terrain !== "deep_water" && tile.terrain !== "shallow_water")) continue;
        const pos = hexToWorld(x, y);
        const phase = timeMs * 0.0018 + x * 0.9 + y * 0.6;
        const drift = Math.sin(phase) * 5;
        const alpha = 0.14 + 0.12 * Math.sin(phase * 1.3);
        ctx.strokeStyle =
          tile.terrain === "shallow_water"
            ? `rgba(235, 250, 250, ${alpha.toFixed(2)})`
            : `rgba(175, 224, 240, ${(alpha * 0.75).toFixed(2)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pos.x - 11 + drift, pos.y);
        ctx.quadraticCurveTo(pos.x + drift, pos.y - 2.5, pos.x + 11 + drift, pos.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawHexGridOverlay(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    buildMode: boolean,
  ): void {
    ctx.save();
    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile || !isLandTile(tile)) continue;
        const pos = hexToWorld(x, y);

        if (buildMode && tile.buildingId === null) {
          if (isWithinTerritory(state, x, y)) {
            this.fillHex(ctx, pos.x, pos.y, "rgba(255, 248, 212, 0.12)", 0.97);
            ctx.strokeStyle = "rgba(255, 244, 196, 0.38)";
            ctx.lineWidth = 1.1;
            this.strokeHex(ctx, pos.x, pos.y, 0.97);
          } else {
            this.fillHex(ctx, pos.x, pos.y, "rgba(18, 30, 42, 0.24)", 0.99);
          }
        } else if (tile.terrain !== "forest") {
          // Very gentle tactile board-game hex weave across open meadow & sand
          ctx.strokeStyle = "rgba(62, 74, 42, 0.14)";
          ctx.lineWidth = 0.9;
          this.strokeHex(ctx, pos.x, pos.y, 0.99);
        }
      }
    }
    ctx.restore();
  }

  private drawPaintedHexRoads(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    buildingById: Map<number, Building>,
  ): void {
    const roadTiles: Tile[] = [];
    for (const tile of state.tiles) {
      if (tile.buildingId !== null && buildingById.get(tile.buildingId)?.type === "road") {
        roadTiles.push(tile);
      }
    }
    if (roadTiles.length === 0) return;

    const strokeLayer = (color: string, width: number, dotRx: number, dotRy: number): void => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = "round";

      for (const tile of roadTiles) {
        const c = hexToWorld(tile.x, tile.y);
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, dotRx, dotRy, 0, 0, Math.PI * 2);
        ctx.fill();

        for (const n of hexNeighbors(tile.x, tile.y)) {
          const nt = getTile(state, n.x, n.y);
          if (nt && nt.buildingId !== null && buildingById.has(nt.buildingId)) {
            const nc = hexToWorld(n.x, n.y);
            ctx.beginPath();
            ctx.moveTo(c.x, c.y);
            ctx.lineTo((c.x + nc.x) / 2, (c.y + nc.y) / 2);
            ctx.stroke();
          }
        }
      }
    };

    ctx.save();
    strokeLayer("rgba(112, 92, 62, 0.45)", 17, 13, 8);
    strokeLayer("#c4ac7e", 13, 10, 6);
    strokeLayer("#dcc8a0", 7.5, 6.5, 4);
    ctx.restore();
  }

  private drawForest(ctx: CanvasRenderingContext2D, tile: Tile, timeMs: number): void {
    const pos = hexToWorld(tile.x, tile.y);
    // Gentle breeze sway across the forest
    const sway = Math.sin(timeMs * 0.0014 + tile.x * 0.8 + tile.y * 0.5) * 0.018;
    const ext = this.externalSprites.getTree(tile.variant);
    if (ext) {
      this.drawImageSprite(ctx, ext, pos.x, pos.y, true, sway);
      return;
    }
    const sprite = this.atlas.trees[tile.variant % this.atlas.trees.length];
    if (sprite) {
      this.drawSprite(ctx, sprite, pos.x, pos.y);
    }
  }

  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    b: Building,
    timeMs: number,
    isSelected: boolean,
  ): void {
    const pos = hexToWorld(b.x, b.y);

    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = "#ffe58c";
      ctx.lineWidth = 2.6;
      this.strokeHex(ctx, pos.x, pos.y, 0.96);
      ctx.restore();
    }

    // Active Baustelle (Die Siedler construction site!)
    if (b.buildProgress < 100) {
      this.drawConstructionSite(ctx, b, pos.x, pos.y, timeMs);
      return;
    }

    const ext = this.externalSprites.getBuilding(b.type, b.tier);
    if (ext) {
      this.drawImageSprite(ctx, ext, pos.x, pos.y, true);
    } else {
      const sprite = this.atlas.buildings[buildingSpriteKey(b.type, b.tier)];
      if (sprite) {
        this.drawSprite(ctx, sprite, pos.x, pos.y);
      }
    }

    // Living Wuselfaktor micro-animations around operational buildings
    if (!b.paused && !b.onFire) {
      this.drawBuildingLife(ctx, b, pos.x, pos.y, timeMs);
    }

    if (b.onFire) {
      this.drawPaintedFire(ctx, pos.x, pos.y - 24, timeMs);
    } else if (b.sick) {
      const pulse = 0.88 + 0.12 * Math.sin(timeMs * 0.007);
      ctx.save();
      ctx.translate(pos.x, pos.y - 46);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = "#2d7a4f";
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-5, -1.8, 10, 3.6);
      ctx.fillRect(-1.8, -5, 3.6, 10);
      ctx.restore();
    } else if (b.paused) {
      ctx.fillStyle = "rgba(38, 28, 20, 0.82)";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 38, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f5cb66";
      ctx.fillRect(pos.x - 4, pos.y - 42, 2.8, 8);
      ctx.fillRect(pos.x + 1.2, pos.y - 42, 2.8, 8);
    }

    // Visible output bundles waiting outside producers
    if (b.outputBuffer > 0) {
      const good = BUILDING_DEFS[b.type].produces ?? "wood";
      for (let i = 0; i < Math.min(3, b.outputBuffer); i++) {
        this.drawGoodIconDot(ctx, pos.x + 22 + i * 7, pos.y + 8 - i * 3, good, 4.2);
      }
    }
    // Visible delivered input wool bales sitting outside Weaver
    if (b.inputBuffer > 0) {
      const good = BUILDING_DEFS[b.type].consumes ?? "wool";
      for (let i = 0; i < Math.min(3, b.inputBuffer); i++) {
        this.drawGoodIconDot(ctx, pos.x - 24 - i * 6, pos.y + 8 - i * 2, good, 4.2);
      }
    }
  }

  private drawConstructionSite(
    ctx: CanvasRenderingContext2D,
    b: Building,
    cx: number,
    cy: number,
    timeMs: number,
  ): void {
    // Timber foundation plot
    this.fillHex(ctx, cx, cy, "rgba(176, 146, 98, 0.55)", 0.72);
    ctx.strokeStyle = "#7a5832";
    ctx.lineWidth = 1.4;
    this.strokeHex(ctx, cx, cy, 0.72);

    // Rising clipped building emerging from bottom up
    const ext = this.externalSprites.getBuilding(b.type, 1);
    const frac = Math.max(0.15, b.buildProgress / 100);
    if (ext) {
      const aspect = ext.image.naturalHeight / ext.image.naturalWidth;
      const drawW = ext.displayWidth;
      const drawH = drawW * aspect;
      const topY = cy - drawH * ext.anchorYRatio;
      const visibleH = drawH * frac;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - drawW / 2 - 4, topY + drawH - visibleH, drawW + 8, visibleH + 6);
      ctx.clip();
      ctx.globalAlpha = 0.85;
      this.drawImageSprite(ctx, ext, cx, cy, false);
      ctx.restore();
    }

    // Timber scaffolding poles
    ctx.strokeStyle = "#7d552c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 20, cy + 8);
    ctx.lineTo(cx - 20, cy - 22 * frac);
    ctx.moveTo(cx + 20, cy + 8);
    ctx.lineTo(cx + 20, cy - 22 * frac);
    ctx.moveTo(cx - 22, cy - 12 * frac);
    ctx.lineTo(cx + 22, cy - 12 * frac);
    ctx.stroke();

    // Animated tiny builder hammering with sawdust puffs
    const hammer = Math.abs(Math.sin(timeMs * 0.012 + b.id));
    this.drawMiniVillager(ctx, cx - 12 + Math.sin(timeMs * 0.002 + b.id) * 6, cy + 12, "#8c5b2b");
    if (hammer > 0.75) {
      ctx.fillStyle = "rgba(245, 224, 165, 0.8)";
      ctx.beginPath();
      ctx.arc(cx - 10, cy + 2 - hammer * 8, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Compact progress bar
    ctx.fillStyle = "rgba(38, 28, 18, 0.75)";
    ctx.fillRect(cx - 22, cy - 34, 44, 6);
    ctx.fillStyle = "#e8b948";
    ctx.fillRect(cx - 21, cy - 33, 42 * (b.buildProgress / 100), 4);
  }

  /**
   * Living animations inside & around buildings ("Die Siedler" Wuselfaktor).
   */
  private drawBuildingLife(
    ctx: CanvasRenderingContext2D,
    b: Building,
    cx: number,
    cy: number,
    timeMs: number,
  ): void {
    const t = timeMs * 0.001 + b.id * 1.7;

    switch (b.type) {
      case "house": {
        if (b.tier >= 2) {
          this.drawSoftSmoke(ctx, cx + 8, cy - (b.tier === 3 ? 52 : 40), timeMs + b.id * 400);
        }
        // Strolling resident near the front steps
        const vx = cx - 10 + Math.sin(t * 0.7) * 12;
        const vy = cy + 14 + Math.cos(t * 0.9) * 3;
        this.drawMiniVillager(ctx, vx, vy, b.tier === 3 ? "#8c2f27" : "#446a8c");
        break;
      }
      case "woodcutter": {
        this.drawSoftSmoke(ctx, cx - 10, cy - 42, timeMs + b.id * 300);
        // Lumberjack chopping wood with flying woodchips
        const swing = Math.sin(t * 4.5);
        const lx = cx + 16;
        const ly = cy + 12;
        this.drawMiniVillager(ctx, lx, ly, "#4a6e38");
        if (swing > 0.82) {
          ctx.fillStyle = "#e6c387";
          ctx.fillRect(lx - 6 - (swing - 0.82) * 20, ly - 8 - (swing - 0.82) * 14, 2.5, 2.5);
          ctx.fillRect(lx - 2 + (swing - 0.82) * 15, ly - 10, 2.2, 2.2);
        }
        break;
      }
      case "fishery": {
        // Gentle expanding water ripples around the fishing pier & rowboat
        const ring = (t * 0.55) % 1;
        ctx.strokeStyle = `rgba(225, 248, 250, ${((1 - ring) * 0.55).toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(cx + 22, cy + 16, 8 + ring * 16, 3.5 + ring * 6, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case "sheep_farm": {
        // Two gently grazing animated sheep moving softly in the pasture
        for (let i = 0; i < 2; i++) {
          const sx = cx - 14 + i * 24 + Math.sin(t * 0.5 + i * 2.1) * 5;
          const sy = cy + 12 + Math.cos(t * 0.4 + i * 1.4) * 2.5;
          ctx.fillStyle = "#faf6ec";
          ctx.strokeStyle = "#452e1d";
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.ellipse(sx, sy, 3.8, 2.6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#3b3028";
          ctx.beginPath();
          ctx.arc(sx + (Math.cos(t * 0.5 + i * 2.1) >= 0 ? 3 : -3), sy - 0.4, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case "market": {
        // Two busy townsfolk browsing the market stalls
        const v1x = cx - 16 + Math.sin(t * 0.85) * 15;
        const v1y = cy + 12 + Math.cos(t * 0.6) * 4;
        const v2x = cx + 12 + Math.cos(t * 0.72) * 14;
        const v2y = cy + 8 + Math.sin(t * 0.9) * 4;
        this.drawMiniVillager(ctx, v1x, v1y, "#b84635");
        this.drawMiniVillager(ctx, v2x, v2y, "#d49a33");
        break;
      }
      case "weaver": {
        // Soft fluttering colored threads & loom shimmer
        const wave = Math.sin(t * 3.2) * 2.5;
        ctx.fillStyle = "rgba(218, 72, 52, 0.75)";
        ctx.fillRect(cx + 22, cy - 2 + wave * 0.3, 3.5, 8);
        ctx.fillStyle = "rgba(238, 190, 68, 0.75)";
        ctx.fillRect(cx + 26, cy - 1 - wave * 0.3, 3.5, 8);
        break;
      }
      case "kontor": {
        // Lapping harbor water shimmer at the base of the stone quay
        const r = (t * 0.45) % 1;
        ctx.strokeStyle = `rgba(225, 248, 250, ${((1 - r) * 0.4).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 20, 26 + r * 18, 8 + r * 5, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case "healer": {
        // Gentle floating green herbal motes
        const p = (t * 0.5) % 1;
        ctx.fillStyle = `rgba(110, 210, 130, ${((1 - p) * 0.65).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(cx + Math.sin(p * 6) * 8, cy - 12 - p * 18, 2.2, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      default:
        break;
    }
  }

  private drawMiniVillager(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    tunicColor: string,
  ): void {
    ctx.fillStyle = "rgba(28, 34, 18, 0.28)";
    ctx.beginPath();
    ctx.ellipse(x, y + 1.5, 3.5, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = tunicColor;
    ctx.strokeStyle = "#452e1d";
    ctx.lineWidth = 0.8;
    ctx.fillRect(x - 2, y - 5.5, 4, 5.5);
    ctx.strokeRect(x - 2, y - 5.5, 4, 5.5);

    ctx.fillStyle = "#f4d2ab";
    ctx.beginPath();
    ctx.arc(x, y - 7.5, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  /**
   * Renders a physical Die Siedler carrier walking from A to B with a clear
   * visible bundle of the exact good being transported!
   */
  private drawCarrier(ctx: CanvasRenderingContext2D, cart: Cart, timeMs: number): void {
    const pos = hexToWorld(cart.x, cart.y);
    const bounce = Math.abs(Math.sin(timeMs * 0.012 + cart.id)) * 1.8;

    const ext = this.externalSprites.getCart();
    if (ext) {
      this.drawImageSprite(ctx, ext, pos.x, pos.y - bounce, true);
    } else {
      const sprite = cart.amount > 0 ? this.atlas.cartLoaded : this.atlas.cartEmpty;
      this.drawSprite(ctx, sprite, pos.x, pos.y - bounce);
    }

    // Show vivid carried resource bundle above/beside the carrier so players can follow every good!
    const carrying =
      (cart.role === "collect" && cart.state === "to_home" && cart.amount > 0) ||
      (cart.role !== "collect" && cart.state === "to_target" && cart.amount > 0);

    if (carrying) {
      this.drawGoodIconDot(ctx, pos.x, pos.y - 24 - bounce, cart.good, 6.2);
    }
  }

  private drawGoodIconDot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    good: GoodType,
    radius: number,
  ): void {
    const colors: Record<GoodType, string> = {
      wood: "#9e6633",
      tools: "#7a8c9e",
      fish: "#4e9ec4",
      wool: "#f6f2e4",
      cloth: "#d44c38",
    };
    ctx.save();
    ctx.fillStyle = colors[good];
    ctx.strokeStyle = "#452e1d";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Subtle crisp inner highlight to tell goods apart at a glance
    ctx.fillStyle = good === "cloth" ? "#f5cc5d" : "rgba(255, 255, 255, 0.55)";
    ctx.beginPath();
    ctx.arc(x - radius * 0.28, y - radius * 0.28, radius * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawTraderShip(
    ctx: CanvasRenderingContext2D,
    tx: number,
    ty: number,
    timeMs: number,
  ): void {
    const pos = hexToWorld(tx, ty);
    const bob = Math.sin(timeMs * 0.0028) * 2.4;
    const ext = this.externalSprites.getTraderShip();
    if (ext) {
      ctx.save();
      ctx.strokeStyle = "rgba(232, 248, 248, 0.55)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 8 + bob, 36, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      this.drawImageSprite(ctx, ext, pos.x, pos.y + bob, false);
      return;
    }
    this.drawSprite(ctx, this.atlas.traderShip, pos.x, pos.y + bob);
  }

  private drawSeagulls(ctx: CanvasRenderingContext2D, state: GameState, timeMs: number): void {
    const flap = Math.floor(timeMs / 380) % 2;
    const sprite = this.atlas.seagulls[flap];
    if (!sprite) return;
    const birds = [
      { bx: 5, by: state.mapHeight - 7, s: 0.00045, r: 2.2 },
      { bx: 6.4, by: state.mapHeight - 6.1, s: 0.00045, r: 2.2 },
      { bx: state.mapWidth - 7, by: 7, s: 0.00038, r: 2.6 },
    ];
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i]!;
      const a = timeMs * b.s + i * 1.4;
      const p = hexToWorld(b.bx + Math.cos(a) * b.r, b.by + Math.sin(a) * b.r * 0.7);
      this.drawSprite(ctx, sprite, p.x, p.y - 34);
    }
  }

  private drawSoftSmoke(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    timeMs: number,
  ): void {
    for (let i = 0; i < 3; i++) {
      const phase = (timeMs * 0.0006 + i * 0.33) % 1;
      const px = x + Math.sin(phase * 5) * 3.5;
      const py = y - phase * 18;
      ctx.fillStyle = `rgba(250, 246, 238, ${((1 - phase) * 0.45).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.5 + phase * 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPaintedFire(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    timeMs: number,
  ): void {
    const flick = Math.sin(timeMs * 0.017) * 3;
    ctx.save();
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 22);
    glow.addColorStop(0, "rgba(255, 165, 45, 0.55)");
    glow.addColorStop(1, "rgba(255, 100, 20, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(228, 76, 24, 0.9)";
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy + 7);
    ctx.quadraticCurveTo(cx - 5, cy - 13 - flick, cx, cy - 20 - flick);
    ctx.quadraticCurveTo(cx + 6, cy - 11 + flick, cx + 10, cy + 7);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(255, 220, 82, 0.94)";
    ctx.beginPath();
    ctx.moveTo(cx - 4.5, cy + 7);
    ctx.quadraticCurveTo(cx, cy - 10 - flick * 0.6, cx + 4.5, cy + 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawRadiusHints(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    overlay: RenderOverlayState,
    buildingById: Map<number, Building>,
  ): void {
    const highlightHexRing = (center: GridPos, radius: number, fill: string, stroke: string): void => {
      for (
        let y = Math.max(0, center.y - radius);
        y <= Math.min(state.mapHeight - 1, center.y + radius);
        y++
      ) {
        for (
          let x = Math.max(0, center.x - radius);
          x <= Math.min(state.mapWidth - 1, center.x + radius);
          x++
        ) {
          const d = hexDistance(center, { x, y });
          if (d === 0 || d > radius) continue;
          const tile = getTile(state, x, y);
          if (!tile || !isLandTile(tile)) continue;
          const p = hexToWorld(x, y);
          this.fillHex(ctx, p.x, p.y, fill, 0.96);
          if (d === radius) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1.4;
            this.strokeHex(ctx, p.x, p.y, 0.96);
          }
        }
      }
    };

    if (overlay.selectedBuildingId !== null) {
      const b = buildingById.get(overlay.selectedBuildingId);
      if (b) {
        const def = BUILDING_DEFS[b.type];
        const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
        if (r) {
          highlightHexRing(b, r, "rgba(255, 228, 128, 0.11)", "rgba(255, 228, 128, 0.55)");
        }
      }
    }

    if (
      overlay.previewPos &&
      overlay.selectedTool &&
      overlay.selectedTool !== "demolish"
    ) {
      const def = BUILDING_DEFS[overlay.selectedTool];
      const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
      if (r) {
        highlightHexRing(overlay.previewPos, r, "rgba(155, 245, 170, 0.12)", "rgba(155, 245, 170, 0.65)");
      }
    }
  }

  private drawPreview(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    tool: BuildingType | "demolish",
    pos: GridPos,
    timeMs: number,
  ): void {
    const tile = getTile(state, pos.x, pos.y);
    if (!tile) return;

    const world = hexToWorld(pos.x, pos.y);
    const pulse = 0.52 + 0.18 * Math.sin(timeMs * 0.008);

    if (tool === "demolish") {
      const hasRemovable =
        tile.buildingId !== null &&
        state.buildings.some((b) => b.id === tile.buildingId && b.type !== "kontor");
      this.fillHex(
        ctx,
        world.x,
        world.y,
        hasRemovable ? `rgba(220, 68, 52, ${pulse})` : "rgba(120, 120, 120, 0.35)",
        0.96,
      );
      ctx.strokeStyle = hasRemovable ? "#ff7766" : "#cccccc";
      ctx.lineWidth = 2.4;
      this.strokeHex(ctx, world.x, world.y, 0.96);
      return;
    }

    const valid = canPlaceBuilding(state, tool, pos.x, pos.y).ok;
    this.fillHex(
      ctx,
      world.x,
      world.y,
      valid ? `rgba(110, 215, 130, ${pulse * 0.6})` : `rgba(225, 78, 62, ${pulse * 0.6})`,
      0.96,
    );
    ctx.strokeStyle = valid ? "#c8ffd0" : "#ffb0a6";
    ctx.lineWidth = 2.4;
    this.strokeHex(ctx, world.x, world.y, 0.96);

    if (tool !== "road") {
      const ext = this.externalSprites.getBuilding(tool, 1);
      if (ext) {
        ctx.save();
        ctx.globalAlpha = 0.78;
        this.drawImageSprite(ctx, ext, world.x, world.y, false);
        ctx.restore();
      } else {
        const sprite = this.atlas.buildings[buildingSpriteKey(tool, 1)];
        if (sprite) {
          ctx.save();
          ctx.globalAlpha = 0.78;
          this.drawSprite(ctx, sprite, world.x, world.y);
          ctx.restore();
        }
      }
    }
  }

  private fillHex(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    color: string,
    scale = 1,
  ): void {
    const pts = hexPolygonPoints(cx, cy, scale);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i]![0], pts[i]![1]);
    }
    ctx.closePath();
    ctx.fill();
  }

  private strokeHex(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale = 1,
  ): void {
    const pts = hexPolygonPoints(cx, cy, scale);
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i]![0], pts[i]![1]);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

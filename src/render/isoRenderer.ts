import { BUILDING_DEFS } from "../engine/buildings.ts";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import { canPlaceBuilding, isWithinTerritory } from "../engine/simulation.ts";
import type { Building, BuildingType, Cart, GameState, GridPos, Tile } from "../engine/types.ts";
import {
  buildingSpriteKey,
  type CanvasSprite,
  type CanvasSpriteAtlas,
  createCanvasSpriteAtlas,
  PIXEL_TILE_H,
  PIXEL_TILE_W,
} from "./pixelSprites.ts";

export const TILE_W = PIXEL_TILE_W;
export const TILE_H = PIXEL_TILE_H;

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
  return {
    x: (gx - gy) * (TILE_W / 2),
    y: (gx + gy) * (TILE_H / 2),
  };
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
  const gx = Math.floor((worldX / (TILE_W / 2) + worldY / (TILE_H / 2)) / 2);
  const gy = Math.floor((worldY / (TILE_H / 2) - worldX / (TILE_W / 2)) / 2);
  return { x: gx, y: gy };
}

export class IsoRenderer {
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private atlas: CanvasSpriteAtlas;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D Canvas context unavailable");
    }
    this.ctx = ctx;
    this.atlas = createCanvasSpriteAtlas();
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(width * dpr));
    this.canvas.height = Math.max(1, Math.floor(height * dpr));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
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

    ctx.imageSmoothingEnabled = false;

    // Deep sunlit 32-bit ocean backdrop
    ctx.fillStyle = "#215375";
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(Math.round(width / 2), Math.round(height / 2));
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-Math.round(camera.x), -Math.round(camera.y));
    ctx.imageSmoothingEnabled = false;

    const buildingById = new Map<number, Building>();
    for (const b of state.buildings) {
      buildingById.set(b.id, b);
    }

    const showTerritory =
      overlay.selectedTool !== null && overlay.selectedTool !== "demolish";
    const waterFrame = Math.floor(timeMs / 480) % 4;

    // 1. Render crisp isometric pixel terrain tiles in painter's order
    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile) continue;
        this.drawTerrainTile(ctx, state, tile, waterFrame, showTerritory);
      }
    }

    // 2. Draw service/work/territory radius rings on ground plane
    this.drawRadiusHints(ctx, state, overlay, buildingById);

    // 3. Draw bitmask-connected cobblestone/dirt roads cleanly on the ground
    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile || tile.buildingId === null) continue;
        const b = buildingById.get(tile.buildingId);
        if (b?.type === "road") {
          this.drawRoad(ctx, state, tile, buildingById);
        }
      }
    }

    // 4. Depth-sort all vertical pixel sprites: forest groves, buildings, carts, trader ship
    interface Drawable {
      depth: number;
      draw: () => void;
    }
    const drawables: Drawable[] = [];

    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile) continue;

        if (tile.terrain === "forest" && tile.buildingId === null) {
          drawables.push({
            depth: x + y + 0.12,
            draw: () => this.drawForest(ctx, tile),
          });
        }

        if (tile.buildingId !== null) {
          const b = buildingById.get(tile.buildingId);
          if (b && b.type !== "road") {
            const isSelected = overlay.selectedBuildingId === b.id;
            drawables.push({
              depth: x + y + 0.35,
              draw: () => this.drawBuilding(ctx, state, b, timeMs, isSelected),
            });
          }
        }
      }
    }

    for (const cart of state.carts) {
      drawables.push({
        depth: cart.x + cart.y + 0.45,
        draw: () => this.drawCart(ctx, cart),
      });
    }

    if (state.trader.phase !== "away") {
      drawables.push({
        depth: state.trader.x + state.trader.y + 0.6,
        draw: () => this.drawTraderShip(ctx, state.trader.x, state.trader.y, timeMs),
      });
    }

    drawables.sort((a, b) => a.depth - b.depth);
    for (const item of drawables) {
      item.draw();
    }

    // 5. Drifting pixel seagulls over the coastal waters (Style B signature touch)
    this.drawSeagulls(ctx, state, timeMs);

    // 6. Placement / demolish ghost preview on top
    if (overlay.previewPos && overlay.selectedTool) {
      this.drawPreview(ctx, state, overlay.selectedTool, overlay.previewPos, timeMs);
    }

    ctx.restore();

    // Subtle warm sunlight glaze during a dry spell
    if (state.droughtTicksRemaining > 0) {
      ctx.fillStyle = "rgba(235, 175, 70, 0.09)";
      ctx.fillRect(0, 0, width, height);
    }
  }

  private drawSprite(
    ctx: CanvasRenderingContext2D,
    sprite: CanvasSprite,
    wx: number,
    wy: number,
  ): void {
    ctx.drawImage(
      sprite.canvas,
      Math.round(wx - sprite.anchorX),
      Math.round(wy - sprite.anchorY),
    );
  }

  private drawTerrainTile(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    tile: Tile,
    waterFrame: number,
    showTerritory: boolean,
  ): void {
    const pos = gridToWorld(tile.x, tile.y);
    const elevPx = tile.elevation * 4;
    const drawY = pos.y - elevPx;

    const sprites = this.atlas.terrain[tile.terrain];
    const index =
      tile.terrain === "deep_water" || tile.terrain === "shallow_water"
        ? (waterFrame + ((tile.x + tile.y) & 1)) % sprites.length
        : tile.variant % sprites.length;

    const sprite = sprites[index];
    if (sprite) {
      this.drawSprite(ctx, sprite, pos.x, drawY);
    }

    if (showTerritory && isLandTile(tile) && tile.buildingId === null) {
      if (isWithinTerritory(state, tile.x, tile.y)) {
        this.fillDiamond(ctx, pos.x, drawY, "rgba(255, 248, 200, 0.14)");
      } else {
        this.fillDiamond(ctx, pos.x, drawY, "rgba(18, 32, 46, 0.28)");
      }
    }
  }

  private drawRoad(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    tile: Tile,
    buildingById: Map<number, Building>,
  ): void {
    const hasConnect = (dx: number, dy: number): boolean => {
      const nt = getTile(state, tile.x + dx, tile.y + dy);
      if (!nt || nt.buildingId === null) return false;
      return buildingById.has(nt.buildingId);
    };

    let mask = 0;
    if (hasConnect(0, -1)) mask |= 1;
    if (hasConnect(1, 0)) mask |= 2;
    if (hasConnect(0, 1)) mask |= 4;
    if (hasConnect(-1, 0)) mask |= 8;

    const pos = gridToWorld(tile.x, tile.y);
    const sprite = this.atlas.roads[mask];
    if (sprite) {
      this.drawSprite(ctx, sprite, pos.x, pos.y - tile.elevation * 4);
    }
  }

  private drawForest(ctx: CanvasRenderingContext2D, tile: Tile): void {
    const pos = gridToWorld(tile.x, tile.y);
    const sprite = this.atlas.trees[tile.variant % this.atlas.trees.length];
    if (sprite) {
      this.drawSprite(ctx, sprite, pos.x, pos.y - tile.elevation * 4);
    }
  }

  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    b: Building,
    timeMs: number,
    isSelected: boolean,
  ): void {
    const tile = getTile(state, b.x, b.y);
    const elevPx = (tile?.elevation ?? 2) * 4;
    const pos = gridToWorld(b.x, b.y);
    const cy = pos.y - elevPx;

    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = "#ffe285";
      ctx.lineWidth = 2;
      this.strokeDiamond(ctx, pos.x, cy);
      ctx.restore();
    }

    const key = buildingSpriteKey(b.type, b.tier);
    const sprite = this.atlas.buildings[key];
    if (sprite) {
      this.drawSprite(ctx, sprite, pos.x, cy);
    }

    // Gentle rising pixel chimney smoke on Settler & Citizen houses
    if (b.type === "house" && b.tier >= 2 && !b.onFire) {
      this.drawPixelSmoke(ctx, pos.x + 5, cy - (b.tier === 3 ? 40 : 30), timeMs);
    }

    // Crisp pixel status overlays
    if (b.onFire) {
      this.drawPixelFire(ctx, pos.x, cy - 20, timeMs);
    } else if (b.sick) {
      const bob = Math.round(Math.sin(timeMs * 0.007) * 2);
      ctx.fillStyle = "#2d7a4f";
      ctx.fillRect(Math.round(pos.x - 6), Math.round(cy - 40 + bob), 12, 12);
      ctx.fillStyle = "#faf7ee";
      ctx.fillRect(Math.round(pos.x - 4), Math.round(cy - 35 + bob), 8, 2);
      ctx.fillRect(Math.round(pos.x - 1), Math.round(cy - 38 + bob), 2, 8);
    } else if (b.paused) {
      ctx.fillStyle = "rgba(32, 24, 18, 0.85)";
      ctx.fillRect(Math.round(pos.x - 6), Math.round(cy - 36), 12, 12);
      ctx.fillStyle = "#f5cb66";
      ctx.fillRect(Math.round(pos.x - 4), Math.round(cy - 34), 3, 8);
      ctx.fillRect(Math.round(pos.x + 1), Math.round(cy - 34), 3, 8);
    }

    // Ready-for-pickup crate indicator on producers
    if (b.outputBuffer > 0) {
      for (let i = 0; i < Math.min(3, b.outputBuffer); i++) {
        const kx = Math.round(pos.x + 12 + i * 5);
        const ky = Math.round(cy + 2 - i * 2);
        ctx.fillStyle = "#332419";
        ctx.fillRect(kx - 1, ky - 1, 6, 6);
        ctx.fillStyle = "#e0aa53";
        ctx.fillRect(kx, ky, 4, 4);
      }
    }
  }

  private drawCart(ctx: CanvasRenderingContext2D, cart: Cart): void {
    const pos = gridToWorld(cart.x, cart.y);
    const sprite = cart.amount > 0 ? this.atlas.cartLoaded : this.atlas.cartEmpty;
    this.drawSprite(ctx, sprite, pos.x, pos.y - 8);
  }

  private drawTraderShip(
    ctx: CanvasRenderingContext2D,
    tx: number,
    ty: number,
    timeMs: number,
  ): void {
    const pos = gridToWorld(tx, ty);
    const bob = Math.round(Math.sin(timeMs * 0.003) * 2);
    this.drawSprite(ctx, this.atlas.traderShip, pos.x, pos.y + bob);
  }

  private drawSeagulls(ctx: CanvasRenderingContext2D, state: GameState, timeMs: number): void {
    const flap = Math.floor(timeMs / 340) % 2;
    const sprite = this.atlas.seagulls[flap];
    if (!sprite) return;

    const flocks = [
      { bx: 5, by: state.mapHeight - 7, speed: 0.0005, r: 2.5 },
      { bx: 6.2, by: state.mapHeight - 6.3, speed: 0.0005, r: 2.5 },
      { bx: state.mapWidth - 7, by: 7, speed: 0.0004, r: 3.0 },
    ];

    for (let i = 0; i < flocks.length; i++) {
      const f = flocks[i]!;
      const angle = timeMs * f.speed + i * 1.3;
      const gx = f.bx + Math.cos(angle) * f.r;
      const gy = f.by + Math.sin(angle) * f.r * 0.7;
      const pos = gridToWorld(gx, gy);
      this.drawSprite(ctx, sprite, pos.x, pos.y - 28);
    }
  }

  private drawPixelSmoke(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    timeMs: number,
  ): void {
    for (let i = 0; i < 3; i++) {
      const phase = (timeMs * 0.00065 + i * 0.33) % 1;
      const px = Math.round(x + Math.sin(phase * 5) * 3);
      const py = Math.round(y - phase * 15);
      const size = phase > 0.5 ? 4 : 3;
      ctx.fillStyle = `rgba(246, 244, 236, ${((1 - phase) * 0.55).toFixed(2)})`;
      ctx.fillRect(px, py, size, size);
    }
  }

  private drawPixelFire(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    timeMs: number,
  ): void {
    const frame = Math.floor(timeMs / 130) % 2;
    const x = Math.round(cx);
    const y = Math.round(cy);

    ctx.fillStyle = "#d93d1a";
    ctx.fillRect(x - 6, y - 4, 12, 10);
    ctx.fillRect(x - 4, y - 10 - frame * 2, 8, 8);
    ctx.fillRect(x - 2, y - 14 + frame * 2, 4, 5);

    ctx.fillStyle = "#f7a428";
    ctx.fillRect(x - 4, y - 3, 8, 8);
    ctx.fillRect(x - 2, y - 8 - frame, 4, 6);

    ctx.fillStyle = "#fff18a";
    ctx.fillRect(x - 2, y, 4, 4);
  }

  private drawRadiusHints(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    overlay: RenderOverlayState,
    buildingById: Map<number, Building>,
  ): void {
    const drawCircle = (gx: number, gy: number, radius: number, color: string): void => {
      const center = gridToWorld(gx, gy);
      const tile = getTile(state, gx, gy);
      const elev = (tile?.elevation ?? 2) * 4;
      ctx.save();
      ctx.translate(center.x, center.y - elev);
      ctx.scale(1, 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, radius * (TILE_W * 0.72), 0, Math.PI * 2);
      ctx.fillStyle = color.replace("ALPHA", "0.12");
      ctx.fill();
      ctx.strokeStyle = color.replace("ALPHA", "0.75");
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.restore();
    };

    if (overlay.selectedBuildingId !== null) {
      const b = buildingById.get(overlay.selectedBuildingId);
      if (b) {
        const def = BUILDING_DEFS[b.type];
        const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
        if (r) drawCircle(b.x, b.y, r, "rgba(255, 224, 120, ALPHA)");
      }
    }

    if (
      overlay.previewPos &&
      overlay.selectedTool &&
      overlay.selectedTool !== "demolish"
    ) {
      const def = BUILDING_DEFS[overlay.selectedTool];
      const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
      if (r) drawCircle(overlay.previewPos.x, overlay.previewPos.y, r, "rgba(155, 245, 170, ALPHA)");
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

    const world = gridToWorld(pos.x, pos.y);
    const topY = world.y - tile.elevation * 4;
    const pulse = 0.55 + 0.2 * Math.sin(timeMs * 0.008);

    if (tool === "demolish") {
      const hasRemovable =
        tile.buildingId !== null &&
        state.buildings.some((b) => b.id === tile.buildingId && b.type !== "kontor");
      this.fillDiamond(
        ctx,
        world.x,
        topY,
        hasRemovable ? `rgba(220, 68, 52, ${pulse})` : "rgba(120, 120, 120, 0.35)",
      );
      ctx.strokeStyle = hasRemovable ? "#ff7766" : "#cccccc";
      ctx.lineWidth = 2;
      this.strokeDiamond(ctx, world.x, topY);
      return;
    }

    const valid = canPlaceBuilding(state, tool, pos.x, pos.y).ok;
    this.fillDiamond(
      ctx,
      world.x,
      topY,
      valid ? `rgba(110, 215, 130, ${pulse * 0.65})` : `rgba(225, 78, 62, ${pulse * 0.65})`,
    );
    ctx.strokeStyle = valid ? "#c8ffd0" : "#ffb0a6";
    ctx.lineWidth = 2;
    this.strokeDiamond(ctx, world.x, topY);

    if (tool !== "road") {
      const sprite = this.atlas.buildings[buildingSpriteKey(tool, 1)];
      if (sprite) {
        ctx.save();
        ctx.globalAlpha = 0.78;
        this.drawSprite(ctx, sprite, world.x, topY);
        ctx.restore();
      }
    }
  }

  private fillDiamond(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    color: string,
  ): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy - TILE_H / 2);
    ctx.lineTo(cx + TILE_W / 2, cy);
    ctx.lineTo(cx, cy + TILE_H / 2);
    ctx.lineTo(cx - TILE_W / 2, cy);
    ctx.closePath();
    ctx.fill();
  }

  private strokeDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    ctx.beginPath();
    ctx.moveTo(cx, cy - TILE_H / 2);
    ctx.lineTo(cx + TILE_W / 2, cy);
    ctx.lineTo(cx, cy + TILE_H / 2);
    ctx.lineTo(cx - TILE_W / 2, cy);
    ctx.closePath();
    ctx.stroke();
  }
}

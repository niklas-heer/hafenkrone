import { BUILDING_DEFS } from "../engine/buildings.ts";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import { canPlaceBuilding, isWithinTerritory } from "../engine/simulation.ts";
import type { Building, BuildingType, Cart, GameState, GridPos, Tile } from "../engine/types.ts";
import {
  buildingSpriteKey,
  createPaintedSpriteAtlas,
  type PaintedSprite,
  type PaintedSpriteAtlas,
} from "./paintedSprites.ts";
import {
  bakePaintedTerrain,
  PAINTED_TILE_H,
  PAINTED_TILE_W,
  type PaintedTerrainData,
} from "./paintedTerrain.ts";
import { ExternalSpriteBank, type LoadedImageSprite } from "./spriteLoader.ts";

export const TILE_W = PAINTED_TILE_W;
export const TILE_H = PAINTED_TILE_H;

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
    // Re-bake only when seed or cleared forest count changes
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

    const scale = 0.55;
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

    // Warm deep maritime backdrop
    const seaGrad = ctx.createLinearGradient(0, 0, 0, height);
    seaGrad.addColorStop(0, "#1c4d6e");
    seaGrad.addColorStop(1, "#163d59");
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // 1. Blit continuous organic hand-painted island terrain
    const terrain = this.ensureTerrainLayer(state);
    ctx.drawImage(
      terrain.canvas,
      terrain.originX,
      terrain.originY,
      terrain.worldWidth,
      terrain.worldHeight,
    );

    // 2. Subtle animated ocean wave glints
    this.drawAnimatedWaterRipples(ctx, state, timeMs);

    const buildingById = new Map<number, Building>();
    for (const b of state.buildings) {
      buildingById.set(b.id, b);
    }

    // 3. Soft build-mode territory grid overlay (only visible while placing a building)
    if (overlay.selectedTool !== null && overlay.selectedTool !== "demolish") {
      this.drawTerritoryOverlay(ctx, state);
    }

    // 4. Radius rings for selected/previewed service buildings
    this.drawRadiusHints(ctx, overlay, buildingById);

    // 5. Organic warm packed-earth & cobblestone lanes connecting roads and buildings
    this.drawPaintedRoads(ctx, state, buildingById);

    // 6. Depth-sorted painterly sprites: trees, buildings, carts, sailing cog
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
            depth: x + y + 0.1,
            draw: () => this.drawForest(ctx, tile),
          });
        }

        if (tile.buildingId !== null) {
          const b = buildingById.get(tile.buildingId);
          if (b && b.type !== "road") {
            const isSelected = overlay.selectedBuildingId === b.id;
            drawables.push({
              depth: x + y + 0.35,
              draw: () => this.drawBuilding(ctx, b, timeMs, isSelected),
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

    // 7. Gentle gliding seagulls over the bay
    this.drawSeagulls(ctx, state, timeMs);

    // 8. Placement / demolish ghost preview
    if (overlay.previewPos && overlay.selectedTool) {
      this.drawPreview(ctx, state, overlay.selectedTool, overlay.previewPos, timeMs);
    }

    ctx.restore();

    // Warm golden haze during dry spells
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
        const pos = gridToWorld(x, y);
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

  private drawTerritoryOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile || !isLandTile(tile) || tile.buildingId !== null) continue;
        const pos = gridToWorld(x, y);
        if (isWithinTerritory(state, x, y)) {
          this.fillDiamond(ctx, pos.x, pos.y, "rgba(255, 248, 212, 0.13)");
          ctx.strokeStyle = "rgba(255, 248, 212, 0.28)";
          ctx.lineWidth = 0.8;
          this.strokeDiamond(ctx, pos.x, pos.y);
        } else {
          this.fillDiamond(ctx, pos.x, pos.y, "rgba(18, 30, 42, 0.25)");
        }
      }
    }
  }

  private drawPaintedRoads(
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

    const neighbors: Array<[number, number, number, number]> = [
      [0, -1, TILE_W / 4, -TILE_H / 4],
      [1, 0, TILE_W / 4, TILE_H / 4],
      [0, 1, -TILE_W / 4, TILE_H / 4],
      [-1, 0, -TILE_W / 4, -TILE_H / 4],
    ];

    const strokeLayer = (color: string, width: number, dotRx: number, dotRy: number): void => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = "round";

      for (const tile of roadTiles) {
        const c = gridToWorld(tile.x, tile.y);
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, dotRx, dotRy, 0, 0, Math.PI * 2);
        ctx.fill();

        for (const [dx, dy, ox, oy] of neighbors) {
          const nt = getTile(state, tile.x + dx, tile.y + dy);
          if (nt && nt.buildingId !== null && buildingById.has(nt.buildingId)) {
            ctx.beginPath();
            ctx.moveTo(c.x, c.y);
            ctx.lineTo(c.x + ox, c.y + oy);
            ctx.stroke();
          }
        }
      }
    };

    ctx.save();
    // Soft grassy-earth outer shadow border -> warm ochre dirt lane -> sunlit sandy center track
    strokeLayer("rgba(116, 98, 66, 0.45)", 17, 13, 7);
    strokeLayer("#c4ac7e", 13, 10, 5.5);
    strokeLayer("#d9c59c", 7.5, 6.5, 3.5);
    ctx.restore();
  }

  private drawForest(ctx: CanvasRenderingContext2D, tile: Tile): void {
    const pos = gridToWorld(tile.x, tile.y);
    const ext = this.externalSprites.getTree(tile.variant);
    if (ext) {
      this.drawImageSprite(ctx, ext, pos.x, pos.y, true);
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
    const pos = gridToWorld(b.x, b.y);

    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = "#ffe58c";
      ctx.lineWidth = 2.5;
      this.strokeDiamond(ctx, pos.x, pos.y);
      ctx.restore();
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

    // Soft rising watercolor chimney smoke on Settler & Citizen homes
    if (b.type === "house" && b.tier >= 2 && !b.onFire) {
      this.drawSoftSmoke(ctx, pos.x + 6, pos.y - (b.tier === 3 ? 52 : 38), timeMs);
    }

    if (b.onFire) {
      this.drawPaintedFire(ctx, pos.x, pos.y - 24, timeMs);
    } else if (b.sick) {
      const pulse = 0.88 + 0.12 * Math.sin(timeMs * 0.007);
      ctx.save();
      ctx.translate(pos.x, pos.y - 44);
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

    // Warm ready-to-collect cargo crates on producers
    if (b.outputBuffer > 0) {
      ctx.fillStyle = "#dfa34a";
      ctx.strokeStyle = "#452e1d";
      ctx.lineWidth = 1;
      for (let i = 0; i < Math.min(3, b.outputBuffer); i++) {
        ctx.fillRect(pos.x + 16 + i * 5, pos.y + 3 - i * 2.5, 5.5, 5.5);
        ctx.strokeRect(pos.x + 16 + i * 5, pos.y + 3 - i * 2.5, 5.5, 5.5);
      }
    }
  }

  private drawCart(ctx: CanvasRenderingContext2D, cart: Cart): void {
    const pos = gridToWorld(cart.x, cart.y);
    const ext = this.externalSprites.getCart();
    if (ext) {
      this.drawImageSprite(ctx, ext, pos.x, pos.y, true);
      return;
    }
    const sprite = cart.amount > 0 ? this.atlas.cartLoaded : this.atlas.cartEmpty;
    this.drawSprite(ctx, sprite, pos.x, pos.y);
  }

  private drawTraderShip(
    ctx: CanvasRenderingContext2D,
    tx: number,
    ty: number,
    timeMs: number,
  ): void {
    const pos = gridToWorld(tx, ty);
    const bob = Math.sin(timeMs * 0.0028) * 2.4;
    const ext = this.externalSprites.getTraderShip();
    if (ext) {
      // Soft foamy wake ring beneath the ship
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
      { bx: 5, by: state.mapHeight - 7, s: 0.00045, r: 2.6 },
      { bx: 6.4, by: state.mapHeight - 6.1, s: 0.00045, r: 2.6 },
      { bx: state.mapWidth - 7, by: 7, s: 0.00038, r: 3.1 },
    ];
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i]!;
      const a = timeMs * b.s + i * 1.4;
      const p = gridToWorld(b.bx + Math.cos(a) * b.r, b.by + Math.sin(a) * b.r * 0.7);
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
    // Warm fire glow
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
    overlay: RenderOverlayState,
    buildingById: Map<number, Building>,
  ): void {
    const drawCircle = (gx: number, gy: number, radius: number, color: string): void => {
      const center = gridToWorld(gx, gy);
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.scale(1, 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, radius * (TILE_W * 0.72), 0, Math.PI * 2);
      ctx.fillStyle = color.replace("ALPHA", "0.11");
      ctx.fill();
      ctx.strokeStyle = color.replace("ALPHA", "0.72");
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.restore();
    };

    if (overlay.selectedBuildingId !== null) {
      const b = buildingById.get(overlay.selectedBuildingId);
      if (b) {
        const def = BUILDING_DEFS[b.type];
        const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
        if (r) drawCircle(b.x, b.y, r, "rgba(255, 226, 130, ALPHA)");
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
    const pulse = 0.52 + 0.18 * Math.sin(timeMs * 0.008);

    if (tool === "demolish") {
      const hasRemovable =
        tile.buildingId !== null &&
        state.buildings.some((b) => b.id === tile.buildingId && b.type !== "kontor");
      this.fillDiamond(
        ctx,
        world.x,
        world.y,
        hasRemovable ? `rgba(220, 68, 52, ${pulse})` : "rgba(120, 120, 120, 0.35)",
      );
      ctx.strokeStyle = hasRemovable ? "#ff7766" : "#cccccc";
      ctx.lineWidth = 2.2;
      this.strokeDiamond(ctx, world.x, world.y);
      return;
    }

    const valid = canPlaceBuilding(state, tool, pos.x, pos.y).ok;
    this.fillDiamond(
      ctx,
      world.x,
      world.y,
      valid ? `rgba(110, 215, 130, ${pulse * 0.6})` : `rgba(225, 78, 62, ${pulse * 0.6})`,
    );
    ctx.strokeStyle = valid ? "#c8ffd0" : "#ffb0a6";
    ctx.lineWidth = 2.2;
    this.strokeDiamond(ctx, world.x, world.y);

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

import { BUILDING_DEFS } from "../engine/buildings.ts";
import { getTile, isLandTile, isWaterTile } from "../engine/pathfinding.ts";
import { canPlaceBuilding, isWithinTerritory } from "../engine/simulation.ts";
import type { Building, BuildingType, Cart, GameState, GridPos, Tile } from "../engine/types.ts";

export const TILE_W = 68;
export const TILE_H = 34;

export interface Camera {
  x: number; // world screen-space offset X at center
  y: number; // world screen-space offset Y at center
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

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D Canvas context unavailable");
    }
    this.ctx = ctx;
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(width * dpr));
    this.canvas.height = Math.max(1, Math.floor(height * dpr));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

    // Deep maritime ocean background
    const seaGrad = ctx.createLinearGradient(0, 0, 0, height);
    seaGrad.addColorStop(0, "#1d4969");
    seaGrad.addColorStop(1, "#173b56");
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    const buildingById = new Map<number, Building>();
    for (const b of state.buildings) {
      buildingById.set(b.id, b);
    }

    const showTerritory =
      overlay.selectedTool !== null && overlay.selectedTool !== "demolish";

    // Draw terrain tiles in painter's order (diagonal scanlines)
    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile) continue;
        this.drawTerrainTile(ctx, state, tile, timeMs, showTerritory);
      }
    }

    // Draw radius ring for preview or selected service building
    this.drawRadiusHints(ctx, state, overlay, buildingById);

    // Draw roads first so buildings sit neatly above road connections
    for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!tile || tile.buildingId === null) continue;
        const b = buildingById.get(tile.buildingId);
        if (b?.type === "road") {
          this.drawRoad(ctx, state, b, buildingById);
        }
      }
    }

    // Collect depth-sorted drawables: trees, buildings, carts, trader ship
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
            draw: () => this.drawForest(ctx, tile, timeMs),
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

    // Draw build/demolish ghost preview on top
    if (overlay.previewPos && overlay.selectedTool) {
      this.drawPreview(ctx, state, overlay.selectedTool, overlay.previewPos, timeMs);
    }

    // Gentle atmospheric warm sunlight tint if drought is active
    if (state.droughtTicksRemaining > 0) {
      ctx.restore();
      ctx.fillStyle = "rgba(235, 175, 70, 0.08)";
      ctx.fillRect(0, 0, width, height);
      return;
    }

    ctx.restore();
  }

  private drawTerrainTile(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    tile: Tile,
    timeMs: number,
    showTerritory: boolean,
  ): void {
    const pos = gridToWorld(tile.x, tile.y);
    const elevPx = tile.elevation * 4;
    const topY = pos.y - elevPx;

    if (tile.terrain === "deep_water" || tile.terrain === "shallow_water") {
      const wave = Math.sin(timeMs * 0.0022 + tile.x * 0.7 + tile.y * 0.5) * 0.5 + 0.5;
      const fill =
        tile.terrain === "deep_water"
          ? wave > 0.5
            ? "#24597d"
            : "#215375"
          : wave > 0.5
            ? "#3c88a6"
            : "#367f9c";

      this.fillDiamond(ctx, pos.x, pos.y, fill);

      // Subtle sunlit wave shimmer
      if ((tile.x + tile.y + tile.variant) % 3 === 0) {
        ctx.strokeStyle =
          tile.terrain === "shallow_water"
            ? "rgba(225, 248, 255, 0.28)"
            : "rgba(180, 225, 245, 0.16)";
        ctx.lineWidth = 1.2;
        const shift = Math.sin(timeMs * 0.002 + tile.x) * 3;
        ctx.beginPath();
        ctx.moveTo(pos.x - 9 + shift, pos.y);
        ctx.quadraticCurveTo(pos.x + shift, pos.y - 2.5, pos.x + 9 + shift, pos.y);
        ctx.stroke();
      }
      return;
    }

    // Draw subtle cliff/earth sides for elevated land tiles bordering lower tiles
    const southEast = getTile(state, tile.x + 1, tile.y);
    const southWest = getTile(state, tile.x, tile.y + 1);
    const seElev = (southEast?.elevation ?? 0) * 4;
    const swElev = (southWest?.elevation ?? 0) * 4;

    if (elevPx > swElev) {
      ctx.fillStyle = tile.terrain === "sand" ? "#b89b63" : "#6c5d43";
      ctx.beginPath();
      ctx.moveTo(pos.x - TILE_W / 2, topY);
      ctx.lineTo(pos.x, topY + TILE_H / 2);
      ctx.lineTo(pos.x, pos.y - swElev + TILE_H / 2);
      ctx.lineTo(pos.x - TILE_W / 2, pos.y - swElev);
      ctx.closePath();
      ctx.fill();
    }

    if (elevPx > seElev) {
      ctx.fillStyle = tile.terrain === "sand" ? "#a68952" : "#564934";
      ctx.beginPath();
      ctx.moveTo(pos.x, topY + TILE_H / 2);
      ctx.lineTo(pos.x + TILE_W / 2, topY);
      ctx.lineTo(pos.x + TILE_W / 2, pos.y - seElev);
      ctx.lineTo(pos.x, pos.y - seElev + TILE_H / 2);
      ctx.closePath();
      ctx.fill();
    }

    // Top surface color with natural sunlit variation
    let topColor: string;
    if (tile.terrain === "sand") {
      const sandPalette = ["#dec68c", "#d8bf84", "#e2cb93", "#d4ba7e"];
      topColor = sandPalette[tile.variant % sandPalette.length] ?? "#dec68c";
    } else if (tile.terrain === "forest") {
      const forestPalette = ["#648e48", "#5e8743", "#6a954d", "#5a8240"];
      topColor = forestPalette[tile.variant % forestPalette.length] ?? "#648e48";
    } else {
      const grassPalette = ["#7ba954", "#81b059", "#75a34e", "#85b35d"];
      topColor = grassPalette[tile.variant % grassPalette.length] ?? "#7ba954";
    }

    this.fillDiamond(ctx, pos.x, topY, topColor);

    // Soft grid outline for crisp isometric readability
    ctx.strokeStyle = "rgba(42, 62, 32, 0.14)";
    ctx.lineWidth = 0.8;
    this.strokeDiamond(ctx, pos.x, topY);

    // Subtle meadow flower / pebble detail on empty grass
    if (tile.terrain === "grass" && tile.buildingId === null && tile.variant === 2) {
      ctx.fillStyle = "rgba(247, 232, 148, 0.7)";
      ctx.fillRect(pos.x - 5, topY - 2, 2, 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
      ctx.fillRect(pos.x + 6, topY + 2, 2, 2);
    }

    // Shoreline foam highlight if adjacent to water
    const hasWaterNeighbor =
      isWaterTile(getTile(state, tile.x + 1, tile.y)) ||
      isWaterTile(getTile(state, tile.x, tile.y + 1)) ||
      isWaterTile(getTile(state, tile.x - 1, tile.y)) ||
      isWaterTile(getTile(state, tile.x, tile.y - 1));
    if (hasWaterNeighbor && tile.terrain === "sand") {
      const foam = 0.25 + 0.15 * Math.sin(timeMs * 0.003 + tile.x + tile.y);
      ctx.strokeStyle = `rgba(240, 252, 255, ${foam.toFixed(2)})`;
      ctx.lineWidth = 1.6;
      this.strokeDiamond(ctx, pos.x, pos.y + 1);
    }

    // Highlight buildable territory gently when placing a building
    if (showTerritory && isLandTile(tile) && tile.buildingId === null) {
      if (isWithinTerritory(state, tile.x, tile.y)) {
        this.fillDiamond(ctx, pos.x, topY, "rgba(255, 248, 210, 0.12)");
      } else {
        this.fillDiamond(ctx, pos.x, topY, "rgba(20, 35, 50, 0.22)");
      }
    }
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
      ctx.scale(1, 0.5); // isometric ellipse projection
      ctx.beginPath();
      ctx.arc(0, 0, radius * (TILE_W * 0.72), 0, Math.PI * 2);
      ctx.fillStyle = color.replace("ALPHA", "0.11");
      ctx.fill();
      ctx.strokeStyle = color.replace("ALPHA", "0.65");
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
        if (r) drawCircle(b.x, b.y, r, "rgba(255, 224, 130, ALPHA)");
      }
    }

    if (
      overlay.previewPos &&
      overlay.selectedTool &&
      overlay.selectedTool !== "demolish"
    ) {
      const def = BUILDING_DEFS[overlay.selectedTool];
      const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
      if (r) drawCircle(overlay.previewPos.x, overlay.previewPos.y, r, "rgba(155, 240, 170, ALPHA)");
    }
  }

  private drawRoad(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    road: Building,
    buildingById: Map<number, Building>,
  ): void {
    const tile = getTile(state, road.x, road.y);
    const elev = (tile?.elevation ?? 2) * 4;
    const c = gridToWorld(road.x, road.y);
    const cy = c.y - elev;

    const isRoadLike = (dx: number, dy: number): boolean => {
      const nt = getTile(state, road.x + dx, road.y + dy);
      if (!nt || nt.buildingId === null) return false;
      const nb = buildingById.get(nt.buildingId);
      return nb !== undefined && nb.type !== undefined;
    };

    ctx.save();
    ctx.strokeStyle = "#b79b6f";
    ctx.lineCap = "round";
    ctx.lineWidth = 10;

    // Central cobble patch
    ctx.fillStyle = "#c8ae82";
    ctx.beginPath();
    ctx.ellipse(c.x, cy, 8, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const neighbors: Array<[number, number, number, number]> = [
      [0, -1, TILE_W / 4, -TILE_H / 4],
      [1, 0, TILE_W / 4, TILE_H / 4],
      [0, 1, -TILE_W / 4, TILE_H / 4],
      [-1, 0, -TILE_W / 4, -TILE_H / 4],
    ];

    for (const [dx, dy, ox, oy] of neighbors) {
      if (isRoadLike(dx, dy)) {
        ctx.beginPath();
        ctx.moveTo(c.x, cy);
        ctx.lineTo(c.x + ox, cy + oy);
        ctx.stroke();

        // Warm lighter center track
        ctx.strokeStyle = "#d9c29a";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(c.x, cy);
        ctx.lineTo(c.x + ox, cy + oy);
        ctx.stroke();
        ctx.strokeStyle = "#b79b6f";
        ctx.lineWidth = 10;
      }
    }
    ctx.restore();
  }

  private drawForest(ctx: CanvasRenderingContext2D, tile: Tile, timeMs: number): void {
    const pos = gridToWorld(tile.x, tile.y);
    const baseY = pos.y - tile.elevation * 4;
    const sway = Math.sin(timeMs * 0.0016 + tile.x * 1.1 + tile.y * 0.7) * 1.1;

    const offsets = [
      { ox: -10, oy: -2, scale: 0.92 },
      { ox: 9, oy: -1, scale: 0.85 },
      { ox: 0, oy: 4, scale: 1.05 },
    ];

    for (let i = 0; i < offsets.length; i++) {
      const o = offsets[i]!;
      const tx = pos.x + o.ox;
      const ty = baseY + o.oy;
      const s = o.scale;

      // Ground shadow
      ctx.fillStyle = "rgba(28, 46, 22, 0.25)";
      ctx.beginPath();
      ctx.ellipse(tx + 2, ty + 2, 7 * s, 3.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      // Trunk
      ctx.fillStyle = "#5c3d25";
      ctx.fillRect(tx - 1.5 * s, ty - 7 * s, 3 * s, 8 * s);

      // Layered cozy pine/oak canopy
      if ((tile.variant + i) % 2 === 0) {
        // Pine tree
        ctx.fillStyle = "#2d5f34";
        ctx.beginPath();
        ctx.moveTo(tx + sway, ty - 24 * s);
        ctx.lineTo(tx - 9 * s, ty - 6 * s);
        ctx.lineTo(tx + 9 * s, ty - 6 * s);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#3f7b42";
        ctx.beginPath();
        ctx.moveTo(tx + sway, ty - 24 * s);
        ctx.lineTo(tx - 6 * s, ty - 13 * s);
        ctx.lineTo(tx + 7 * s, ty - 12 * s);
        ctx.closePath();
        ctx.fill();
      } else {
        // Broadleaf oak
        ctx.fillStyle = "#3a6e37";
        ctx.beginPath();
        ctx.arc(tx + sway * 0.6, ty - 14 * s, 8.5 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#549147";
        ctx.beginPath();
        ctx.arc(tx - 2 + sway * 0.6, ty - 16 * s, 6 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    b: Building,
    timeMs: number,
    isSelected: boolean,
  ): void {
    const pos = gridToWorld(b.x, b.y);
    const elev = b.type === "kontor" ? 4 : 8;
    const cx = pos.x;
    const cy = pos.y - elev;

    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = "#ffdf7e";
      ctx.lineWidth = 2.6;
      this.strokeDiamond(ctx, cx, cy);
      ctx.restore();
    }

    switch (b.type) {
      case "kontor":
        this.drawKontor(ctx, cx, cy);
        break;
      case "house":
        this.drawHouse(ctx, cx, cy, b.tier, timeMs);
        break;
      case "woodcutter":
        this.drawWoodcutter(ctx, cx, cy);
        break;
      case "fishery":
        this.drawFishery(ctx, cx, cy, timeMs);
        break;
      case "sheep_farm":
        this.drawSheepFarm(ctx, cx, cy, timeMs);
        break;
      case "weaver":
        this.drawWeaver(ctx, cx, cy, timeMs);
        break;
      case "market":
        this.drawMarket(ctx, cx, cy);
        break;
      case "chapel":
        this.drawChapel(ctx, cx, cy);
        break;
      case "fire_station":
        this.drawFireStation(ctx, cx, cy);
        break;
      case "healer":
        this.drawHealer(ctx, cx, cy);
        break;
      case "road":
        break;
    }

    // Active status overlays (fire, illness, pause, waiting goods)
    if (b.onFire) {
      this.drawFireEffect(ctx, cx, cy - 18, timeMs);
    } else if (b.sick) {
      const pulse = 0.8 + 0.2 * Math.sin(timeMs * 0.008);
      ctx.save();
      ctx.translate(cx, cy - 34);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = "#2d7a4f";
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-5, -2, 10, 4);
      ctx.fillRect(-2, -5, 4, 10);
      ctx.restore();
    } else if (b.paused) {
      ctx.fillStyle = "rgba(35, 28, 22, 0.78)";
      ctx.beginPath();
      ctx.arc(cx, cy - 30, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f4d786";
      ctx.fillRect(cx - 3.5, cy - 34, 2.5, 8);
      ctx.fillRect(cx + 1, cy - 34, 2.5, 8);
    }

    // Small crate dot when producer has buffered output ready for pickup
    if (b.outputBuffer > 0) {
      ctx.fillStyle = "#d99a3e";
      ctx.strokeStyle = "#4d2f14";
      ctx.lineWidth = 1;
      for (let i = 0; i < Math.min(3, b.outputBuffer); i++) {
        ctx.fillRect(cx + 12 + i * 4, cy + 3 - i * 2, 4.5, 4.5);
        ctx.strokeRect(cx + 12 + i * 4, cy + 3 - i * 2, 4.5, 4.5);
      }
    }
  }

  private drawIsoBox(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    height: number,
    leftColor: string,
    rightColor: string,
    roofColor: string,
    gabled = true,
  ): void {
    // Shadow
    ctx.fillStyle = "rgba(22, 28, 20, 0.22)";
    ctx.beginPath();
    ctx.ellipse(cx + 3, cy + 3, hw * 1.15, hh * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Left wall
    ctx.fillStyle = leftColor;
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx, cy + hh - height);
    ctx.lineTo(cx - hw, cy - height);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#4f3723";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Right wall
    ctx.fillStyle = rightColor;
    ctx.beginPath();
    ctx.moveTo(cx, cy + hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx + hw, cy - height);
    ctx.lineTo(cx, cy + hh - height);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (gabled) {
      const peakY = cy - height - hh * 1.35;
      // Left roof slope
      ctx.fillStyle = roofColor;
      ctx.beginPath();
      ctx.moveTo(cx - hw - 2, cy - height + 1);
      ctx.lineTo(cx, cy + hh - height + 1);
      ctx.lineTo(cx, peakY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Right roof slope (slightly darker shade)
      ctx.fillStyle = this.darkenHex(roofColor, 0.84);
      ctx.beginPath();
      ctx.moveTo(cx + hw + 2, cy - height + 1);
      ctx.lineTo(cx, cy + hh - height + 1);
      ctx.lineTo(cx, peakY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Flat roof
      ctx.fillStyle = roofColor;
      ctx.beginPath();
      ctx.moveTo(cx, cy - hh - height);
      ctx.lineTo(cx + hw, cy - height);
      ctx.lineTo(cx, cy + hh - height);
      ctx.lineTo(cx - hw, cy - height);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawKontor(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    // Stone harbor quay
    this.drawIsoBox(ctx, cx, cy + 5, 28, 14, 5, "#a7a092", "#8e8677", "#bfb7a7", false);
    // Main timber warehouse
    this.drawIsoBox(ctx, cx - 2, cy - 1, 20, 10, 16, "#e8d9bc", "#d2bf9e", "#8f4b2c", true);
    // Wooden harbor crane
    ctx.strokeStyle = "#5c3b1e";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx + 14, cy + 3);
    ctx.lineTo(cx + 14, cy - 15);
    ctx.lineTo(cx + 24, cy - 10);
    ctx.stroke();
    // Golden harbor flag on ridge
    ctx.strokeStyle = "#4d341d";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 2, cy - 30);
    ctx.lineTo(cx - 2, cy - 41);
    ctx.stroke();
    ctx.fillStyle = "#e6b647";
    ctx.beginPath();
    ctx.moveTo(cx - 2, cy - 41);
    ctx.lineTo(cx + 9, cy - 37);
    ctx.lineTo(cx - 2, cy - 33);
    ctx.closePath();
    ctx.fill();
  }

  private drawHouse(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    tier: 1 | 2 | 3,
    timeMs: number,
  ): void {
    if (tier === 1) {
      // Pionier cottage: cozy thatched roof
      this.drawIsoBox(ctx, cx, cy + 2, 14, 7.5, 10, "#ebdcb9", "#d6c39c", "#caa65a", true);
    } else if (tier === 2) {
      // Siedler house: half-timbered with terracotta roof
      this.drawIsoBox(ctx, cx, cy + 2, 16, 8.5, 14, "#f1e6cc", "#dacba9", "#b95335", true);
      // Half-timber cross beams
      ctx.strokeStyle = "#614129";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 4);
      ctx.lineTo(cx - 2, cy + 1);
      ctx.moveTo(cx + 2, cy + 1);
      ctx.lineTo(cx + 12, cy - 4);
      ctx.stroke();
      this.drawChimneySmoke(ctx, cx + 4, cy - 23, timeMs);
    } else {
      // Bürger house: tall patrician townhouse with rich red roof & golden windows
      this.drawIsoBox(ctx, cx, cy + 2, 18, 9.5, 20, "#f5ecd8", "#dfd2b5", "#a3362a", true);
      ctx.fillStyle = "#f4c96b";
      ctx.fillRect(cx - 10, cy - 9, 3.5, 4.5);
      ctx.fillRect(cx + 6, cy - 9, 3.5, 4.5);
      this.drawChimneySmoke(ctx, cx + 5, cy - 30, timeMs);
    }
  }

  private drawWoodcutter(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    this.drawIsoBox(ctx, cx - 3, cy + 1, 13, 7, 10, "#9d7248", "#805a37", "#6b4a2b", true);
    // Stacked logs beside cabin
    ctx.fillStyle = "#8a5a32";
    ctx.strokeStyle = "#4a2e16";
    ctx.lineWidth = 0.9;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(cx + 12, cy + 3 - i * 3, 5, 2.2, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawFishery(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    timeMs: number,
  ): void {
    // Wooden pier planks
    this.drawIsoBox(ctx, cx + 4, cy + 6, 18, 9, 3, "#8b643f", "#735131", "#a97d52", false);
    // Fisherman shack
    this.drawIsoBox(ctx, cx - 3, cy, 12, 6.5, 10, "#c8a374", "#ab8759", "#607b8a", true);
    // Bobbing rowboat nearby
    const bob = Math.sin(timeMs * 0.004 + cx) * 1.4;
    ctx.fillStyle = "#7b4f2b";
    ctx.beginPath();
    ctx.ellipse(cx + 14, cy + 12 + bob, 7, 3.2, -0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawSheepFarm(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    timeMs: number,
  ): void {
    // Fenced paddock diamond
    ctx.strokeStyle = "#8a623c";
    ctx.lineWidth = 1.6;
    this.strokeDiamond(ctx, cx, cy + 1);
    // Small cozy barn on back corner
    this.drawIsoBox(ctx, cx - 6, cy - 5, 11, 5.5, 9, "#e6d8bc", "#cfc0a3", "#b85c3a", true);
    // Animated grazing sheep
    const hop = Math.sin(timeMs * 0.003 + cx) * 1.5;
    const sheepPositions = [
      { sx: cx + 7 + hop, sy: cy + 3 },
      { sx: cx - 3 - hop * 0.6, sy: cy + 6 },
      { sx: cx + 11, sy: cy - 2 + hop * 0.5 },
    ];
    for (const s of sheepPositions) {
      ctx.fillStyle = "#f7f4ec";
      ctx.beginPath();
      ctx.ellipse(s.sx, s.sy, 4, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#3c352f";
      ctx.beginPath();
      ctx.arc(s.sx + 3.2, s.sy - 0.5, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawWeaver(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    timeMs: number,
  ): void {
    this.drawIsoBox(ctx, cx - 1, cy + 1, 16, 8.5, 13, "#efe4cd", "#d8caaf", "#5d6f8b", true);
    // Fluttering cloth banner
    const flutter = Math.sin(timeMs * 0.005) * 1.6;
    ctx.fillStyle = "#d95b43";
    ctx.fillRect(cx + 12, cy - 8, 5, 8 + flutter * 0.4);
    ctx.fillStyle = "#f2cf66";
    ctx.fillRect(cx + 17, cy - 6, 4, 7 - flutter * 0.4);
  }

  private drawMarket(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    // Cobblestone square base
    this.fillDiamond(ctx, cx, cy + 1, "#c8bca6");
    ctx.strokeStyle = "#8f836e";
    ctx.lineWidth = 1;
    this.strokeDiamond(ctx, cx, cy + 1);

    // Market awnings (red-cream & blue-cream)
    this.drawIsoBox(ctx, cx - 10, cy - 2, 8, 4.5, 7, "#d9c29c", "#bfa882", "#c84736", true);
    this.drawIsoBox(ctx, cx + 10, cy - 1, 8, 4.5, 7, "#d9c29c", "#bfa882", "#3a6ea5", true);

    // Stone well in center
    ctx.fillStyle = "#8a857c";
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 5.5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3c88a6";
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3.5, 3.2, 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawChapel(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    // Stone nave
    this.drawIsoBox(ctx, cx + 2, cy + 2, 16, 8.5, 14, "#e6dfd1", "#cec6b6", "#9e4934", true);
    // Tall stone bell tower
    this.drawIsoBox(ctx, cx - 9, cy - 2, 7.5, 4.5, 24, "#ece6da", "#d4ccb9", "#7b3d2d", true);
    // Small golden spire cross
    ctx.strokeStyle = "#e6b84c";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy - 32);
    ctx.lineTo(cx - 9, cy - 41);
    ctx.moveTo(cx - 12, cy - 38);
    ctx.lineTo(cx - 6, cy - 38);
    ctx.stroke();
  }

  private drawFireStation(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    this.drawIsoBox(ctx, cx, cy + 2, 16, 8.5, 13, "#f0e3cc", "#d9c9ae", "#c63c2c", true);
    // Watchtower
    this.drawIsoBox(ctx, cx + 8, cy - 2, 6, 3.5, 20, "#a87447", "#8c5d36", "#b03224", true);
    // Water barrels out front
    ctx.fillStyle = "#488ab0";
    ctx.beginPath();
    ctx.arc(cx - 12, cy + 5, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawHealer(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    this.drawIsoBox(ctx, cx, cy + 2, 16, 8.5, 13, "#f6f3eb", "#e3ded2", "#3a7d5c", true);
    // Green apothecary emblem on front
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx, cy - 8, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2f855a";
    ctx.fillRect(cx - 3.2, cy - 9.2, 6.4, 2.4);
    ctx.fillRect(cx - 1.2, cy - 11.2, 2.4, 6.4);
  }

  private drawChimneySmoke(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    timeMs: number,
  ): void {
    for (let i = 0; i < 3; i++) {
      const phase = ((timeMs * 0.0007 + i * 0.33) % 1);
      const px = x + Math.sin(phase * 5) * 3;
      const py = y - phase * 16;
      ctx.fillStyle = `rgba(245, 245, 245, ${(1 - phase) * 0.42})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.2 + phase * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawFireEffect(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    timeMs: number,
  ): void {
    const flicker = Math.sin(timeMs * 0.018) * 3;
    ctx.save();
    ctx.fillStyle = "rgba(235, 82, 24, 0.88)";
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy + 6);
    ctx.quadraticCurveTo(cx - 5, cy - 12 - flicker, cx, cy - 18 - flicker);
    ctx.quadraticCurveTo(cx + 6, cy - 10 + flicker, cx + 9, cy + 6);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(255, 214, 72, 0.92)";
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy + 6);
    ctx.quadraticCurveTo(cx, cy - 9 - flicker * 0.6, cx + 4, cy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawCart(ctx: CanvasRenderingContext2D, cart: Cart): void {
    const pos = gridToWorld(cart.x, cart.y);
    const cy = pos.y - 8;

    // Cart shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.beginPath();
    ctx.ellipse(pos.x, cy + 2, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wooden cart bed
    ctx.fillStyle = "#8a5a2d";
    ctx.strokeStyle = "#422710";
    ctx.lineWidth = 1;
    ctx.fillRect(pos.x - 5, cy - 4, 10, 5);
    ctx.strokeRect(pos.x - 5, cy - 4, 10, 5);

    // Cargo crate when carrying goods home
    if (cart.amount > 0) {
      ctx.fillStyle = cart.good === "fish" ? "#68a3c4" : cart.good === "cloth" ? "#d65a47" : "#e2b254";
      ctx.fillRect(pos.x - 3, cy - 8, 6, 4.5);
    }

    // Tiny cart pusher dot
    ctx.fillStyle = "#f2d2a9";
    ctx.beginPath();
    ctx.arc(pos.x + 6, cy - 5, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawTraderShip(
    ctx: CanvasRenderingContext2D,
    tx: number,
    ty: number,
    timeMs: number,
  ): void {
    const pos = gridToWorld(tx, ty);
    const bob = Math.sin(timeMs * 0.003) * 2.2;
    const cx = pos.x;
    const cy = pos.y + bob;

    // Gentle water wake
    ctx.strokeStyle = "rgba(230, 248, 255, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 7, 24, 9, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Wooden ship hull
    ctx.fillStyle = "#7a4a24";
    ctx.strokeStyle = "#3f2410";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy - 2);
    ctx.lineTo(cx + 22, cy - 2);
    ctx.lineTo(cx + 15, cy + 9);
    ctx.lineTo(cx - 15, cy + 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Mast
    ctx.strokeStyle = "#4d2f16";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy - 34);
    ctx.stroke();

    // Billowing warm cream sail with golden crown stripe
    ctx.fillStyle = "#f6eed8";
    ctx.strokeStyle = "#9c8867";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy - 28);
    ctx.quadraticCurveTo(cx + 2, cy - 31, cx + 14, cy - 28);
    ctx.quadraticCurveTo(cx + 18, cy - 16, cx + 12, cy - 7);
    ctx.quadraticCurveTo(cx, cy - 10, cx - 12, cy - 7);
    ctx.quadraticCurveTo(cx - 8, cy - 17, cx - 14, cy - 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Decorative gold stripe on sail
    ctx.fillStyle = "#d99d32";
    ctx.fillRect(cx - 7, cy - 20, 14, 4);

    // Pennant on top
    ctx.fillStyle = "#c84630";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 34);
    ctx.lineTo(cx + 11, cy - 31);
    ctx.lineTo(cx, cy - 28);
    ctx.closePath();
    ctx.fill();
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
      ctx.lineWidth = 2.2;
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
    ctx.lineWidth = 2.2;
    this.strokeDiamond(ctx, world.x, topY);

    if (tool !== "road") {
      ctx.save();
      ctx.globalAlpha = 0.72;
      const ghost: Building = {
        id: -1,
        type: tool,
        x: pos.x,
        y: pos.y,
        outputBuffer: 0,
        productionProgress: 0,
        efficiency: 1,
        tier: 1,
        residents: 0,
        satisfaction: 100,
        upgradeProgress: 0,
        onFire: false,
        fireTicks: 0,
        sick: false,
        sickTicks: 0,
        paused: false,
      };
      this.drawBuilding(ctx, ghost, timeMs, false);
      ctx.restore();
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

  private darkenHex(hex: string, factor: number): string {
    const clean = hex.replace("#", "");
    if (clean.length !== 6) return hex;
    const r = Math.max(0, Math.floor(parseInt(clean.slice(0, 2), 16) * factor));
    const g = Math.max(0, Math.floor(parseInt(clean.slice(2, 4), 16) * factor));
    const b = Math.max(0, Math.floor(parseInt(clean.slice(4, 6), 16) * factor));
    return `rgb(${r}, ${g}, ${b})`;
  }
}

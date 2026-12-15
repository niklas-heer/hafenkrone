import type { GameState, GridPos, TerrainType } from "../engine/types.ts";
import { traceContours } from "./atlasChart.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { DE } from "../i18n/de.ts";
import { VIEW } from "../i18n/islandView.ts";
import { icon } from "./icons.ts";
import { buildingCenterOf, productionStatus, statusTone } from "./advice.ts";
import { productionStatusText } from "./format.ts";

export type Visit = "walk" | "cart" | "orbit" | "bay";
export interface VisitView {
  title: string;
  mode: Visit;
  paused: boolean;
}
export interface ViewPoint {
  x: number;
  y: number;
  yaw: number;
  distance: number;
  pedestrians: boolean;
}

export function concerns(state: GameState) {
  const issues = [];
  for (const b of state.buildings) {
    if (b.type === "road") continue;
    const status = productionStatus(state, b);
    if (!b.sick && statusTone(status) !== "bad") continue;
    issues.push({
      b,
      priority: b.onFire ? 0 : b.sick ? 1 : status === "unreachable" ? 2 : status === "no_input_stock" ? 3 : 4,
      text: b.sick && !b.onFire ? VIEW.illness : productionStatusText(status, b.type),
    });
  }
  return issues.sort((a, b) => a.priority - b.priority);
}

export function renderIslandView(state: GameState, point: ViewPoint) {
  const problems = concerns(state);
  const tour = (
    id: Visit,
    label: string,
    available: boolean,
    hint: string,
    art: "people" | "eye" | "handcart" | "fish",
  ) =>
    `<button class="btn ${id === "orbit" ? "btn-teal" : ""}" data-action="visit" data-id="${id}" ${available ? "" : "disabled"}>${icon(art)}${label}</button>${available ? "" : `<small>${hint}</small>`}`;
  return `<div class="island-grid"><div class="island-paper">
  <button class="island-map" aria-label="${VIEW.cursor}" data-action="chart-jump"><canvas width="840" height="840"></canvas></button>
  <div class="island-key"><span>${icon("anchor")}${VIEW.harbor}</span><span><i class="map-frame"></i>${VIEW.location}</span>${problems.length ? `<span><i class="map-incident"></i>${VIEW.trouble}</span>` : ""}</div>
  <p>${VIEW.mapHint}</p>
 </div><section class="island-tours"><h3>${VIEW.watch}</h3>${state.speed === 0 ? `<small class="visit-resume">${VIEW.restart}</small>` : ""}
 ${tour("orbit", VIEW.tour, true, "", "eye")}
 ${tour("bay", VIEW.whales, true, "", "fish")}
 ${tour("walk", VIEW.wander, point.pedestrians, VIEW.wait, "people")}
 ${tour("cart", VIEW.ride, state.carts.length > 0, VIEW.noCart, "handcart")}
 ${problems.length ? `<h3>${VIEW.trouble} · ${problems.length}</h3>` : ""}
 <div class="island-list">${problems.map(({ b, text }) => `<button data-action="chart-focus" data-id="${b.id}"><i class="map-incident"></i><span><b>${DE.buildings[b.type].name}</b><small>${text}</small></span>${icon("pin")}</button>`).join("")}</div></section></div>`;
}

export function chartPoint(state: GameState, px: number, py: number): GridPos {
  const tile = (p: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(p * n)));
  return { x: tile(px, state.mapWidth), y: tile(py, state.mapHeight) };
}

// Plot the saved tiles, so forests also reflect what the player cleared.
// Reuse the paper chart's smoothed contours and only redraw the cursor when
// navigating with the keyboard. The game stays paused while the map is open.
function paintTerrain(c: CanvasRenderingContext2D, s: GameState, dx: number, dy: number) {
  const w = c.canvas.width;
  const sea = c.createRadialGradient(w / 2, w / 2, w * 0.25, w / 2, w / 2, w * 0.7);
  sea.addColorStop(0, "#337a81");
  sea.addColorStop(1, "#10374a");
  c.fillStyle = sea;
  c.fillRect(0, 0, w, w);
  const contour = (pred: (t: TerrainType) => boolean) =>
    new Path2D(
      traceContours(
        s.mapWidth,
        s.mapHeight,
        (x, y) => pred(s.tiles[y * s.mapWidth + x]!.terrain),
        (x, y) => ({ x: x * dx, y: y * dy }),
      ),
    );
  const layer = (path: Path2D, fill: string | CanvasGradient, stroke: string, width: number) => {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke(path);
    c.fillStyle = fill;
    c.fill(path, "evenodd");
  };
  c.lineJoin = "round";
  layer(
    contour((t) => t !== "deep_water"),
    "#4b9999",
    "#73cec638",
    8,
  );
  const land = contour((t) => !t.endsWith("water"));
  layer(land, "#efd08b", "#91dbca", 10);
  c.strokeStyle = "#fff4c2";
  c.lineWidth = 3;
  c.stroke(land);
  const grass = c.createLinearGradient(0, 0, w * 0.5, w);
  grass.addColorStop(0, "#bbcc84");
  grass.addColorStop(0.55, "#a1bb70");
  grass.addColorStop(1, "#8bab5e");
  layer(
    contour((t) => t === "grass" || t === "forest"),
    grass,
    "#d4c27c",
    2,
  );
  layer(
    contour((t) => t === "forest"),
    "#387254",
    "#5d8e56",
    3,
  );
  for (const t of s.tiles) {
    const x = (t.x + 0.5) * dx,
      y = (t.y + 0.5) * dy;
    if (t.terrain === "forest" && (t.x * 31 + t.y * 19 + t.variant) % 4 === 0) {
      const r = Math.min(dx * 0.82, 7);
      c.beginPath();
      c.moveTo(x - r, y + r * 0.7);
      c.lineTo(x, y - r * 1.6);
      c.lineTo(x + r, y + r * 0.7);
      c.fillStyle = "#204f43";
      c.fill();
      c.beginPath();
      c.moveTo(x - r, y + r * 0.42);
      c.lineTo(x, y - r * 1.6);
      c.lineTo(x, y + r * 0.16);
      c.fillStyle = "#7da761";
      c.fill();
    } else if (t.terrain === "deep_water" && (t.x * 47 + t.y * 23 + t.variant) % 137 === 0) {
      c.strokeStyle = "#b9ece646";
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(x - 9, y);
      c.quadraticCurveTo(x - 4, y + 4, x, y);
      c.quadraticCurveTo(x + 4, y + 4, x + 9, y);
      c.stroke();
    }
  }
  c.strokeStyle = "#fff6c128";
  c.lineWidth = 1;
  for (let i = 1; i < 10; i++) {
    c.beginPath();
    c.moveTo((i * w) / 10, 0);
    c.lineTo((i * w) / 10, w);
    c.moveTo(0, (i * w) / 10);
    c.lineTo(w, (i * w) / 10);
    c.stroke();
  }
  c.save();
  c.translate(w * 0.085, w * 0.085);
  c.strokeStyle = "#f8d993";
  c.lineWidth = 1.6;
  for (const r of [29, 34]) {
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const h = i % 2 ? 25 : 47;
    c.beginPath();
    c.moveTo(-7, -6);
    c.lineTo(0, -h);
    c.lineTo(7, -6);
    c.lineTo(0, 0);
    c.fillStyle = i === 0 ? "#faac64" : "#ffedbc";
    c.fill();
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(0, -h);
    c.lineTo(7, -6);
    c.fillStyle = "#aa743c";
    c.fill();
    c.rotate(Math.PI / 4);
  }
  c.restore();
}
const chartImages = new WeakMap<HTMLCanvasElement, ImageData>();

export function paintChart(canvas: HTMLCanvasElement, s: GameState, p: ViewPoint, aim?: GridPos) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const w = canvas.width,
    dx = w / s.mapWidth,
    dy = canvas.height / s.mapHeight;
  const dot = (x: number, y: number, r: number, color: string) => {
    c.beginPath();
    c.arc((x + 0.5) * dx, (y + 0.5) * dy, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
    c.strokeStyle = "#ffedbc";
    c.lineWidth = 3;
    c.stroke();
  };
  const cached = aim && chartImages.get(canvas);
  if (cached) c.putImageData(cached, 0, 0);
  else {
    paintTerrain(c, s, dx, dy);
    for (const b of s.buildings) {
      const size = BUILDING_DEFS[b.type].footprint;
      c.fillStyle =
        b.type === "road"
          ? "#ffeac4"
          : b.type === "house"
            ? "#ac4a2d"
            : b.type === "kontor"
              ? "#ffdb79"
              : "#53301f";
      c.fillRect(b.x * dx, b.y * dy, dx * size, dy * size);
      if (b.type !== "road") {
        c.strokeStyle = "#fae4ab";
        c.strokeRect(b.x * dx, b.y * dy, dx * size, dy * size);
      }
    }
    const k = buildingCenterOf(s.buildings.find((b) => b.type === "kontor")!);
    for (const { b } of concerns(s)) {
      const pos = buildingCenterOf(b);
      dot(pos.x, pos.y, 9, "#ae2419");
    }
    c.save();
    c.translate((p.x + 0.5) * dx, (p.y + 0.5) * dy);
    c.rotate(-p.yaw);
    const r = Math.max(24, p.distance * dx * 0.4);
    c.fillStyle = "#ffffff38";
    c.strokeStyle = "#ffffff";
    c.lineWidth = 4;
    c.beginPath();
    c.rect(-r, -r * 0.68, 2 * r, 1.36 * r);
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(-11, -r * 0.68);
    c.lineTo(0, -r * 0.68 - 13);
    c.lineTo(11, -r * 0.68);
    c.fillStyle = "white";
    c.fill();
    c.restore();
    dot(k.x, k.y, 19, "#132f38");
    c.fillStyle = "#ffe28d";
    c.font = "bold 27px system-ui";
    c.textAlign = "center";
    c.fillText("⚓︎", (k.x + 0.5) * dx, (k.y + 0.5) * dy + 9);
    chartImages.set(canvas, c.getImageData(0, 0, w, canvas.height));
  }
  if (aim) dot(aim.x, aim.y, 13, "#ed9e2e");
}

export function renderVisit(v: VisitView) {
  const btn = (id: string, label: string, art: Parameters<typeof icon>[0]) =>
    `<button data-action="visit-control" data-id="${id}" aria-label="${label}" title="${label}">${icon(art)}<span>${label}</span></button>`;
  return `<div class="bar visit-strip"><b>${v.title}</b>${btn("pause", v.paused ? VIEW.resume : VIEW.paused, v.paused ? "play" : "pause")}${btn("next", v.mode === "bay" ? VIEW.angle : VIEW.next, "skip")}${btn("stay", VIEW.stay, "pin")}${btn("exit", VIEW.exit, "close")}</div>`;
}

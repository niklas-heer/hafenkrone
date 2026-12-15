import { buildingCenter } from "../engine/pathfinding.ts";
import { getKontor, getBuildingAt } from "../engine/simulation.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { streetNetwork, isWorkingHub } from "../engine/streetNetwork.ts";
import type { Building, GameState, GridPos, RoadKind } from "../engine/types.ts";
import { DE } from "../i18n/de.ts";
import { VIEW } from "../i18n/islandView.ts";
import { icon } from "./icons.ts";

export function isAddress(b: Building) {
  return b.type === "house" || !!BUILDING_DEFS[b.type].produces;
}

type Grade = RoadKind | "missing";
const colors = { missing: "#aa372b", dirt: "#985116", stone: "#11506c" };

// Crop to the settlement. Roads leading into empty land shouldn't shrink every house.
export function streetBounds(s: GameState) {
  let left = s.mapWidth,
    right = 0,
    top = s.mapHeight,
    bottom = 0;
  for (const b of s.buildings) {
    if (b.type === "road") continue;
    const size = BUILDING_DEFS[b.type].footprint;
    left = Math.min(left, b.x);
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + size);
    bottom = Math.max(bottom, b.y + size);
  }
  const span = Math.min(s.mapWidth, s.mapHeight, Math.max(19, right - left + 6, bottom - top + 6));
  const start = (a: number, b: number, n: number) =>
    Math.max(0, Math.min(n - span, Math.floor((a + b - span) / 2)));
  return { x: start(left, right, s.mapWidth), y: start(top, bottom, s.mapHeight), span };
}

export function streetPoint(s: GameState, px: number, py: number): GridPos {
  const { x, y, span } = streetBounds(s);
  const local = (v: number) => Math.max(0, Math.min(span - 1, Math.floor(v * span)));
  return { x: x + local(px), y: y + local(py) };
}

/** Keep direct hits precise. On a near miss, offer the closest marked address within a finger's radius. */
export function streetHit(s: GameState, px: number, py: number, width: number) {
  const pos = streetPoint(s, px, py);
  const direct = getBuildingAt(s, pos.x, pos.y);
  if (direct && direct.type !== "road") return direct;
  const { x, y, span } = streetBounds(s);
  let nearest: Building | undefined;
  let best = (22 * span) / Math.max(1, width);
  for (const b of s.buildings) {
    if (!isAddress(b)) continue;
    const center = buildingCenter(b);
    const distance = Math.hypot(center.x + 0.5 - x - px * span, center.y + 0.5 - y - py * span);
    if (distance < best) {
      nearest = b;
      best = distance;
    }
  }
  return nearest;
}

function district(b: Building, k: Building) {
  const { x, y } = buildingCenter(b);
  const center = buildingCenter(k);
  const dx = x - center.x,
    dy = y - center.y;
  if (Math.hypot(dx, dy) < 7) return VIEW.nearQuay;
  return VIEW.district[(Math.round((Math.atan2(dy, dx) * 4) / Math.PI) + 8) % 8]!;
}

function addresses(s: GameState): { b: Building; grade: Grade }[] {
  const access = streetNetwork(s);
  return s.buildings
    .filter(isAddress)
    .map((b) => ({ b, grade: access(b, BUILDING_DEFS[b.type].footprint) ?? "missing" }));
}

export function streetGuide(s: GameState) {
  const rows = addresses(s);
  const quay = getKontor(s)!;
  const gaps = rows.filter((row) => row.grade === "missing");
  const dirt = rows.filter((row) => row.grade === "dirt");
  const summary = rows.length ? VIEW.network(rows.length - gaps.length, rows.length) : VIEW.streets;
  const section = (items: typeof rows, grade: Grade) =>
    items.length
      ? `<h3><i class="road-key ${grade}"></i>${VIEW[grade]} · ${items.length}</h3>
  <div class="island-list">${items
    .map(({ b }) => {
      const name = DE.buildings[b.type].name;
      const area = district(b, quay);
      return `<div class="street-entry"><button data-action="chart-focus" data-id="${b.id}" aria-label="${VIEW.openAddress(name, area)}">${icon("pin")}<span><b>${name}</b></span><small>${area}</small></button>
      <button data-action="chart-locate" data-id="${b.id}" aria-label="${VIEW.locate(name)}" title="${VIEW.locate(name)}">${icon("eye")}</button></div>`;
    })
    .join("")}</div>`
      : "";
  return `<section class="island-tours street-guide"><h3>${summary}</h3>
  ${rows.length ? `<div class="street-meter" aria-hidden="true">${(["stone", "dirt", "missing"] as const).map((grade) => `<i style="flex:${rows.filter((row) => row.grade === grade).length};background:${colors[grade]}"></i>`).join("")}</div>` : ""}
  <p>${rows.length ? VIEW.networkHelp : VIEW.noAddresses}</p>
  ${
    rows.length
      ? ""
      : `<button class="btn btn-teal" data-action="select-tool" data-tool="house" data-keep="1">${icon("pin")}${VIEW.startHouse}</button>
    <p>${VIEW.networkHelp}</p>
    <div class="road-examples"><span><i class="road-key dirt"></i>${DE.ui.dirtBonus}</span><span><i class="road-key stone"></i>${DE.ui.stoneBonus}</span></div>
    <small>${VIEW.planHint}</small>`
  }
  ${section(gaps, "missing")}${section(dirt, "dirt")}${rows.length && !gaps.length && !dirt.length ? `<p>${VIEW.noGaps}</p>` : ""}</section>`;
}

export function drawStreets(c: CanvasRenderingContext2D, s: GameState) {
  const { x, y, span } = streetBounds(s);
  const unit = c.canvas.width / span;
  const grades = new Map(addresses(s).map(({ b, grade }) => [b, grade]));
  c.save();
  c.scale(unit, unit);
  c.translate(-x, -y);
  c.fillStyle = "#fff6d854";
  c.fillRect(x, y, span, span);
  for (const b of s.buildings) {
    if (b.type !== "road") continue;
    c.fillStyle = b.roadKind === "stone" ? "#4187a1" : "#c5864a";
    c.fillRect(b.x, b.y, 1, 1);
    c.fillStyle = "#fff3cd";
    if (b.roadKind === "stone") c.fillRect(b.x + 0.32, b.y + 0.32, 0.36, 0.36);
    else {
      c.beginPath();
      c.arc(b.x + 0.5, b.y + 0.5, 0.13, 0, Math.PI * 2);
      c.fill();
    }
  }
  for (const b of s.buildings) {
    if (b.type === "road") continue;
    const grade = grades.get(b);
    const hub = isWorkingHub(b);
    const size = BUILDING_DEFS[b.type].footprint;
    c.save();
    c.translate(b.x + size / 2, b.y + size / 2);
    c.fillStyle = grade ? colors[grade] : hub ? "#153940" : "#96856b";
    c.strokeStyle = "#fff0c1";
    c.lineWidth = 0.09;
    c.beginPath();
    c.roundRect(-size / 2 + 0.06, -size / 2 + 0.06, size - 0.12, size - 0.12, 0.26);
    c.fill();
    c.stroke();
    if (grade || hub) {
      c.lineCap = "round";
      c.lineJoin = "round";
      c.strokeStyle = hub ? "#ffdb79" : "#fff7dd";
      c.lineWidth = 0.18;
      c.beginPath();
      if (hub) {
        c.moveTo(0, -0.52);
        c.lineTo(0, 0.64);
        c.moveTo(-0.38, -0.16);
        c.lineTo(0.38, -0.16);
        c.moveTo(-0.63, 0.19);
        c.quadraticCurveTo(0, 1.08, 0.63, 0.19);
        c.moveTo(0.23, -0.56);
        c.arc(0, -0.56, 0.23, 0, Math.PI * 2);
      } else if (grade === "missing") {
        c.moveTo(0, -0.48);
        c.lineTo(0, 0.06);
        c.moveTo(0, 0.44);
        c.lineTo(0, 0.46);
      } else {
        const line = (z: number) => {
          c.moveTo(-0.44, z);
          c.lineTo(0.44, z);
        };
        if (grade === "stone") {
          line(-0.23);
          line(0.23);
        } else line(0);
      }
      c.stroke();
    }
    c.restore();
  }
  c.restore();
}

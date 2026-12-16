import { region } from "../i18n/locale.ts";
/** Shared view helpers: escaping, resource chips, thumbnails and advice wording. */
import { BUILDING_DEFS, TICK_MS } from "../engine/buildings.ts";
import type { GameState, BuildingType, CitizenTier, GoodType } from "../engine/types.ts";
import { DE, formatClock, formatNumber } from "../i18n/de.ts";
import { canAfford, producerOf, type Advice, type CostLine, type GoalAction, type PreviewNote, type ProductionStatus, type ResourceKey } from "./advice.ts";
import { icon, type IconName } from "./icons.ts";

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export const RESOURCE_ICONS: Record<ResourceKey, IconName> = {
  gold: "coin",
  wood: "wood",
  tools: "tools",
  fish: "fish",
  wool: "wool",
  cloth: "cloth",
  grain: "grain",
  flour: "flour",
  bread: "bread",
  ore: "ore",
  apples: "apples",
  cider: "cider",
};

export function resourceName(res: ResourceKey): string {
  return res === "gold" ? DE.ui.gold : DE.goods[res];
}

export function goodIcon(good: GoodType, cls = ""): string {
  return icon(RESOURCE_ICONS[good], `res-icon res-${good} ${cls}`.trim());
}

export function coinIcon(cls = ""): string {
  return icon("coin", `res-icon res-gold ${cls}`.trim());
}

/** Painted sprite path for a building, or null when only a line icon exists. */
export function thumbnailSrc(type: BuildingType, tier: CitizenTier = 1): string | null {
  if (type === "road") return null;
  if (type === "house") return `/sprites/house_${tier}.webp`;
  return `/sprites/${type}.webp`;
}

export function buildingVisual(type: BuildingType, cls: string, tier: CitizenTier = 1): string {
  const src = thumbnailSrc(type, tier);
  if (src) return `<img class="${cls}" src="${src}" alt="" draggable="false" decoding="${cls === "dock-img" ? "sync" : "async"}" />`;
  return `<span class="${cls} ${cls}--icon">${icon("road")}</span>`;
}

/** Compact cost chips; a chip turns red with the shortfall when the stock is too low. */
export function costChips(lines: CostLine[], showMissing = false): string {
  return lines
    .map((line) => {
      const short = line.have < line.need;
      const missing = short && showMissing ? `<span class="chip-missing">${DE.placement.missing(line.need - line.have)}</span>` : "";
      return `<span class="cost-chip ${short ? "is-short" : ""}" title="${escapeHtml(resourceName(line.res))}">${icon(RESOURCE_ICONS[line.res], `res-icon res-${line.res}`)}<span class="num">${formatNumber(line.need)}</span>${missing}</span>`;
    })
    .join("");
}

export function rewardChips(reward: { gold: number; wood: number; tools: number }): string {
  const parts: string[] = [];
  if (reward.gold > 0) parts.push(`<span class="reward-chip">${coinIcon()}<span class="num">${formatNumber(reward.gold)}</span></span>`);
  if (reward.wood > 0) parts.push(`<span class="reward-chip">${goodIcon("wood")}<span class="num">${reward.wood}</span></span>`);
  if (reward.tools > 0) parts.push(`<span class="reward-chip">${goodIcon("tools")}<span class="num">${reward.tools}</span></span>`);
  return parts.join("");
}

function buildingName(value: number | string | undefined): string {
  const type = String(value ?? "") as BuildingType;
  return DE.buildings[type]?.name ?? "";
}

function goodName(value: number | string | undefined): string {
  const good = String(value ?? "") as GoodType;
  return DE.goods[good] ?? "";
}

const PER_MINUTE = new Intl.NumberFormat(region, { maximumFractionDigits: 1 });

/** Units a workshop makes per real minute at 1× speed and the given efficiency. */
export function unitsPerMinute(type: BuildingType, efficiency: number): number {
  const ticks = BUILDING_DEFS[type].productionTicks;
  if (!ticks) return 0;
  return (60_000 / (ticks * TICK_MS)) * efficiency;
}

/** German rate with at most one decimal (2,7). */
export function formatPerMinute(value: number): string {
  return PER_MINUTE.format(value);
}

/** One-line explanation of a workshop's state, naming the goods it makes or waits for. */
export function productionStatusText(status: ProductionStatus, type: BuildingType): string {
  const def = BUILDING_DEFS[type];
  const p = DE.production;
  const made = def.produces ? DE.goods[def.produces] : "";
  const input = def.consumes ? DE.goods[def.consumes] : "";
  switch (status) {
    case "storage_full":
      return p.storage_full(made);
    case "no_input_stock":
      return p.no_input_stock(input);
    case "incoming_input":
    case "awaiting_input":
      return p[status](input);
    case "drought":
      return p.drought(made);
    default:
      return p[status];
  }
}

export function supplyControls(state: GameState, advice: Advice): string {
  if (!advice.plan) return "";
  const steps = advice.plan.filter(step => step.target > 0).map(({type, count, target, add}) => {
    const name = DE.buildings[type].name;
    const label = escapeHtml(DE.advice.capacityCount(name, count, target));
    const content = `${buildingVisual(type, "supply-img")}<span>${escapeHtml(name)}</span>
      <strong class="num">${count}/${target}</strong>`;
    if (!add || !canAfford(state, type))
      return `<span class="supply-step" role="img" aria-label="${label}" title="${label}">${content}</span>`;
    const action = { kind: "tool", tool: type } as const;
    const primary = advice.action?.kind === "tool" && advice.action.tool === type;
    return `<button class="supply-step btn ${primary ? "btn-teal" : "btn-ghost"}" ${actionAttrs(action)} data-guided="1"
      aria-label="${escapeHtml(actionLabel(action))}. ${label}" title="${label}">${content}</button>`;
  });
  return `<div class="supply-plan">${steps.join("")}</div>`;
}

export function formatAdvice(advice: Advice): string {
  const p = advice.params ?? {};
  const num = (key: string): number => Number(p[key] ?? 0);
  const a = DE.advice;
  switch (advice.code) {
    case "under_construction":
      return a.under_construction({ name: buildingName(p.type) });
    case "unpause":
      return a.unpause({ name: buildingName(p.type) });
    case "more_houses":
      return a.more_houses({ missing: num("missing") });
    case "house_fill":
      return a.house_fill({ current: num("current"), target: num("target") });
    case "raise_satisfaction":
      return a.raise_satisfaction({ current: num("current"), target: num("target") });
    case "need_wood":
      return a.need_wood({ missing: num("missing") });
    case "need_tools":
      return a.need_tools({ missing: num("missing") });
    case "upgrading":
      return a.upgrading({ pct: num("pct") });
    case "buy_material":
      return a.buy_material(goodName(p.good), num("amount"));
    case "skip_order":
    case "stock_arriving":
    case "wait_material":
      return a[advice.code](goodName(p.good));
    case "input_wait":
    case "input_arriving":
    case "pickup":
    case "blocked_pickup":
    case "processing":
      return a[advice.code](goodName(p.good), buildingName(p.type));
    case "blocked_supply":
      return a.blocked_supply(buildingName(p.type));
    case "capacity": {
      const additions = (advice.plan ?? []).filter(step => step.add > 0)
        .map(({ type, add }) => a.workshopCount(type, buildingName(type), add));
      const text = num("construction") > 0
        ? a.prepareExpansion(additions)
        : a.capacity(String(p.good), num("people"), additions);
      const lack = p.lack === "gold" ? DE.ui.gold : goodName(p.lack);
      return p.lack ? `${text} ${a.capacity_lack(num("missing"), lack, buildingName(p.type), String(p.type))}` : text;
    }
    case "deliver_order":
      return a.deliver_order({ good: goodName(p.good), amount: num("amount"), gold: formatNumber(num("gold")) });
    case "await_trader":
      return a.await_trader({ time: formatClock(num("seconds")) });
    case "build_building":
      return a.build_building({ name: buildingName(p.type) });
    case "need_good":
      return a.need_good({ good: goodName(p.good) });
    case "first_batch":
      return a.first_batch({ name: buildingName(p.type) });
    case "festival_houses":
      return a.festival_houses({count:num("count"),target:num("target")});
    case "prosperity_next":
      return a.prosperity_next({ name: buildingName(p.type) });
    case "prosperity_flowing":
      return a.prosperity_flowing({ bonus: num("bonus") });
    default:
      return a[advice.code]();
  }
}

export function actionLabel(action: GoalAction): string {
  switch (action.kind) {
    case "tool":
      return DE.adviceActions.build(DE.buildings[action.tool].name);
    case "modal":
      if (action.modal === "trader") return DE.adviceActions.trader;
      if (action.modal === "economy") return DE.adviceActions.economy;
      return action.tab === "treasury" ? DE.adviceActions.treasury : DE.adviceActions.book;
    case "focus":
      return DE.adviceActions.focus;
  }
}

/** data-* attributes that make a button perform a goal action through the HUD click router. */
export function actionAttrs(action: GoalAction): string {
  switch (action.kind) {
    case "tool":
      return `data-action="select-tool" data-tool="${action.tool}" data-keep="1"`;
    case "modal":
      return `data-action="open-modal" data-modal="${action.modal}"${action.tab ? ` data-tab="${action.tab}"` : ""}`;
    case "focus":
      return `data-action="focus-building" data-id="${action.buildingId}" data-x="${action.pos.x}" data-y="${action.pos.y}"`;
  }
}

export function actionIcon(action: GoalAction): string {
  switch (action.kind) {
    case "tool":
      return icon("house");
    case "modal":
      return icon(action.modal === "trader" ? "ship" : action.modal === "economy" ? "warehouse" : "book");
    case "focus":
      return icon("pin");
  }
}

export function formatPreviewNote(note: PreviewNote): string {
  const p = note.params ?? {};
  const pr = DE.preview;
  switch (note.code) {
    case "forest_yield":
      return pr.forest_yield({ pct: p.pct ?? 0 });
    case "covers_houses":
      return pr.covers_houses({ count: p.count ?? 0, fresh: p.fresh ?? 0 });
    case "market_storage":
      return pr.market_storage({ bonus: p.bonus ?? 0 });
    case "needs_input": {
      const good = note.good;
      const producer = good ? producerOf(good) : undefined;
      return pr.needs_input({
        good: good ? DE.goods[good] : "",
        producer: producer ? DE.buildings[producer].name : "",
      });
    }
    default:
      return pr[note.code]();
  }
}

export function noticeIconName(severity: string): IconName {
  switch (severity) {
    case "success":
      return "star";
    case "warning":
      return "warning";
    case "danger":
      return "fire";
    default:
      return "compass";
  }
}

export function meter(ratio: number, tone = ""): string {
  const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  return `<span class="meter ${tone}" role="presentation"><span class="meter-fill" style="width:${pct}%"></span></span>`;
}

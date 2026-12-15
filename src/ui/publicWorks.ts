import { WORKS } from "../engine/story.ts";
import { VENUES, workPlan, workSite } from "../engine/works.ts";
import type { GameState } from "../engine/types.ts";
import { WORK_TEXT as L } from "../i18n/works.ts";
import { DE, formatNumber } from "../i18n/de.ts";

export function renderWorks(s: GameState) {
  if (!s.stats.festivals) return `<p class="muted">${L.waiting}</p>`;
  const options = WORKS.map((kind) => {
    const t = L[kind],
      plan = workPlan(s, kind),
      b = workSite(s, kind);
    const name = t[0],
      effect = t[4],
      level = plan?.level ?? 3;
    const visit =
      b && level
        ? `<button class="btn btn-ghost" data-action="focus-building" data-id="${b.id}" data-x="${b.x}" data-y="${b.y}">${L.where}</button>`
        : "";
    const status = b ? "" : `<small>${L.need(DE.buildings[VENUES[kind]].name)}</small>`;
    if (!plan) return `<div><strong>${name} · ${L.finished}</strong><p>${effect}</p>${status}${visit}</div>`;
    const amount = (have: number, cost: number, name: string) =>
      `<span class="${have < cost ? "short" : ""}">${formatNumber(have)} / ${formatNumber(cost)} ${name}</span>`;
    const cost = [
      amount(s.gold, plan.gold, DE.ui.gold),
      amount(s.goods.wood, plan.wood, DE.goods.wood),
      amount(s.goods[plan.good], plan.goods, DE.goods[plan.good]),
    ].join(" · ");
    return `<div><strong>${name} · ${L.step(level)}</strong><p>${effect}</p>${status}
   <details><summary>${t[level + 1]} · ${formatNumber(plan.gold)} ${DE.ui.gold}</summary>
   <p>${cost}</p><button class="btn btn-teal" data-action="commission" data-id="${plan.id}" ${plan.ready ? "" : "disabled"}>${L.build} · ${formatNumber(plan.gold)} ${DE.ui.gold}</button></details>${visit}</div>`;
  }).join("");
  return `<details class="public-works"><summary>${L.title}</summary><p>${L.intro}</p>${options}</details>`;
}

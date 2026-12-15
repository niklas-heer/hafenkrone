import { WORKS } from "../engine/story.ts";
import {
  communityPlan,
  quietUntil,
  VENUES,
  WORK_STAGES,
  workPlan,
  worksBuilt,
  workSite,
} from "../engine/works.ts";
import type { Building, GameState, GoodType } from "../engine/types.ts";
import { WORK_TEXT as L } from "../i18n/works.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { islandDateTimeLabel } from "../i18n/calendar.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import { meter } from "./format.ts";

type Invoice = { gold: number; wood: number; good: GoodType; goods: number };
function invoice(s: GameState, plan: Invoice) {
  const amount = (have: number, cost: number, name: string) =>
    `<span class="${have < cost ? "short" : ""}">${formatNumber(have)} / ${formatNumber(cost)} ${name}</span>`;
  return [
    amount(s.gold, plan.gold, DE.ui.gold),
    amount(s.goods.wood, plan.wood, DE.goods.wood),
    amount(s.goods[plan.good], plan.goods, DE.goods[plan.good]),
  ].join(" · ");
}
const visitButton = (b: Building, label: string) =>
  `<button class="btn btn-ghost" data-action="focus-building" data-id="${b.id}" data-x="${b.x}" data-y="${b.y}">${label}</button>`;

/** One line about the next step the town can pay for, or the cheapest one to save up for. */
export function worksHint(s: GameState): string | undefined {
  if (s.stats.harborStage !== 5 || !s.stats.festivals) return;
  const gift = communityPlan(s);
  if (gift) return gift.ready ? L.giftReady(PEOPLE.people[gift.neighbor]!.name) : undefined;
  const plans = WORKS.flatMap((kind) => workPlan(s, kind) ?? []).sort((a, b) => a.gold - b.gold);
  const name = (plan: (typeof plans)[number]) => L[plan.kind][plan.level + 1]!;
  const ready = plans.find((plan) => plan.ready);
  if (ready) return L.affordable(name(ready));
  const next = plans.find((plan) => s.gold < plan.gold);
  return next && L.saving(name(next), next.gold - s.gold);
}

function renderCommunity(s: GameState) {
  if (s.stats.harborStage !== 5 || worksBuilt(s) < WORK_STAGES) return "";
  const plan = communityPlan(s);
  const past = s.story?.community;
  const quiet = quietUntil(s);
  const home = past && s.buildings.find((b) => b.id === s.story?.neighbors?.[past.latest]?.home);
  const history = past
    ? `<p><strong>${L.giftCount(past.gifts.reduce((n, v) => n + v, 0))}</strong><br>${L.giftLatest(PEOPLE.people[past.latest]!.name, islandDateTimeLabel(past.tick))}</p>${home ? visitButton(home, L.giftVisit) : ""}`
    : "";
  const price = plan && `${formatNumber(plan.gold)} ${DE.ui.gold}`;
  const next = quiet
    ? `<p>${L.quiet(islandDateTimeLabel(quiet))}</p>`
    : plan
      ? `<details><summary>${L.giftNext(PEOPLE.people[plan.neighbor]!.name)} · ${price}</summary>
   <p>${L.community[plan.level + 1]}</p><p>${invoice(s, plan)}</p><button class="btn btn-teal" data-action="commission" data-id="${plan.id}" ${plan.ready ? "" : "disabled"}>${L.giftBuild} · ${price}</button></details>`
      : `<p>${L.noFamily}</p>`;
  return `<section class="public-works"><h4>${L.community[0]}</h4><p>${past ? "" : L.giftIntro + " "}${L.giftEffect}</p>${history}${next}</section>`;
}

export function renderWorks(s: GameState) {
  if (!s.stats.festivals) return `<p class="muted">${L.waiting}</p>`;
  const options = WORKS.map((kind) => {
    const t = L[kind],
      plan = workPlan(s, kind),
      b = workSite(s, kind);
    const name = t[0],
      effect = t[4],
      level = plan?.level ?? 3;
    const visit = b && level ? visitButton(b, L.where) : "";
    const status = b ? "" : `<small>${L.need(DE.buildings[VENUES[kind]].name)}</small>`;
    if (!plan) return `<div><strong>${name} · ${L.finished}</strong><p>${effect}</p>${status}${visit}</div>`;
    return `<div><strong>${name} · ${L.step(level)}</strong><p>${effect}</p>${status}
   <details><summary>${t[level + 1]} · ${formatNumber(plan.gold)} ${DE.ui.gold}</summary>
   <p>${invoice(s, plan)}</p><button class="btn btn-teal" data-action="commission" data-id="${plan.id}" ${plan.ready ? "" : "disabled"}>${L.build} · ${formatNumber(plan.gold)} ${DE.ui.gold}</button></details>${visit}</div>`;
  }).join("");
  const built = worksBuilt(s);
  const hint = worksHint(s);
  const later = built < WORK_STAGES ? `<p>${L.later}</p>` : "";
  return `${renderCommunity(s)}<details class="public-works"><summary>${L.title} · ${L.progress(built, WORK_STAGES)}${hint && later ? `<br><small>${hint}</small>` : ""}${meter(built / WORK_STAGES, later ? "meter-brass" : "meter-good")}</summary><p>${L.intro}</p>${later}${options}</details>`;
}

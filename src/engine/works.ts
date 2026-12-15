import { PROJECTS, WORKS, storyOf, type Work } from "./story.ts";
import { recordFlow } from "./flows.ts";
import { residentHome } from "./neighbors.ts";
import { TICKS_PER_DAY } from "./calendar.ts";
import type { GameState, GoodType } from "./types.ts";

export const VENUES = { garden: "fountain", quay: "market", academy: "school" } as const;
export function workSite(s: GameState, kind: Work) {
  return s.buildings.find((b) => b.type === VENUES[kind] && b.buildProgress >= 100 && !b.onFire && !b.paused);
}
export function workPlan(s: GameState, kind: Work) {
  const level = s.story?.works?.[kind] ?? 0;
  if (level >= 3) return;
  const good = ({ garden: "cider", quay: "cloth", academy: "tools" } as const)[kind];
  const goods = ([6, 14, 24] as const)[level]!;
  const wood = ([10, 18, 26] as const)[level]!;
  const gold = ([3500, 10000, 24000] as const)[level]!;
  const site = workSite(s, kind);
  const ready =
    s.stats.harborStage === 5 &&
    !!s.stats.festivals &&
    !!site &&
    s.goods[good] >= goods &&
    s.gold >= gold &&
    s.goods.wood >= wood;
  return { id: kind + "-" + level, kind, level, good, goods, wood, gold, site, ready };
}
/** Every paid stage of the three public works. */
export const WORK_STAGES = WORKS.length * 3;
export function worksBuilt(s: GameState) {
  return WORKS.reduce((n, kind) => n + (s.story?.works?.[kind] ?? 0), 0);
}

/** One island day without new fires, illness or drought. */
export const QUIET_TICKS = TICKS_PER_DAY;
const GIFT_GOODS = ["bread", "cloth", "cider", "tools"] as const;

export function quietUntil(s: GameState) {
  const gift = s.story?.community;
  return gift && s.tick < gift.tick + QUIET_TICKS ? gift.tick + QUIET_TICKS : undefined;
}

/**
 * The voluntary gift that follows the finished public works. It thanks the housed
 * family with the fewest gifts so far. It never pays Taler back.
 */
export function communityPlan(s: GameState) {
  if (s.stats.harborStage !== 5 || !s.stats.festivals || worksBuilt(s) < WORK_STAGES) return;
  const gifts = s.story?.community?.gifts ?? [];
  const given = gifts.reduce((n, v) => n + v, 0);
  const family = (s.story?.neighbors ?? [])
    .flatMap((n, index) => {
      const site = s.buildings.find((b) => b.id === n.home && residentHome(b) && !b.onFire);
      return site ? [{ index, site, count: gifts[index] ?? 0 }] : [];
    })
    .sort((a, b) => a.count - b.count || a.index - b.index)[0];
  if (!family) return;
  const good = GIFT_GOODS[given % GIFT_GOODS.length]!;
  const goods = 20;
  const wood = 20;
  const gold = 12000 + 4000 * Math.min(given, 7);
  const ready = !quietUntil(s) && s.gold >= gold && s.goods.wood >= wood && s.goods[good] >= goods;
  return {
    id: `community-${given}-${family.index}`,
    kind: "community" as const,
    // Two gifts per family take turns. The level picks the matching text.
    level: family.index + PROJECTS.length * (family.count % 2),
    neighbor: family.index,
    given,
    good,
    goods,
    wood,
    gold,
    site: family.site,
    ready,
  };
}

function giveToCommunity(s: GameState, id: string) {
  const plan = communityPlan(s);
  if (!plan?.ready || plan.id !== id) return;
  pay(s, plan);
  const gifts = PROJECTS.map((_, i) => s.story?.community?.gifts[i] ?? 0);
  gifts[plan.neighbor]!++;
  storyOf(s).community = { tick: s.tick, latest: plan.neighbor, gifts };
  for (const b of s.buildings) {
    if (!b.sick) continue;
    b.sick = false;
    b.sickTicks = 0;
  }
  // The last dry tick runs its normal course, so the rain is still announced.
  s.droughtTicksRemaining = Math.min(1, s.droughtTicksRemaining);
  return plan;
}

function pay(s: GameState, plan: { good: GoodType; goods: number; wood: number; gold: number }) {
  s.goods[plan.good] -= plan.goods;
  s.goods.wood -= plan.wood;
  s.gold -= plan.gold;
  recordFlow(s, plan.good, "used", plan.goods);
  recordFlow(s, "wood", "used", plan.wood);
}

export function commission(s: GameState, id: string) {
  if (id.startsWith("community-")) return giveToCommunity(s, id);
  const key = WORKS.find((k) => id.startsWith(k + "-"));
  if (!key) return;
  const plan = workPlan(s, key);
  if (!plan?.ready || plan.id !== id) return;
  pay(s, plan);
  (storyOf(s).works ??= {})[key] = plan.level + 1;
  return plan;
}

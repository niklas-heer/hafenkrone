import { WORKS, storyOf, type Work } from "./story.ts";
import { recordFlow } from "./flows.ts";
import type { GameState } from "./types.ts";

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
export function commission(s: GameState, id: string) {
  const key = WORKS.find((k) => id.startsWith(k + "-"));
  if (!key) return;
  const plan = workPlan(s, key);
  if (!plan?.ready || plan.id !== id) return;
  s.goods[plan.good] -= plan.goods;
  s.goods.wood -= plan.wood;
  s.gold -= plan.gold;
  recordFlow(s, plan.good, "used", plan.goods);
  recordFlow(s, "wood", "used", plan.wood);
  (storyOf(s).works ??= {})[key] = plan.level + 1;
  return plan;
}

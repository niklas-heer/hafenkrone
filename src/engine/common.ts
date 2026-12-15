import { bonuses } from "./neighborhood.ts";
import { DISCOVERY_EFFECTS, hasDiscovery } from "./discoveries.ts";
import { BASE_STORAGE_CAPACITY, BUILDING_DEFS } from "./buildings.ts";
import type { AdvisorNotice, GameState, GridPos, NoticeSeverity } from "./types.ts";

export const MAX_NOTICES = 14;

export function pushNotice(
  state: GameState,
  severity: NoticeSeverity,
  code: string,
  params?: Record<string, string | number>,
  focusPos?: GridPos,
): AdvisorNotice {
  const notice: AdvisorNotice = {
    id: state.nextNoticeId++,
    tick: state.tick,
    severity,
    code,
    params,
    focusPos,
  };
  state.notices.unshift(notice);
  if (state.notices.length > MAX_NOTICES) {
    state.notices.length = MAX_NOTICES;
  }
  return notice;
}

export function getStorageCapacity(state: GameState): number {
  let cap = BASE_STORAGE_CAPACITY + (hasDiscovery(state,"depots") ? DISCOVERY_EFFECTS.depotsStorage : 0);
  for (const b of state.buildings) {
    if (b.buildProgress < 100) continue;
    const bonus = BUILDING_DEFS[b.type].storageBonus ?? 0;
    if (b.type !== "kontor") {
      cap += bonus;
    }
  }
  return cap + (state.story?.honors.island !== undefined ? 50 : 0) + (state.neighborhood ? bonuses(state).storage : 0);
}

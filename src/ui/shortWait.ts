/**
 * Pure policy for an opt-in temporary 3× wait during routine idle stretches.
 * Evaluates current guidance without mutating speed, game state, timers or DOM.
 */
import { computeEconomySummary } from "../engine/simulation.ts";
import type { Building, BuildingType, GameState, GoodType } from "../engine/types.ts";
import { currentGoal, currentStep, type Advice, type AdviceCode, type GoalView } from "./advice.ts";
import { tutorialStep } from "./start.ts";

/** At 3×, 240 ticks take 20 seconds and advance the island calendar by four hours. */
export const MAX_WAIT_TICKS = 240;

type WaitTask =
  | {
      readonly kind: "tutorial";
      readonly step: number;
      readonly buildingType: BuildingType;
      readonly buildingId: number;
    }
  | {
      readonly kind: "goal";
      readonly stage: number;
      readonly code: AdviceCode;
      readonly buildingId?: number;
      readonly buildingType?: BuildingType;
      readonly good?: GoodType;
    };

export interface ShortWait {
  readonly task: WaitTask;
  readonly startTick: number;
  readonly traderDocked: boolean;
  readonly traderVisits: number;
  readonly festivals: number;
}

function canSpeedUp(state: GameState): boolean {
  return state.speed === 1 || state.speed === 2;
}

function hasFire(state: GameState): boolean {
  return state.buildings.some((b) => b.onFire);
}

function nonNegativeInt(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function traderJustDocked(state: GameState, wait: ShortWait): boolean {
  return (
    state.trader.phase === "docked" &&
    (!wait.traderDocked || nonNegativeInt(state.trader.visits) > wait.traderVisits)
  );
}

function focusedBuilding(state: GameState, advice: Advice): Building | undefined {
  const action = advice.action;
  if (action?.kind !== "focus") return undefined;
  return state.buildings.find((b) => b.id === action.buildingId);
}

function isWorking(b: Building): boolean {
  return b.buildProgress >= 100 && !b.paused && !b.onFire;
}

function isValidWaitAdvice(state: GameState, advice: Advice): boolean {
  switch (currentStep(advice)) {
    case "under_construction": {
      const b = focusedBuilding(state, advice);
      return b !== undefined && b.buildProgress < 100 && !b.paused && !b.onFire;
    }
    case "pickup": {
      const b = focusedBuilding(state, advice);
      return b !== undefined && b.buildProgress >= 100 && !b.onFire && b.outputBuffer > 0;
    }
    case "stock_arriving":
      return true;
    case "input_arriving":
    case "input_wait":
    case "processing":
    case "first_batch":
    case "drought_wool":
    case "house_fill":
    case "upgrading":
    case "first_settlers": {
      const b = focusedBuilding(state, advice);
      return b !== undefined && isWorking(b);
    }
    case "wait_residents":
    case "festival_wait":
    case "order_done":
    case "skip_order":
      return true;
    case "await_trader":
    case "wait_material":
      return state.trader.phase !== "docked";
    case "wait_gold":
      return computeEconomySummary(state).netPerCycle > 0;
    default:
      return false;
  }
}

function currentWaitTask(state: GameState, tutorial: boolean, shownGoal?: GoalView): WaitTask | null {
  if (tutorial) {
    const step = tutorialStep(state);
    const site = step?.site;
    if (!step || !site || site.buildProgress >= 100 || site.paused || site.onFire) return null;
    return {
      kind: "tutorial",
      step: step.index,
      buildingType: step.type,
      buildingId: site.id,
    };
  }

  const goal = shownGoal ?? currentGoal(state);
  const { advice } = goal;
  if (!isValidWaitAdvice(state, advice)) return null;
  const params = advice.params;
  return {
    kind: "goal",
    stage: goal.index,
    code: currentStep(advice),
    buildingId: advice.action?.kind === "focus" ? advice.action.buildingId : undefined,
    buildingType: typeof params?.type === "string" ? (params.type as BuildingType) : undefined,
    good: params?.lack === "wood" || params?.lack === "tools"
      ? params.lack
      : typeof params?.good === "string" ? (params.good as GoodType) : undefined,
  };
}

function sameTask(a: WaitTask, b: WaitTask): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "tutorial" && b.kind === "tutorial") {
    return a.step === b.step && a.buildingType === b.buildingType && a.buildingId === b.buildingId;
  }
  if (a.kind === "goal" && b.kind === "goal") {
    return (
      a.stage === b.stage &&
      a.code === b.code &&
      a.buildingId === b.buildingId &&
      a.buildingType === b.buildingType &&
      a.good === b.good
    );
  }
  return false;
}

// The HUD can reuse the goal it just computed. A tap always evaluates the live town again.
export function beginWait(state: GameState, tutorial: boolean, shownGoal?: GoalView): ShortWait | null {
  if (!canSpeedUp(state) || hasFire(state)) return null;
  const task = currentWaitTask(state, tutorial, shownGoal);
  if (!task) return null;
  return {
    task,
    startTick: state.tick,
    traderDocked: state.trader.phase === "docked",
    traderVisits: nonNegativeInt(state.trader.visits),
    festivals: nonNegativeInt(state.stats.festivals),
  };
}

export function waitEnded(state: GameState, wait: ShortWait): boolean {
  if (!canSpeedUp(state) || hasFire(state)) return true;
  const elapsed = state.tick - wait.startTick;
  if (elapsed < 0 || elapsed >= MAX_WAIT_TICKS) return true;
  if (traderJustDocked(state, wait)) return true;
  if (nonNegativeInt(state.stats.festivals) > wait.festivals) return true;
  const next = currentWaitTask(state, wait.task.kind === "tutorial");
  return !next || !sameTask(wait.task, next);
}

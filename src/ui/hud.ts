/**
 * HUD controller. Renders the HUD as independent regions and patches only the
 * regions whose markup changed. While a finger or mouse button is down on the
 * HUD, updates wait, so a button is never replaced between press and release.
 * Scroll positions and keyboard focus survive every patch.
 */
import { beginWait } from "./shortWait.ts";
import { icon } from "./icons.ts";
import { buildingCenter } from "../engine/pathfinding.ts";
import { ambitionReady, isAmbition } from "../engine/ambitions.ts";
import type { Ambition } from "../engine/story.ts";
import { HonorReadinessTracker, renderHonorBanner } from "./story.ts";
import { renderTownLinks, type CouncilSelection } from "./council.ts";
import { paintChart, renderVisit, chartPoint, type Visit, type VisitView, type ViewPoint } from "./islandView.ts";
import { THREADS, type Choice, type Thread, unlockedChapters } from "../engine/neighborhood.ts";
import { syncMixer, type MixerAction } from "./audio.ts";
import type { AudioChannel, AudioMix } from "../audio/sound.ts";
import { islandTime } from "../engine/calendar.ts";
import { formatIslandClock } from "../i18n/calendar.ts";
import { renderTimeBadge } from "./calendar.ts";
import { missionIndex } from "../engine/destinations.ts";
import { renderFrontier } from "./frontier.ts";
import { renderDiscoveries } from "./discoveries.ts";
import { discoveryPoints } from "../engine/discoveries.ts";
import { encodeFrontierSeed, FRONTIER_SIZES, FRONTIER_NUMBER_MAX, type FrontierSettings } from "../engine/frontiers.ts";
import type { RoadKind, Facing } from "../engine/types.ts";
import type { RoadPlan } from "../engine/roads.ts";
import { renderSurvey } from "./planning.ts";
import type { RoadEnd } from "./roadEnds.ts";
import { readTradeAmount, writeTradeAmount, type Traded } from "./trade.ts";
import type { AccountView } from "../account/profile.ts";
import { ISLANDS, type Progress } from "../engine/voyages.ts";
import { renderAccount, renderCompass, type AccountAction, type Confirmation } from "./account.ts";
import { renderAtlas } from "./atlas.ts";
import { streetHit, streetPoint, streetBounds } from "./streetChart.ts";
import { PerformanceOverlay } from "./performanceOverlay.ts";
import { computeEconomySummary, getBuildingAt } from "../engine/simulation.ts";
import type { GameState, GoodType, GridPos, TaxLevel } from "../engine/types.ts";
import { charterPath, PATH_STEPS } from "./charterPath.ts";
import { currentGoal, NudgeGuide, TRADE_STEP, type GoalView } from "./advice.ts";
import { renderInspector } from "./inspector.ts";
import { ReleaseHistory } from "./releases.ts";
import { renderTitle } from "./title.ts";
import { stopReasons, type StopReason } from "../site-events.ts";
import { isFreshGame, renderLibrary, renderNudge, renderSaveActions, renderTutorial, type LibraryView } from "./start.ts";
import { START } from "../i18n/start.ts";
import { shell, renderModal, type BookTab, type ModalKind, type ModalUiState } from "./modals.ts";
import {
  toolPage,
  type DockPage,
  updateBuildDock,
  renderCameraControls,
  renderGoalCard,
  renderNotices,
  renderPlacementBar,
  renderToast,
  renderTopBar,
  type Tool,
} from "./panels.ts";

export type { ModalKind, BookTab } from "./modals.ts";
export type { Tool } from "./panels.ts";

export type ToastTone = "info" | "error" | "success";

type CameraAction = "zoom" | "rotate" | "tilt";

export interface HudCallbacks {
  /** `toggle` deselects when the tool is already active (dock); guidance buttons always select. */
  onSelectTool: (tool: Tool, toggle: boolean, guided?: boolean) => void;
  onConfirmPlacement: () => void;
  onCancelPlacement: () => void;
  onShortWait: (enable: boolean) => void;
  onSetSpeed: (speed: 0 | 1 | 2 | 3) => void;
  onMixer: (action: MixerAction) => void;
  onMapToggle: () => void;
  onLetter: (index:number,home:number,path:0|1|"open")=>void;
  onGardenPlan: (home:number,tool:import("../engine/gardens.ts").GardenType)=>void;
  onWalkWith: (home:number)=>void;
  onCommission:(id:string)=>void;
  onStall:(id:string)=>void;
  onDream: (kind: Ambition, fund: boolean) => void;
  onHonorReady?: (honors: readonly Ambition[]) => void;
  onTitle: (action: string, slot?: string, name?: string, guide?: boolean, mode?: string) => void;
  /** Null dismisses the question on the start screen. */
  onQuestion: (answer: StopReason | null) => void;
  onSuggest: () => void;
  onVolume: (channel: AudioChannel, volume: number, commit: boolean) => AudioMix;
  onOpenModal: (modal: ModalKind) => void;
  onFocusNotice: (noticeId: number) => void;
  onFocusBuilding: (buildingId: number, pos: GridPos) => void;
  onAdjustCamera: (action: CameraAction, direction: number, seconds?: number) => void;
  onToggleCloseup: () => void;
  onCenterKontor: () => void;
  onCloseInspector: () => void;
  onTogglePauseBuilding: (buildingId: number) => void;
  onExtinguishFire: (buildingId: number) => void;
  onDemolishBuilding: (buildingId: number) => void;
  onSetTaxLevel: (level: TaxLevel) => void;
  onTrade: (action: "buy" | "sell", good: GoodType, amount: number) => void;
  onTradeRule: (good: GoodType, side: "buy" | "sell", level: number | null) => void;
  onFulfillOrder: () => void;
  onSaveNow: () => void;
  onExportSave: () => void;
  onImportSave: (json: string) => void;
  onCampaign: (command: string, id: number, guild: number | null) => void;
  onShipping: (id: string) => void;
  onCouncil: (thread: Thread, option: Choice | null) => void;
  onJump: (pos: GridPos, id?: number) => void;
  onVisit: (mode: Visit, home?: number) => void;
  onObserve: () => void;
  onVisitControl: (command: string) => void;
  onNewIsland: (seed:number) => void;
  onResearch: (id:string) => void;
  onConnect: () => void;
  onRoadKind: (kind:RoadKind) => void;
  onBuilding: (action: "move" | "turn" | "reverse" | "auto") => void;
  onSail: (seed: number) => void;
  onAccount: (command: AccountAction, name: string) => void;
}

export interface HudViewState {
  tutorial: boolean;
  waiting: boolean;
  library: LibraryView;
  /** The optional question on the start screen. */
  question?: "open" | "thanks";
  state: GameState;
  seals?: readonly number[];
  progress: Progress;
  visited: number[];
  account: AccountView;
  selectedTool: Tool | null;
  previewPos: GridPos | null;
  selectedBuildingId: number | null;
  /** Building targeted by the demolish tool (any tile of its footprint was tapped). */
  demolishTargetId: number | null;
  /** True right after a successful placement while the tool stays selected. */
  justBuilt: boolean;
  mix: AudioMix;
  showSites: boolean;
  roadPlan: RoadPlan | null;
  roadPick?: RoadEnd | null;
  roadKind: RoadKind;
  movingHouseId: number | null;
  gardenHome?: number;
  facing?: Facing;
  point: ViewPoint;
  walking?: number[];
  visit?: VisitView;
  activeModal: ModalKind;
  toast: { text: string; tone: ToastTone; medal?: string } | null;
}

type RegionKey = "town" | "visit" | "time" | "compass" | "top" | "toast" | "goal" | "honor" | "notices" | "nudge" | "camera" | "place" | "inspector" | "dock" | "modal";

const REGION_LAYOUT = `
  <header class="hud-top" data-region="top"></header>
  <div class="hud-toast" data-region="toast"></div>
  <aside class="hud-left">
    <div data-region="compass"></div>
    <div data-region="goal"></div>
    <div data-region="town"></div>
    <div data-region="honor" aria-live="polite"></div>
    <div data-region="notices"></div>
    <div data-region="nudge" aria-live="polite"></div>
  </aside>
  <div class="hud-time" data-region="time"></div>
  <div class="hud-right" data-region="camera"></div>
  <div class="hud-bottom">
    <div class="hud-sheet">
      <div data-region="place"></div>
      <div data-region="inspector"></div>
    </div>
    <div data-region="dock"></div>
  </div>
  <div class="hud-visit" data-region="visit"></div>
  <div class="hud-modal" data-region="modal"></div>
`;

/** Minimum time between routine (non-forced) renders. */
const RENDER_INTERVAL_MS = 120;
const CALM_HUD_INTERVAL_MS = 450;
/** Keep the HUD still this long after a release, until the synthesized click arrives. */
const RELEASE_HOLD_MS = 400;
const DAYLIGHT_KEY = "hafenkrone.ui.daylightOnly";
const GOAL_COLLAPSED_KEY = "hafenkrone.ui.goalCollapsed";
const NUDGE_KEY = "hafenkrone.ui.nudges.";

export class HudController {
  readonly performanceOverlay: PerformanceOverlay;
  private readonly root: HTMLElement;
  private readonly cb: HudCallbacks;
  private readonly regions = new Map<RegionKey, HTMLElement>();
  private readonly lastHtml = new Map<RegionKey, string>();

  private pointerHeld = false;
  private cameraPress?: { id: number; button: HTMLElement; start: number; action: CameraAction };
  private heldButton?: HTMLElement;
  private holdUntil = 0;
  private lastRenderAt = 0;
  private paintedTick = -1;
  private paintedAccount?: AccountView;
  private pendingView: HudViewState | null = null;
  private lastView: HudViewState | null = null;

  private dockPage: DockPage = "village";
  private clockFace = "";
  private traderPulse: HTMLElement | null = null;
  private fixedDaylight: boolean;

  public get daylightOnly(): boolean {
    return this.fixedDaylight;
  }

  private goalCollapsed =
    readFlag(GOAL_COLLAPSED_KEY) ?? (window.matchMedia("(max-width: 580px), (max-height: 580px)").matches ? true : null);
  private expandedDuringPlacement = false;
  private readonly nudges: NudgeGuide;
  private readonly honorTracker = new HonorReadinessTracker();
  private atlasTab: "maps" | "medals" = "maps";
  private confirmation: Confirmation | null = null;
  private person?: number;
  private dream?: Ambition;
  private pickedDream?: Ambition;
  private flowGood: GoodType = "wood";
  private bookTab: BookTab = "goals";
  private tradeAmount = readTradeAmount();
  private usualAmount = this.tradeAmount;
  private traded: Traded = {};
  private tradeRules = false;
  private frontier: FrontierSettings = {shape:"cape", size:128, number:1 + Date.now() % FRONTIER_NUMBER_MAX};
  private council:CouncilSelection = {thread:"garden",choice:null};
  private pickedThread?:Thread;
  private aim?:GridPos;
  private streets = false;
  private paintedStreets = false;
  public showHousehold(person: number) { this.person = person; }
  public showNeighbor(thread:Thread) { this.pickedThread=thread; }
  private mission = 0;
  private browse = false;
  private confirmMission = false;
  private gift: number | null = null;
  private confirmNewIsland = false;
  private confirmDemolishId: number | null = null;
  private lastModal: ModalKind = null;
  private readonly history = new ReleaseHistory();
  private unreadReleases = 0;
  private lastSelectedId: number | null = null;

  constructor(root: HTMLElement, cb: HudCallbacks, newGame = true, private readonly trial = false) {
    this.nudges = new NudgeGuide(trial ? { read: () => [], write: () => {} } : { read: readNudges, write: writeNudges });
    this.fixedDaylight = readFlag(DAYLIGHT_KEY) ?? newGame;
    if (!trial && newGame && this.fixedDaylight) writeFlag(DAYLIGHT_KEY, true);
    this.root = root;
    this.cb = cb;
    root.innerHTML = REGION_LAYOUT;
    this.performanceOverlay = new PerformanceOverlay(root, trial, () => this.repaint());
    for (const el of root.querySelectorAll<HTMLElement>("[data-region]")) {
      this.regions.set(el.dataset.region as RegionKey, el);
    }

    // A town can have dozens of identical house names. Locate a row before committing to a jump.
    const locateRow = (ev: Event) => {
      if (this.lastView?.activeModal !== "chart") return;
      const row = (ev.target as HTMLElement)?.closest<HTMLElement>('[data-action="chart-focus"]');
      if (!row) return;
      const { state, point } = this.lastView;
      const b = state.buildings.find(b => b.id === Number(row.dataset.id));
      const canvas = root.querySelector<HTMLCanvasElement>(".island-map canvas");
      if (!canvas || !b) return;
      const leaving = ev.type === "focusout" || ev.type === "pointerout";
      const other = (ev as FocusEvent | PointerEvent).relatedTarget;
      if (other instanceof Node && row.contains(other)) return;
      paintChart(canvas, state, point, leaving ? this.aim : buildingCenter(b), this.streets);
    };
    root.addEventListener("focusin", locateRow);
    root.addEventListener("pointerover", locateRow);
    root.addEventListener("pointerout", locateRow);
    root.addEventListener("focusout", locateRow);
    root.addEventListener("keydown", (ev) => {
      if ((ev.target as HTMLElement)?.matches(".island-map") && ev.key.startsWith("Arrow") && this.lastView) {
        const {point,state}=this.lastView;
        const {x,y}=this.aim ?? (this.streets ? streetPoint(state,.5,.5) : point);
        const step=ev.shiftKey?8:1;
        const tx=x+(ev.key==="ArrowLeft"?-step:ev.key==="ArrowRight"?step:0);
        const ty=y+(ev.key==="ArrowUp"?-step:ev.key==="ArrowDown"?step:0);
        if (this.streets) {
          const {x,y,span}=streetBounds(state);
          this.aim=streetPoint(state,(tx+.5-x)/span,(ty+.5-y)/span);
        } else this.aim=chartPoint(state,(tx+.5)/state.mapWidth,(ty+.5)/state.mapHeight);
        paintChart(this.root.querySelector<HTMLCanvasElement>(".island-map canvas")!,state,point,this.aim,this.streets);
        ev.preventDefault();
        return;
      }
      if (ev.key === "Enter" && (ev.target as HTMLElement)?.id === "save-name" && !ev.isComposing) {
        ev.preventDefault();
        if (!ev.repeat) root.querySelector<HTMLButtonElement>('[data-action="title"][data-id="copy"]')?.click();
      }
      if (ev.key === "Enter" && (ev.target as HTMLElement)?.id === "frontier-number") {
        ev.preventDefault();
        root.querySelector<HTMLButtonElement>('[data-action="frontier-apply"]')?.click();
        return;
      }
      if (ev.key !== "Tab" || !this.lastModal) return;
      const buttons = root.querySelectorAll<HTMLButtonElement>(
        ".modal button:enabled, .modal input:enabled, .modal select:enabled, .modal a[href], .modal-news summary",
      );
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!first || !last || document.activeElement !== (ev.shiftKey ? first : last)) return;
      ev.preventDefault();
      (ev.shiftKey ? last : first).focus();
    });
    const adjustVolume = (event: Event) => {
      const slider = event.target;
      if (!(slider instanceof HTMLInputElement) || this.lastModal !== "audio") return;
      const channel = slider.dataset.volume;
      if (channel === "music" || channel === "effects" || channel === "voice") {
        syncMixer(root, this.cb.onVolume(channel, slider.valueAsNumber, event.type === "change"));
      }
    };
    root.addEventListener("input", adjustVolume);
    root.addEventListener("change", adjustVolume);
    root.addEventListener("change", (event) => {
      const picker = event.target;
      if (!(picker instanceof HTMLSelectElement) || picker.dataset.action !== "trade-rule") return;
      // Native pickers can swallow the release of the press that opened them.
      this.pointerHeld = false;
      this.holdUntil = 0;
      this.cb.onTradeRule(
        picker.dataset.good as GoodType,
        picker.dataset.side as "buy" | "sell",
        picker.value ? Number(picker.value) : null,
      );
    });
    root.addEventListener("click", (ev) => this.handleClick(ev));
    root.addEventListener("pointerdown", (event) => {
      // Cancelling a native picker may send neither pointerup nor change.
      if (event.target instanceof Element && event.target.closest("select")) return;
      this.pointerHeld = true;
      if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
      this.heldButton = undefined;
      const button = event.target.closest<HTMLElement>(".bar-camera button[data-direction]");
      const action = button?.dataset.action;
      if (!button || (action !== "zoom" && action !== "rotate" && action !== "tilt")) return;
      button.setPointerCapture(event.pointerId);
      this.cameraPress = { id: event.pointerId, button, start: performance.now(), action };
    });
    const release = (event: Event) => {
      if (event instanceof PointerEvent && this.cameraPress && this.cameraPress.id !== event.pointerId) return;
      this.cameraPress = undefined;
      if (!this.pointerHeld) return;
      this.pointerHeld = false;
      this.holdUntil = performance.now() + RELEASE_HOLD_MS;
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("blur", release);
    root.addEventListener("lostpointercapture", (ev) => {
      if (this.cameraPress?.id === ev.pointerId) release(ev);
    });
    document.addEventListener("visibilitychange", (ev) => {
      if (document.hidden) release(ev);
    });
  }

  /** A short press stays a native click. A hold moves continuously and consumes its trailing click. */
  public advanceCamera(now: number, dt: number): void {
    const press = this.cameraPress;
    if (!press || this.lastView?.account.busy || this.lastView?.activeModal) return;
    const elapsed = now - press.start - 220;
    if (elapsed <= 0) return;
    this.heldButton = press.button;
    this.cb.onAdjustCamera(press.action, Number(press.button.dataset.direction), Math.min(dt, elapsed) / 1000);
  }

  /** Renders the HUD. Routine calls are throttled; `force` renders now unless a press is in progress. */
  public render(view: HudViewState, force = false): void {
    this.lastView = view;
    const now = performance.now();
    if (this.pointerHeld || now < this.holdUntil) {
      this.pendingView = view;
      return;
    }
    // A render deferred by a press is flushed right away; routine ticks are throttled.
    const interval =
      !view.selectedTool && !view.activeModal && !view.visit && view.selectedBuildingId === null
        ? CALM_HUD_INTERVAL_MS
        : RENDER_INTERVAL_MS;
    if (!force && this.pendingView === null && now - this.lastRenderAt < interval) return;
    // Most camera frames share a simulation tick. The visit caption follows
    // sub-tick movement, but the ledger, building list and goals do not.
    const account = this.paintedAccount;
    if (!force && !this.pendingView && view.activeModal === this.lastModal &&
        view.activeModal !== "audio" && view.activeModal !== "neighbors" &&
        this.paintedTick === view.state.tick && account?.status === view.account.status &&
        account.updatedAt === view.account.updatedAt && account.busy === view.account.busy) {
      if (view.visit) {
        this.lastRenderAt = now;
        this.patch("visit", renderVisit(view.visit));
      }
      return;
    }
    this.pendingView = null;
    this.lastRenderAt = now;
    this.paintedTick = view.state.tick;
    this.paintedAccount = view.account;
    this.paint(view);
  }

  public get confirmingDemolition(): boolean {
    return this.confirmDemolishId !== null;
  }

  /** Clears local confirmation prompts. Returns true if one was open (Escape handling). */
  public cancelLocalPrompt(): boolean {
    if (this.lastView?.account.busy) return true;
    if (this.dream) {
      this.dream = undefined;
      this.repaint();
      return true;
    }
    if(this.lastModal==="council" && this.council.choice!==null) {
      this.council.choice=null;
      this.repaint();
      return true;
    }
    if (this.confirmMission) {
      this.confirmMission = false;
      this.repaint();
      return true;
    }
    if (this.confirmation) {
      this.confirmation = null;
      this.repaint();
      return true;
    }
    if (this.confirmDemolishId !== null || this.confirmNewIsland) {
      this.confirmDemolishId = null;
      this.confirmNewIsland = false;
      this.repaint();
      return true;
    }
    return false;
  }

  private repaint(): void {
    if (!this.lastView) return;
    this.holdUntil = 0;
    this.render(this.lastView, true);
  }

  private paint(view: HudViewState): void {
    const { state } = view;
    const econ = computeEconomySummary(state);

    const saved = view.visited.map(missionIndex).find(id => id !== null) ?? null;
    const dialogChanged = view.activeModal !== this.lastModal;
    const returningFromNews = dialogChanged && this.lastModal === "releases";
    if (dialogChanged) {
      if (view.activeModal === "releases") this.unreadReleases = this.history.open();
      if (view.activeModal === "title" || view.activeModal === "menu") this.unreadReleases = this.history.unread();
      this.confirmation = null;
      for (const [region, el] of this.regions) {
        if (region !== "modal") el.inert = view.activeModal !== null;
      }
      if (this.lastModal === "frontier") this.confirmNewIsland = false;
      if (view.activeModal === "trader") {
        this.tradeRules = false;
        this.traded = {};
        // "Max." is for one visit only.
        if (this.tradeAmount === Infinity) this.tradeAmount = this.usualAmount;
      }
      this.confirmMission = false;
      this.aim=undefined;
      this.streets=false;
      if(view.activeModal==="council") {
        this.council={thread:this.pickedThread ?? unlockedChapters(state)[0]?.thread ?? "garden",choice:null};
        this.pickedThread=undefined;
      }
      if (view.activeModal === "campaign") {
        this.mission = saved ?? 0;
        this.browse = missionIndex(state.seed) === null;
      }
      this.lastModal = view.activeModal;
    }
    if (view.selectedBuildingId !== this.lastSelectedId) {
      this.confirmDemolishId = null;
      this.lastSelectedId = view.selectedBuildingId;
    }

    const selected =
      view.selectedBuildingId !== null ? state.buildings.find((b) => b.id === view.selectedBuildingId) : undefined;
    if (dialogChanged || this.bookTab !== "goals") {
      this.dream =
        view.activeModal === "harbor" && this.bookTab === "goals" && this.pickedDream && ambitionReady(state, this.pickedDream)
          ? this.pickedDream
          : undefined;
      this.pickedDream = undefined;
    }
    const ui: ModalUiState = {
      trial: this.trial,
      unreadReleases: this.unreadReleases,
      person:this.person, walking:view.walking,
      dream: this.dream,
      council:this.council,point:view.point,streets:this.streets,
      campaign: { gift:this.gift, id: this.mission, browse: this.browse, confirm: this.confirmMission, saved, seals: view.seals ?? [] },
      daylightOnly: this.fixedDaylight,
      performanceMode: this.performanceOverlay.mode,
      bookTab: this.bookTab,
      tradeAmount: this.tradeAmount,
      traded: this.traded,
      tradeRules: this.tradeRules,
      flowGood: this.flowGood,
      confirmNewIsland: this.confirmNewIsland,
      frontier: this.frontier,
      freeSeed: view.visited.find((seed) => seed !== state.seed && missionIndex(seed) === null && !ISLANDS.some((i) => i.seed === seed)),
    };

    const tool = view.selectedTool;
    this.patch(
      "compass",
      tool && tool !== "demolish" && tool !== "road"
        ? renderSurvey(state, tool, view.previewPos, view.showSites, view.movingHouseId, view.progress.earned.includes("gardener"), view.gardenHome)
        : tool || selected || view.tutorial
          ? ""
          : renderCompass(state.seed, view.progress, view.account, discoveryPoints(state)),
    );
    this.paintClock(state.tick);
    this.patch("top", renderTopBar(state, econ, view.mix, view.waiting, this.performanceOverlay.mode));
    const showToast =
      !view.activeModal ||
      view.toast?.tone === "error" ||
      (!view.toast?.medal && !["title", "saves", "newgame", "celebration", "council", "chart", "campaign", "shipping", "atlas", "calendar", "harbor"].includes(view.activeModal));
    this.patch("toast", showToast ? renderToast(view.toast) : "");
    if (!view.selectedTool) this.expandedDuringPlacement = false;
    const lesson = view.tutorial && !view.selectedTool && !selected;
    const waitControl = (goal?: GoalView) => {
      if (tool || selected || view.visit || view.activeModal || view.account.busy) return "";
      if (!view.waiting && !beginWait(state, lesson, goal)) return "";
      const label = view.waiting ? START.slow(state.speed) : START.rush;
      const hint = view.waiting ? START.rushing : START.rushHint;
      return `<button class="btn btn-sm wait-control" data-action="short-wait" aria-pressed="${view.waiting}"
        title="${hint}" aria-label="${label}. ${hint}">${icon(view.waiting ? "close" : "clock")}${label}</button>`;
    };
    const goalView = lesson ? undefined : currentGoal(state);
    const path = goalView
      ? charterPath(state, goalView.advice, { skipped: this.nudges.skipped(state), seals: view.seals?.length ?? 0, voyage: saved })
      : null;
    this.patch("goal", lesson
      ? renderTutorial(state, waitControl())
      : renderGoalCard(state, tool ? !this.expandedDuringPlacement : this.goalCollapsed, waitControl, goalView, path));
    this.patch("town",lesson || view.selectedTool || selected || (!state.stats.peakPopulation && state.tick < 240) ? "" : renderTownLinks(state));
    this.root.classList.toggle("visiting", Boolean(view.visit));
    this.patch("visit",view.visit?renderVisit(view.visit):"");
    const canShowHonor = !view.tutorial && !tool && !selected && !view.visit && !view.activeModal;
    const honorState = this.honorTracker.sync(state, canShowHonor);
    // The expanded goal already offers the same title, price and action.
    const goalOpen = !this.lastHtml.get("goal")?.includes("is-collapsed");
    const honorBanner = !goalOpen && honorState.bannerHonors.length
      ? renderHonorBanner(state, honorState.bannerHonors, honorState.ready.length)
      : "";
    this.patch("honor", honorBanner);
    if (honorState.newlyReady.length) this.cb.onHonorReady?.(honorState.newlyReady);
    const notices = renderNotices(state, view.tutorial);
    this.patch("notices", notices);
    // News and toasts come first. The suggestion waits until the player has free hands.
    const free = !view.tutorial && !tool && !selected && !view.visit && !view.activeModal && !view.toast && !notices && !honorBanner;
    this.patch("nudge", renderNudge(state, this.nudges.update(state, free, goalOpen, goalView, path)));
    this.patch("camera", renderCameraControls());
    this.patch(
      "place",
      renderPlacementBar(
        state,
        view.selectedTool,
        view.previewPos,
        view.demolishTargetId,
        view.justBuilt,
        view.roadPlan,
        view.roadKind, view.movingHouseId, view.facing, view.gardenHome, view.roadPick,
      ),
    );
    this.patch(
      "inspector",
      selected && !view.selectedTool ? renderInspector(state, selected, this.confirmDemolishId === selected.id, view.progress.earned.includes("gardener")) : "",
    );
    if (tool && tool !== "demolish" && tool !== "road") {
      this.dockPage = toolPage(tool);
    }
    updateBuildDock(this.regions.get("dock")!, state, view.movingHouseId ? null : tool, this.dockPage);

    this.root.classList.toggle("on-title", view.activeModal === "title");
    let modal = "";
    const redrawChart = dialogChanged || this.streets !== this.paintedStreets;
    if (view.activeModal==="chart" && !redrawChart) modal=this.lastHtml.get("modal") ?? "";
    else if (view.activeModal === "title") modal = renderTitle(state, isFreshGame(state, view.visited.length), view.account.user?.name ?? null, view.tutorial, true, this.unreadReleases, view.question);
    else if (view.activeModal === "saves" || view.activeModal === "newgame") {
      const fresh = view.activeModal === "newgame";
      modal = shell(view.library.prompt ? "save-confirm" : view.activeModal, fresh ? "island" : "save",
        fresh ? START.newGame : START.saves, renderLibrary(state,view.library,fresh),
        view.library.prompt ? renderSaveActions(view.library.prompt) : "", "modal-saves");
    }
    else if (view.activeModal === "atlas") modal = renderAtlas(state, view.progress, this.atlasTab, view.visited);
    else if (view.activeModal === "account") modal = renderAccount(view.account, view.progress, this.confirmation);
    else if (view.activeModal === "discoveries") modal = renderDiscoveries(state);
    else if (view.activeModal === "frontier") modal = this.confirmNewIsland ? renderModal(state,econ,"menu",ui) : renderFrontier(this.frontier);
    else if (view.activeModal) modal = renderModal(state, econ, view.activeModal, ui);
    const asking = !!this.root.querySelector(".save-question");
    this.patch("modal", modal);
    if (!asking && view.library.prompt) this.root.querySelector<HTMLElement>(".modal-saves [data-id=cancel]")?.focus({preventScroll:true});
    if (redrawChart && view.activeModal==="chart") {
      this.paintedStreets = this.streets;
      const chart=this.root.querySelector<HTMLCanvasElement>(".island-map canvas");
      if(chart)paintChart(chart,state,view.point,undefined,this.streets);
    }
    if (view.activeModal === "audio") syncMixer(this.root, view.mix);
    if (dialogChanged && view.activeModal) {
      const modalRegion = this.regions.get("modal");
      const target = returningFromNews
        ? modalRegion?.querySelector<HTMLElement>(".news-link")
        : view.activeModal === "harbor" && this.dream
          ? modalRegion?.querySelector<HTMLElement>('[data-action="dream"][data-id="back"]')
          : null;
      (target ?? modalRegion?.querySelector<HTMLElement>(".modal [data-action]"))?.focus({ preventScroll: true });
    }
    this.root.classList.toggle("has-modal", view.activeModal !== null);
    this.root.classList.toggle(
      "has-sheet",
      (this.lastHtml.get("place") ?? "") !== "" || (this.lastHtml.get("inspector") ?? "") !== "",
    );
  }

  // The top bar is replaced when stock changes. Sample the pulse from the
  // same absolute clock as the ship so a redraw never restarts it.
  // Only the opacity of its ring changes, which costs no repaint of the bar.
  private pulseGlow = -1;
  public syncTraderPulse(islandMs: number): void {
    if (!this.traderPulse) return;
    const glow = Math.round((0.5 - 0.5 * Math.cos(islandMs * Math.PI / 600)) * 12) / 20;
    if (glow === this.pulseGlow) return;
    this.pulseGlow = glow;
    this.traderPulse.style.setProperty("--glow", `${glow}`);
  }

  private paintClock(tick: number): void {
    // At 3× the clock advances twelve minutes a second. Keep the button and focus stable.
    const { year, day, phase, hour } = islandTime(tick);
    const face = `${year}/${day}/${phase}/${this.fixedDaylight}`;
    if (face !== this.clockFace) {
      this.clockFace = face;
      this.patch("time", renderTimeBadge(tick, this.fixedDaylight));
      return;
    }
    const label = this.regions.get("time")?.querySelector(".time-badge-clock");
    const text = formatIslandClock(hour);
    if (label && label.textContent !== text) label.textContent = text;
  }

  private patch(key: RegionKey, html: string): void {
    if (this.lastHtml.get(key) === html) return;
    this.lastHtml.set(key, html);
    const el = this.regions.get(key);
    if (!el) return;

    const scrolls = new Map<string, { left: number; top: number }>();
    for (const s of el.querySelectorAll<HTMLElement>("[data-scroll-key]")) {
      scrolls.set(s.dataset.scrollKey ?? "", { left: s.scrollLeft, top: s.scrollTop });
    }
    const active = document.activeElement;
    const focusSelector = active instanceof HTMLElement && el.contains(active) ? selectorFor(active) : null;

    el.innerHTML = html;
    if (key === "top") {
      this.traderPulse = el.querySelector(".ctl-trader.is-docked");
      this.pulseGlow = -1;
    }

    for (const s of el.querySelectorAll<HTMLElement>("[data-scroll-key]")) {
      const saved = scrolls.get(s.dataset.scrollKey ?? "");
      if (saved) {
        s.scrollLeft = saved.left;
        s.scrollTop = saved.top;
      }
    }
    if (focusSelector) {
      el.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
    }
  }

  /** Trades and shows larger amounts next to the good. The tapped row stays under the finger, whatever opens or closes. */
  private trade(dir: "buy" | "sell", good: GoodType, amount: number): void {
    const modal = this.regions.get("modal");
    const top = () => modal?.querySelector(`[data-action="trade"][data-dir="${dir}"][data-good="${good}"]:not([data-amount])`)?.getBoundingClientRect().top ?? 0;
    const settle = () => {
      const body = modal?.querySelector(".modal-body");
      if (body) body.scrollTop += top() - before;
      return body?.getBoundingClientRect().bottom ?? Infinity;
    };
    const before = top();
    const open = this.traded[good];
    this.traded[good] = { dir, above: open?.above ?? false };
    this.cb.onTrade(dir, good, amount);
    const edge = settle();
    const more = modal?.querySelector(`.trade-more[data-more="${good}"]`)?.getBoundingClientRect();
    if (open || !more || more.bottom <= edge) return;
    this.traded[good]!.above = true;
    this.repaint();
    settle();
  }

  private handleClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    const el = target?.closest<HTMLElement>("[data-action]");
    // The press is over; allow the callback's own render to go through immediately.
    this.pointerHeld = false;
    this.holdUntil = 0;
    if (!el || el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") return;

    if (this.lastView?.account.busy) return;
    const d = el.dataset;
    if (d.nudge) this.nudges.settle(true);
    switch (d.action) {
      case "nudge-close":
        this.nudges.settle(false);
        this.repaint();
        return;
      case "path-skip": {
        const step = PATH_STEPS.find((step) => step === d.id);
        if (step && this.lastView) this.nudges.skip(this.lastView.state, step);
        this.repaint();
        return;
      }
      case "discovery-show": {
        const node = this.root.querySelector<HTMLElement>(`.modal-discoveries [data-discovery="${CSS.escape(d.id ?? "")}"]`);
        node?.scrollIntoView({ block: "center" });
        node?.querySelector<HTMLElement>("[data-action=research]")?.focus({ preventScroll: true });
        return;
      }
      case "honor-dismiss":
        if (this.lastView) this.honorTracker.dismiss(this.lastView.state);
        this.repaint();
        return;
      case "close-modal-bg":
        if (target === el) this.cb.onOpenModal(null);
        return;
      case "select-tool":
        this.cb.onSelectTool(d.tool as Tool, d.keep !== "1", d.guided === "1");
        return;
      case "confirm-placement":
        this.cb.onConfirmPlacement();
        return;
      case "cancel-placement":
        this.cb.onCancelPlacement();
        return;
      case "title":
        this.cb.onTitle(d.id ?? "",d.slot,this.root.querySelector<HTMLInputElement>("#save-name")?.value,
          this.root.querySelector<HTMLInputElement>("#start-guide")?.checked,
          this.root.querySelector<HTMLInputElement>('[name="economy-mode"]:checked')?.value);
        return;
      case "question":
        this.cb.onQuestion(stopReasons.find((reason) => reason === d.id) ?? null);
        // The pressed button is gone. Keep the keyboard on the start screen.
        this.root.querySelector<HTMLElement>(".title-btn.is-primary")?.focus({ preventScroll: true });
        return;
      case "short-wait":
        this.cb.onShortWait(el.getAttribute("aria-pressed") !== "true");
        return;
      case "speed":
        this.cb.onSetSpeed(Number(d.speed) as 0 | 1 | 2 | 3);
        return;
      case "neighbor":
      case "council-pick":
      case "council-back": {
        if(d.action==="neighbor" && THREADS.includes(d.id as Thread))this.council.thread=d.id as Thread;
        this.council.choice=d.action==="council-pick" && (d.id==="0"||d.id==="1") ? Number(d.id) as Choice:null;
        this.repaint();
        this.root.querySelector<HTMLElement>(".modal-council .modal-body")?.scrollTo({top:0});
        if(d.action!=="neighbor") this.root.querySelector<HTMLElement>(this.council.choice===null?".council-tabs [aria-pressed=true]":".council-confirm button")?.focus({preventScroll:true});
        return;
      }
      case "council-accept":
      case "council-view":
        if(d.action==="council-view" || this.council.choice!==null)
          this.cb.onCouncil(this.council.thread,this.council.choice);
        return;
      case "visit":
        if(d.id === "routes" || d.id === "orbit" || d.id === "cart" || d.id === "walk" || d.id === "bay" || d.id === "life")this.cb.onVisit(d.id, d.home ? Number(d.home) : undefined);
        return;
      case "observe":
        this.cb.onObserve();
        return;
      case "visit-control":
        this.cb.onVisitControl(d.id??"");
        return;
      case "chart-mode": {
        const streets = d.id === "streets";
        if (streets === this.streets) return;
        this.streets = streets;
        this.aim = undefined;
        this.repaint();
        this.root.querySelector(".modal-chart .modal-body")?.scrollTo(0,0);
        return;
      }
      case "chart-list": {
        const list=this.root.querySelector<HTMLElement>(".street-guide");
        if(list){list.tabIndex=-1;list.focus({preventScroll:true});list.scrollIntoView({block:"start"});}
        return;
      }
      case "chart-locate": {
        if (!this.lastView) return;
        const {state,point}=this.lastView;
        const b=state.buildings.find(b=>b.id===Number(d.id));
        const canvas=this.root.querySelector<HTMLCanvasElement>(".island-map canvas");
        if(!b||!canvas) return;
        this.root.querySelector(".street-entry.is-located")?.classList.remove("is-located");
        el.closest(".street-entry")?.classList.add("is-located");
        this.aim = buildingCenter(b);
        paintChart(canvas,state,point,this.aim,true);
        const paper = canvas.closest(".island-paper");
        if (paper && getComputedStyle(paper).position !== "sticky") {
          this.root.querySelector(".modal-chart .modal-body")?.scrollTo(0,0);
          canvas.parentElement?.focus({preventScroll:true});
        }
        return;
      }
      case "chart-focus": {
        const b=this.lastView?.state.buildings.find(b=>b.id===Number(d.id));
        if(b)this.cb.onJump(b,b.id);
        return;
      }
      case "chart-jump": {
        if (!this.lastView) return;
        const {point,state}=this.lastView;
        const r=el.querySelector("canvas")!.getBoundingClientRect();
        const local = this.streets ? streetPoint : chartPoint;
        const pos = ev.detail === 0
          ? this.aim ?? (this.streets ? streetPoint(state,.5,.5) : {x:point.x,y:point.y})
          : local(state,(ev.clientX-r.left)/r.width,(ev.clientY-r.top)/r.height);
        const building = !this.streets ? undefined : ev.detail === 0
          ? getBuildingAt(state,Math.round(pos.x),Math.round(pos.y))
          : streetHit(state,(ev.clientX-r.left)/r.width,(ev.clientY-r.top)/r.height,r.width);
        this.cb.onJump(pos,building?.type === "road" ? undefined : building?.id);
        return;
      }
      case "fleet-jump": {
        const panel = this.root.querySelector<HTMLElement>(".modal-shipping .shp-" + d.id);
        if (panel) {
          panel.tabIndex = -1;
          panel.focus({preventScroll:true});
          panel.scrollIntoView({block:"start"});
        }
        return;
      }
      case "shipping":
        if (d.id) this.cb.onShipping(d.id);
        return;
      case "campaign": {
        const op = d.id ?? "";
        if (op === "next" || op === "prev") this.mission = (this.mission + (op === "next" ? 10 : 90)) % 100;
        else if (/^port-\d{1,2}$/.test(op)) this.mission = Number(op.slice(5));
        else if (op === "begin" || op === "back") {
          this.confirmMission = op === "begin";
          this.gift = null;
        } else if (this.confirmMission && /^gift-\d$/.test(op)) {
          const guild = Number(op.slice(5));
          this.gift = guild === this.gift ? null : guild;
        }
        else if (op === "browse") this.browse = true;
        else if (op === "resume" && this.lastView?.state.expedition) this.browse = false;
        else {
          if (op === "start" && !this.confirmMission) return;
          if (op === "resume") this.browse = false;
          this.cb.onCampaign(op,this.mission,this.gift);
          return;
        }
        this.repaint();
        if (!op.startsWith("gift-") && !op.startsWith("port-") && op !== "next" && op !== "prev")
          this.root.querySelector<HTMLElement>(".modal-campaign .modal-body")?.scrollTo({top:0});
        return;
      }
      case "performance":
        this.performanceOverlay.select(d.id);
        return;
      case "cycle-performance":
        this.performanceOverlay.cycle();
        return;
      case "set-daylight":
      case "toggle-daylight":
        this.fixedDaylight = d.action === "set-daylight" ? d.id === "true" : !this.fixedDaylight;
        if (!this.trial) writeFlag(DAYLIGHT_KEY, this.fixedDaylight);
        this.repaint();
        return;
      case "mix":
        if (d.id === "music" || d.id === "effects" || d.id === "voice" || d.id === "preview" || d.id === "master" || d.id === "next" || d.id === "sample") {
          this.cb.onMixer(d.id);
        }
        return;
      case "map-toggle":
        this.cb.onMapToggle();
        return;
      case "suggest":
        this.cb.onSuggest();
        return;
      case "dock-page":
        this.dockPage = d.page === "craft" || d.page === "learning" || d.page === "gardens" ? d.page : "village";
        if (this.lastView?.selectedTool) this.cb.onSelectTool(this.lastView.selectedTool, true);
        this.repaint();
        return;
      case "atlas-tab":
        this.atlasTab = d.tab === "medals" ? "medals" : "maps";
        this.repaint();
        return;
      case "sail":
        this.cb.onSail(Number(d.seed));
        return;
      case "account": {
        const cmd = d.command;
        if (!cmd || cmd === "cancel") {
          this.confirmation = null;
          this.repaint();
        } else if ((cmd === "delete" || cmd === "device" || cmd === "cloud") && this.confirmation !== cmd) {
          this.confirmation = cmd;
          this.repaint();
        } else {
          this.confirmation = null;
          this.cb.onAccount(
            cmd as AccountAction,
            this.root.querySelector<HTMLInputElement>("#captain-name")?.value.trim() ?? "",
          );
        }
        return;
      }
      case "open-modal": {
        const m = d.modal;
        if (m === "neighbors") this.person = d.person === undefined ? undefined : Number(d.person);
        if (m === "economy" && d.good && this.lastView && Object.hasOwn(this.lastView.state.goods, d.good)) this.flowGood = d.good as GoodType;
        if (m === "atlas") this.atlasTab = d.tab === "medals" ? "medals" : "maps";
        if (d.tab === "goals" || d.tab === "treasury" || d.tab === "chronicle") this.bookTab = d.tab;
        else if (m === "harbor") this.bookTab = "goals";
        this.pickedDream = m === "harbor" && isAmbition(d.dream) ? d.dream : undefined;
        this.cb.onOpenModal(
          m === "releases" || m === "neighbors" || m === "celebration" || m === "council" || m === "chart" || m === "campaign" || m === "shipping" || m === "audio" || m === "calendar" || m === "frontier" || m === "discoveries" || m === "economy" || m === "trader" || m === "menu" || m === "harbor" || m === "atlas" || m === "account"
            ? m
            : null,
        );
        return;
      }
      case "folk-garden":
        if (d.tool==="rose_garden"||d.tool==="linden"||d.tool==="fountain")this.cb.onGardenPlan(Number(d.home),d.tool);
        return;
      case "folk-walk":
        if (this.lastModal === "neighbors") this.cb.onWalkWith(Number(d.home));
        return;
      case "folk-page":
      case "folk-reply": {
        if (this.lastModal !== "neighbors") return;
        this.person = Number(d.id);
        if(d.action==="folk-page") this.repaint();
        else if(d.choice==="0" || d.choice==="1" || d.choice==="open")
          this.cb.onLetter(this.person,Number(d.home),d.choice==="open"?"open":d.choice==="0"?0:1);
        const page=this.root.querySelector<HTMLElement>(".folk-page");
        page?.closest(".modal-body")?.scrollTo(0,0);
        page?.focus({preventScroll:true});
        return;
      }
      case "commission":
        this.cb.onCommission(d.id??"");
        return;
      case "stall":
        this.cb.onStall(d.id??"");
        return;
      case "dream": {
        const kind = d.kind;
        if (!isAmbition(kind) || this.lastModal !== "harbor") return;
        const fund = this.dream === kind && d.id === "fund";
        this.dream = d.id === "ask" ? kind : undefined;
        if (d.id === "follow") this.goalCollapsed = false;
        if (d.id === "follow" || fund) this.cb.onDream(kind, fund);
        this.repaint();
        if (this.dream) {
          this.root.querySelector<HTMLElement>(".modal .modal-body")?.scrollTo({ top: 0 });
          this.root.querySelector<HTMLElement>('[data-action="dream"][data-id="back"]')?.focus({ preventScroll: true });
        }
        return;
      }
      case "book-tab":
        if (d.tab === "goals" || d.tab === "treasury" || d.tab === "chronicle") {
          this.bookTab = d.tab;
          this.repaint();
        }
        return;
      case "toggle-goal":
        if (this.lastView?.waiting) this.cb.onShortWait(false);
        if (this.lastView?.selectedTool) {
          this.expandedDuringPlacement = !this.expandedDuringPlacement;
        } else {
          this.goalCollapsed = this.root.querySelector(".goal-toggle")?.getAttribute("aria-expanded") === "true";
          if (!this.trial) writeFlag(GOAL_COLLAPSED_KEY, this.goalCollapsed);
        }
        this.repaint();
        return;
      case "focus-notice":
        this.cb.onFocusNotice(Number(d.id));
        return;
      case "flow-good":
        if (d.good && this.lastView && Object.hasOwn(this.lastView.state.goods, d.good)) {
          this.flowGood = d.good as GoodType;
          this.repaint();
          this.root.querySelector<HTMLElement>(`[data-action="flow-good"][data-good="${this.flowGood}"]`)?.focus({ preventScroll: true });
        }
        return;
      case "focus-building":
        this.cb.onFocusBuilding(Number(d.id), { x: Number(d.x), y: Number(d.y) });
        return;
      case "zoom":
      case "rotate":
      case "tilt":
        if (ev.detail === 0 || this.heldButton !== el) this.cb.onAdjustCamera(d.action, Number(d.direction));
        this.heldButton = undefined;
        return;
      case "closeup":
        this.cb.onToggleCloseup();
        return;
      case "center-kontor":
        this.cb.onCenterKontor();
        return;
      case "close-inspector":
        this.cb.onCloseInspector();
        return;
      case "toggle-pause":
        this.cb.onTogglePauseBuilding(Number(d.id));
        return;
      case "extinguish":
        this.cb.onExtinguishFire(Number(d.id));
        return;
      case "demolish-now":
        this.confirmDemolishId = Number(d.id);
        this.repaint();
        return;
      case "cancel-demolish":
        this.confirmDemolishId = null;
        this.repaint();
        return;
      case "confirm-demolish":
        this.confirmDemolishId = null;
        this.cb.onDemolishBuilding(Number(d.id));
        return;
      case "tax":
        this.cb.onSetTaxLevel(d.level as TaxLevel);
        return;
      case "trade":
        this.trade(d.dir as "buy" | "sell", d.good as GoodType, Number(d.amount) || this.tradeAmount);
        return;
      case "trade-amount":
        this.tradeAmount = Number(d.amount) || TRADE_STEP;
        if (this.tradeAmount !== Infinity) {
          this.usualAmount = this.tradeAmount;
          // A test island must not change the player's own choice.
          if (!this.trial) writeTradeAmount(this.tradeAmount);
        }
        this.repaint();
        return;
      case "trade-rules":
        this.tradeRules = !this.tradeRules || !!d.good;
        this.repaint();
        if (d.good) {
          const picker = this.regions.get("modal")?.querySelector<HTMLElement>(`[data-rule="${d.good}"] [data-side="${d.side}"]`);
          picker?.closest("li")?.scrollIntoView({ block: "center" });
          picker?.focus({ preventScroll: true });
        }
        return;
      case "fulfill-order":
        this.cb.onFulfillOrder();
        return;
      case "save-now":
        this.cb.onSaveNow();
        return;
      case "export-save":
        this.cb.onExportSave();
        return;
      case "import-save":
        this.triggerImportFile();
        return;
      case "house-move":
        this.cb.onBuilding("move");
        return;
      case "building-turn":
        this.cb.onBuilding("turn");
        return;
      case "building-reverse":
        this.cb.onBuilding("reverse");
        return;
      case "building-auto":
        this.cb.onBuilding("auto");
        return;
      case "plan-connection":
        this.cb.onConnect();
        return;
      case "road-kind":
        this.cb.onRoadKind(d.kind === "stone" ? "stone" : "dirt");
        return;
      case "milestones":
        this.root.querySelector<HTMLElement>("#disc-ms-title")?.scrollIntoView({block:"start"});
        return;
      case "research":
        if (d.id) this.cb.onResearch(d.id);
        return;
      case "frontier-shape":
        this.frontier.shape = d.shape as FrontierSettings["shape"];
        this.repaint();
        return;
      case "frontier-size":
        this.frontier.size = FRONTIER_SIZES.find(size => size === Number(d.size)) ?? this.frontier.size;
        this.repaint();
        return;
      case "frontier-reroll":
        this.frontier.number = 1 + crypto.getRandomValues(new Uint32Array(1))[0]! % FRONTIER_NUMBER_MAX;
        this.repaint();
        return;
      case "frontier-apply":
      case "new-island": {
        const input = this.root.querySelector<HTMLInputElement>("#frontier-number");
        if (input) {
          if (!input.reportValidity()) return;
          const n = Number(input.value);
          if (!Number.isInteger(n) || n < 1 || n > FRONTIER_NUMBER_MAX) {
            input.focus();
            return;
          }
          this.frontier.number = n;
          if (d.action === "frontier-apply") {
            this.repaint();
            this.root.querySelector<HTMLElement>(".frontier-body")?.scrollTo({ top: 0 });
            return;
          }
        }
        this.confirmNewIsland = true;
        this.repaint();
        this.root.querySelector<HTMLButtonElement>('[data-action="cancel-new-island"]')?.focus();
        return;
      }
      case "cancel-new-island":
        this.confirmNewIsland = false;
        this.repaint();
        return;
      case "confirm-new-island":
        this.confirmNewIsland = false;
        this.cb.onNewIsland(encodeFrontierSeed(this.frontier));
        return;
    }
  }

  private triggerImportFile(): void {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      this.cb.onImportSave(await file.text());
    };
    input.click();
  }
}

/** Stable selector for re-finding an equivalent control after its region was re-rendered. */
function selectorFor(el: HTMLElement): string | null {
  const host = el.closest<HTMLElement>("[data-action]");
  if (!host) return null;
  const parts = Object.entries(host.dataset).map(
    ([key, value]) => `[data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(value ?? "")}"]`,
  );
  return parts.join("");
}

function readFlag(key: string): boolean | null {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? null : saved === "1";
  } catch {
    return null;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Per-viewer convenience only; ignore storage failures.
  }
}

function readNudges(seed: number): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(NUDGE_KEY + seed) ?? "[]");
    return Array.isArray(saved) ? saved.filter((key) => typeof key === "string") : [];
  } catch {
    return [];
  }
}

function writeNudges(seed: number, keys: string[]): void {
  try {
    if (keys.length) localStorage.setItem(NUDGE_KEY + seed, JSON.stringify(keys));
    else localStorage.removeItem(NUDGE_KEY + seed);
  } catch {
    // Without storage, suggestions still stay closed for this visit.
  }
}

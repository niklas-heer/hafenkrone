/**
 * HUD controller. Renders the HUD as independent regions and patches only the
 * regions whose markup changed. While a finger or mouse button is down on the
 * HUD, updates wait, so a button is never replaced between press and release.
 * Scroll positions and keyboard focus survive every patch.
 */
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
import { DISCOVERY_BUILDINGS, discoveryPoints } from "../engine/discoveries.ts";
import { encodeFrontierSeed, FRONTIER_SIZES, FRONTIER_NUMBER_MAX, type FrontierSettings } from "../engine/frontiers.ts";
import type { RoadKind, Facing } from "../engine/types.ts";
import type { RoadPlan } from "../engine/roads.ts";
import { renderSurvey } from "./planning.ts";
import type { AccountView } from "../account/profile.ts";
import { ISLANDS, type Progress } from "../engine/voyages.ts";
import { renderAccount, renderCompass, type AccountAction, type Confirmation } from "./account.ts";
import { renderAtlas } from "./atlas.ts";
import { computeEconomySummary } from "../engine/simulation.ts";
import type { GameState, GoodType, GridPos, TaxLevel } from "../engine/types.ts";
import { TRADE_STEP } from "./advice.ts";
import { renderInspector } from "./inspector.ts";
import { renderModal, type BookTab, type ModalKind, type ModalUiState } from "./modals.ts";
import {
  industryTool,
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

export interface HudCallbacks {
  /** `toggle` deselects when the tool is already active (dock); guidance buttons always select. */
  onSelectTool: (tool: Tool, toggle: boolean) => void;
  onConfirmPlacement: () => void;
  onCancelPlacement: () => void;
  onSetSpeed: (speed: 0 | 1 | 2 | 3) => void;
  onMixer: (action: MixerAction) => void;
  onMapToggle: () => void;
  onSuggest: () => void;
  onVolume: (channel: AudioChannel, volume: number, commit: boolean) => AudioMix;
  onOpenModal: (modal: ModalKind) => void;
  onFocusNotice: (noticeId: number) => void;
  onFocusBuilding: (buildingId: number, pos: GridPos) => void;
  onZoomDelta: (factor: number) => void;
  onRotateDelta: (radians: number) => void;
  onToggleCloseup: () => void;
  onCenterKontor: () => void;
  onCloseInspector: () => void;
  onTogglePauseBuilding: (buildingId: number) => void;
  onExtinguishFire: (buildingId: number) => void;
  onDemolishBuilding: (buildingId: number) => void;
  onSetTaxLevel: (level: TaxLevel) => void;
  onTrade: (action: "buy" | "sell", good: GoodType, amount: number) => void;
  onFulfillOrder: () => void;
  onSaveNow: () => void;
  onExportSave: () => void;
  onImportSave: (json: string) => void;
  onCampaign: (command: string, id: number, guild: number | null) => void;
  onShipping: (id: string) => void;
  onCouncil: (thread: Thread, option: Choice | null) => void;
  onJump: (pos: GridPos, id?: number) => void;
  onVisit: (mode: Visit) => void;
  onVisitControl: (command: string) => void;
  onNewIsland: (seed:number) => void;
  onResearch: (id:string) => void;
  onRoadKind: (kind:RoadKind) => void;
  onBuilding: (action: "move" | "turn" | "reverse" | "auto") => void;
  onSail: (seed: number) => void;
  onAccount: (command: AccountAction, name: string) => void;
}

export interface HudViewState {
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
  roadKind: RoadKind;
  movingHouseId: number | null;
  facing?: Facing;
  point: ViewPoint;
  visit?: VisitView;
  activeModal: ModalKind;
  toast: { text: string; tone: ToastTone; medal?: string } | null;
}

type RegionKey = "town" | "visit" | "time" | "compass" | "top" | "toast" | "goal" | "notices" | "camera" | "place" | "inspector" | "dock" | "modal";

const REGION_LAYOUT = `
  <header class="hud-top" data-region="top"></header>
  <div class="hud-toast" data-region="toast"></div>
  <aside class="hud-left">
    <div data-region="compass"></div>
    <div data-region="goal"></div>
    <div data-region="town"></div>
    <div data-region="notices"></div>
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
/** Keep the HUD still this long after a release, until the synthesized click arrives. */
const RELEASE_HOLD_MS = 400;
const DAYLIGHT_KEY = "hafenkrone.ui.daylightOnly";
const GOAL_COLLAPSED_KEY = "hafenkrone.ui.goalCollapsed";

export class HudController {
  private readonly root: HTMLElement;
  private readonly cb: HudCallbacks;
  private readonly regions = new Map<RegionKey, HTMLElement>();
  private readonly lastHtml = new Map<RegionKey, string>();

  private pointerHeld = false;
  private holdUntil = 0;
  private lastRenderAt = 0;
  private pendingView: HudViewState | null = null;
  private lastView: HudViewState | null = null;

  private industry = false;
  private learning = false;
  private clockFace = "";
  private traderPulse: HTMLElement | null = null;
  private fixedDaylight: boolean;

  public get daylightOnly(): boolean {
    return this.fixedDaylight;
  }

  private goalCollapsed =
    readFlag(GOAL_COLLAPSED_KEY) ?? window.matchMedia("(max-width: 580px), (max-height: 580px)").matches;
  private expandedDuringPlacement = false;
  private atlasTab: "maps" | "medals" = "maps";
  private confirmation: Confirmation | null = null;
  private bookTab: BookTab = "goals";
  private frontier: FrontierSettings = {shape:"cape", size:128, number:1 + Date.now() % FRONTIER_NUMBER_MAX};
  private council:CouncilSelection = {thread:"garden",choice:null};
  private pickedThread?:Thread;
  private aim?:GridPos;
  public showNeighbor(thread:Thread) { this.pickedThread=thread; }
  private mission = 0;
  private browse = false;
  private confirmMission = false;
  private gift: number | null = null;
  private confirmNewIsland = false;
  private confirmDemolishId: number | null = null;
  private lastModal: ModalKind = null;
  private lastSelectedId: number | null = null;

  constructor(root: HTMLElement, cb: HudCallbacks, newGame = true) {
    this.fixedDaylight = readFlag(DAYLIGHT_KEY) ?? newGame;
    if (newGame && this.fixedDaylight) writeFlag(DAYLIGHT_KEY, true);
    this.root = root;
    this.cb = cb;
    root.innerHTML = REGION_LAYOUT;
    for (const el of root.querySelectorAll<HTMLElement>("[data-region]")) {
      this.regions.set(el.dataset.region as RegionKey, el);
    }

    root.addEventListener("keydown", (ev) => {
      if ((ev.target as HTMLElement)?.matches(".island-map") && ev.key.startsWith("Arrow") && this.lastView) {
        const {point,state}=this.lastView;
        const {x,y}=this.aim ?? point;
        const step=ev.shiftKey?8:1;
        const tx=x+(ev.key==="ArrowLeft"?-step:ev.key==="ArrowRight"?step:0);
        const ty=y+(ev.key==="ArrowUp"?-step:ev.key==="ArrowDown"?step:0);
        this.aim=chartPoint(state,(tx+.5)/state.mapWidth,(ty+.5)/state.mapHeight);
        paintChart(this.root.querySelector<HTMLCanvasElement>(".island-map canvas")!,state,point,this.aim);
        ev.preventDefault();
        return;
      }
      if (ev.key === "Enter" && (ev.target as HTMLElement)?.id === "frontier-number") {
        ev.preventDefault();
        root.querySelector<HTMLButtonElement>('[data-action="frontier-apply"]')?.click();
        return;
      }
      if (ev.key !== "Tab" || !this.lastModal) return;
      const buttons = root.querySelectorAll<HTMLButtonElement>(
        ".modal button:enabled, .modal input:enabled, .modal a[href]",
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
    root.addEventListener("click", (ev) => this.handleClick(ev));
    root.addEventListener("pointerdown", () => {
      this.pointerHeld = true;
    });
    const release = () => {
      if (!this.pointerHeld) return;
      this.pointerHeld = false;
      this.holdUntil = performance.now() + RELEASE_HOLD_MS;
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("blur", release);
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
    if (!force && this.pendingView === null && now - this.lastRenderAt < RENDER_INTERVAL_MS) return;
    this.pendingView = null;
    this.lastRenderAt = now;
    this.paint(view);
  }

  public get confirmingDemolition(): boolean {
    return this.confirmDemolishId !== null;
  }

  /** Clears local confirmation prompts. Returns true if one was open (Escape handling). */
  public cancelLocalPrompt(): boolean {
    if (this.lastView?.account.busy) return true;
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
    if (dialogChanged) {
      this.confirmation = null;
      for (const [region, el] of this.regions) {
        if (region !== "modal") el.inert = view.activeModal !== null;
      }
      if (this.lastModal === "frontier") this.confirmNewIsland = false;
      this.confirmMission = false;
      this.aim=undefined;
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
    const ui: ModalUiState = {
      council:this.council,point:view.point,
      campaign: { gift:this.gift, id: this.mission, browse: this.browse, confirm: this.confirmMission, saved, seals: view.seals ?? [] },
      daylightOnly: this.fixedDaylight,
      bookTab: this.bookTab,
      confirmNewIsland: this.confirmNewIsland,
      frontier: this.frontier,
      freeSeed: view.visited.find((seed) => seed !== state.seed && missionIndex(seed) === null && !ISLANDS.some((i) => i.seed === seed)),
    };

    const tool = view.selectedTool;
    this.patch(
      "compass",
      tool && tool !== "demolish" && tool !== "road"
        ? renderSurvey(state, tool, view.previewPos, view.showSites, view.movingHouseId)
        : tool || selected
          ? ""
          : renderCompass(state.seed, view.progress, view.account, discoveryPoints(state)),
    );
    this.paintClock(state.tick);
    this.patch("top", renderTopBar(state, econ, view.mix));
    const showToast =
      !view.activeModal ||
      view.toast?.tone === "error" ||
      (!view.toast?.medal && !["celebration", "council", "chart", "campaign", "shipping", "atlas", "calendar", "harbor"].includes(view.activeModal));
    this.patch("toast", showToast ? renderToast(view.toast) : "");
    if (!view.selectedTool) this.expandedDuringPlacement = false;
    this.patch("goal", renderGoalCard(state, view.selectedTool ? !this.expandedDuringPlacement : this.goalCollapsed));
    this.patch("town",view.selectedTool || selected ? "" : renderTownLinks(state));
    this.root.classList.toggle("visiting", Boolean(view.visit));
    this.patch("visit",view.visit?renderVisit(view.visit):"");
    this.patch("notices", renderNotices(state));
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
        view.roadKind, view.movingHouseId, view.facing,
      ),
    );
    this.patch(
      "inspector",
      selected && !view.selectedTool ? renderInspector(state, selected, this.confirmDemolishId === selected.id) : "",
    );
    if (tool && tool !== "demolish" && tool !== "road") {
      this.learning = !!DISCOVERY_BUILDINGS[tool];
      this.industry = industryTool(tool);
    }
    updateBuildDock(this.regions.get("dock")!, state, view.movingHouseId ? null : tool, this.industry, this.learning);

    let modal = "";
    if (view.activeModal==="chart" && !dialogChanged) modal=this.lastHtml.get("modal") ?? "";
    else if (view.activeModal === "atlas") modal = renderAtlas(state, view.progress, this.atlasTab, view.visited);
    else if (view.activeModal === "account") modal = renderAccount(view.account, view.progress, this.confirmation);
    else if (view.activeModal === "discoveries") modal = renderDiscoveries(state);
    else if (view.activeModal === "frontier") modal = this.confirmNewIsland ? renderModal(state,econ,"menu",ui) : renderFrontier(this.frontier);
    else if (view.activeModal) modal = renderModal(state, econ, view.activeModal, ui);
    this.patch("modal", modal);
    if (dialogChanged && view.activeModal==="chart") {
      const chart=this.root.querySelector<HTMLCanvasElement>(".island-map canvas");
      if(chart)paintChart(chart,state,view.point);
    }
    if (view.activeModal === "audio") syncMixer(this.root, view.mix);
    if (dialogChanged && view.activeModal) {
      this.regions.get("modal")?.querySelector<HTMLElement>(".modal [data-action]")?.focus({ preventScroll: true });
    }
    this.root.classList.toggle("has-modal", view.activeModal !== null);
    this.root.classList.toggle(
      "has-sheet",
      (this.lastHtml.get("place") ?? "") !== "" || (this.lastHtml.get("inspector") ?? "") !== "",
    );
  }

  // The top bar is replaced when stock changes. Sample the pulse from the
  // same absolute clock as the ship so a redraw never restarts it.
  public syncTraderPulse(islandMs: number): void {
    if (this.traderPulse) this.traderPulse.style.animationDelay = `-${islandMs % 2400}ms`;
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
    if (key === "top") this.traderPulse = el.querySelector(".ctl-trader.is-docked");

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

  private handleClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    const el = target?.closest<HTMLElement>("[data-action]");
    // The press is over; allow the callback's own render to go through immediately.
    this.pointerHeld = false;
    this.holdUntil = 0;
    if (!el || el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") return;

    if (this.lastView?.account.busy) return;
    const d = el.dataset;
    switch (d.action) {
      case "close-modal-bg":
        if (target === el) this.cb.onOpenModal(null);
        return;
      case "select-tool":
        this.cb.onSelectTool(d.tool as Tool, d.keep !== "1");
        return;
      case "confirm-placement":
        this.cb.onConfirmPlacement();
        return;
      case "cancel-placement":
        this.cb.onCancelPlacement();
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
        if(d.id === "orbit" || d.id === "cart" || d.id === "walk" || d.id === "bay")this.cb.onVisit(d.id);
        return;
      case "visit-control":
        this.cb.onVisitControl(d.id??"");
        return;
      case "chart-focus": {
        const b=this.lastView?.state.buildings.find(b=>b.id===Number(d.id));
        if(b)this.cb.onJump(b,b.id);
        return;
      }
      case "chart-jump": {
        if (!this.lastView) return;
        const {point,state}=this.lastView;
        const r=el.querySelector("canvas")!.getBoundingClientRect();
        const pos=ev.detail===0?this.aim??{x:point.x,y:point.y}:chartPoint(state,(ev.clientX-r.left)/r.width,(ev.clientY-r.top)/r.height);
        this.cb.onJump(pos);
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
      case "set-daylight":
      case "toggle-daylight":
        this.fixedDaylight = d.action === "set-daylight" ? d.id === "true" : !this.fixedDaylight;
        writeFlag(DAYLIGHT_KEY, this.fixedDaylight);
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
        this.industry = d.page === "craft";
        this.learning = d.page === "learning";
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
        if (m === "atlas") this.atlasTab = d.tab === "medals" ? "medals" : "maps";
        if (d.tab === "goals" || d.tab === "treasury" || d.tab === "chronicle") this.bookTab = d.tab;
        else if (m === "harbor") this.bookTab = "goals";
        this.cb.onOpenModal(
          m === "council" || m === "chart" || m === "campaign" || m === "shipping" || m === "audio" || m === "calendar" || m === "frontier" || m === "discoveries" || m === "economy" || m === "trader" || m === "menu" || m === "harbor" || m === "atlas" || m === "account"
            ? m
            : null,
        );
        return;
      }
      case "book-tab":
        if (d.tab === "goals" || d.tab === "treasury" || d.tab === "chronicle") {
          this.bookTab = d.tab;
          this.repaint();
        }
        return;
      case "toggle-goal":
        if (this.lastView?.selectedTool) {
          this.expandedDuringPlacement = !this.expandedDuringPlacement;
        } else {
          this.goalCollapsed = !this.goalCollapsed;
          writeFlag(GOAL_COLLAPSED_KEY, this.goalCollapsed);
        }
        this.repaint();
        return;
      case "focus-notice":
        this.cb.onFocusNotice(Number(d.id));
        return;
      case "focus-building":
        this.cb.onFocusBuilding(Number(d.id), { x: Number(d.x), y: Number(d.y) });
        return;
      case "zoom":
        this.cb.onZoomDelta(Number(d.factor) || 1);
        return;
      case "rotate":
        this.cb.onRotateDelta(Number(d.delta) || 0);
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
        this.cb.onTrade(d.dir as "buy" | "sell", d.good as GoodType, TRADE_STEP);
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

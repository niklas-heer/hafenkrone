import { nativeScene } from "#island-scene";
import { LANGUAGE } from "./i18n/language.ts";
import { language } from "./i18n/locale.ts";
import { switchLanguage } from "./ui/language.ts";
import { checkAccess, forgetAccess, offlineAccess } from "./account/admission.ts";
import { initSimulation, setSimulationBackendMode } from "./simulation/init.ts";
import { breathe, launchProgress, revealIsland } from "./ui/launch.ts";
import { registerServiceWorker } from "./pwa/register.ts";
import { layout, Recorder } from "./recording/recorder.ts";
import { previewHouseMove } from "./engine/housing.ts";
import { openTrial, Trial } from "./account/trial.ts";
import { PLAY } from "./i18n/playtest.ts";
import { showRecording, showReport, showPlaytest, sampleControls, trialControls } from "./ui/playtest.ts";
import { sampleStock } from "./engine/flows.ts";
import { FIRSTS } from "./engine/story.ts";
import { commission } from "./engine/works.ts";
import { WORK_TEXT } from "./i18n/works.ts";
import { bookStall } from "./engine/market.ts";
import { endow, followAmbition, honorSite } from "./engine/ambitions.ts";
import { MEMORY, TITLES } from "./i18n/story.ts";
import "./styles/story.css";
import "./styles/neighbors.css";
import { PEOPLE } from "./i18n/neighbors.ts";
import { replyToNeighbor } from "./engine/neighbors.ts";
import { kontorBeaconOffset } from "./render/coastLayout.ts";
import { StreetRuntime } from "./mobility/runtime.ts";
import { StreetVisit } from "./mobility/visit.ts";
import "./styles/streets.css";
import "./styles/household.css";
import "./styles/releases.css";
import { TownVisit, streetMeeting } from "./render/townVisit.ts";
import { councilQuay } from "./render/councilQuay.ts";
import { VIEW } from "./i18n/islandView.ts";
import { chapter, decide } from "./engine/neighborhood.ts";
import { C } from "./i18n/campaign.ts";
import { CAMPAIGN_BASE, missionIndex } from "./engine/destinations.ts";
import { purchaseForExhibition, chooseCharter, contribute, currentStage, finishStage } from "./engine/campaign.ts";
import { shippingAction } from "./engine/shipping.ts";
import { parseName } from "./account/rules.ts";
import "./styles/main.css";
import "./styles/performance.css";
import "./styles/planning.css";
import "./styles/economy.css";
import "./styles/flows.css";
import { isGarden, gardenImpact, fitsGardenPlan } from "./engine/gardens.ts";
import { GARDEN } from "./i18n/gardens.ts";
import { buildingAccess, planConnection } from "./engine/connections.ts";
import { meetsStreetGrade } from "./engine/streetNetwork.ts";
import { buildRoad, planRoad, roadAccess, type RoadPlan } from "./engine/roads.ts";
import { surveySites } from "./engine/sites.ts";
import { PLAN } from "./i18n/planning.ts";
import { endTile, moveRoadEnd, nearestRoadStart, roadEndAt, roadEndIssue, type RoadEnd } from "./ui/roadEnds.ts";
import "./styles/atlas.css";
import "./styles/account.css";
import "./styles/frontier.css";
import { TOWN } from "./i18n/town.ts";
import "./styles/town.css";
import "./styles/discoveries.css";
import "./styles/calendar.css";
import "./styles/audio.css";
import "./styles/campaign.css";
import "./styles/shipping.css";
import "./styles/islandView.css";
import "./styles/start.css";
import "./styles/title.css";
import "./styles/nudges.css";
import "./styles/charterPath.css";
import "./styles/trade.css";
import { changeGame } from "./account/playthrough.ts";
import { SaveLibrary, SaveError } from "./account/saves.ts";
import { encodeFrontierSeed, FRONTIER_NUMBER_MAX } from "./engine/frontiers.ts";
import { beginWait, waitEnded, type ShortWait } from "./ui/shortWait.ts";
import { firstLetter, isFreshGame, tutorialStep, type LibraryView } from "./ui/start.ts";
import { count } from "./metrics.ts";
import { watchPlay } from "./pulse.ts";
import { PaceMeter } from "./pace.ts";
import { askNow, forgetQuestion, noteLongGame, returnEvents, settleQuestion } from "./visits.ts";
import type { Audience } from "./site-events.ts";
import { START, gameIsland } from "./i18n/start.ts";
import { gathering, islandDay } from "./engine/islandLife.ts";
import { endPlanAt, finishIslandFrame, islandTime, MAX_SIM_BUDGET_MS, planIslandFrame } from "./engine/calendar.ts";
import { buildingFacing, moveHouse, rotateBuilding, turnFacing } from "./engine/housing.ts";
import { research } from "./engine/discoveries.ts";
import type { RoadKind, Facing } from "./engine/types.ts";
import { activeTown, recordVictory, canVisit, decodeArchive, encodeArchive, selectTown } from "./account/archive.ts";
import { ApiError, authenticate, Profile, lastPlayer, resumeUser } from "./account/profile.ts";
import { ISLANDS, rankFor, updateProgress, xpFor } from "./engine/voyages.ts";
import { ACCOUNT } from "./i18n/account.ts";
import { ATLAS_DE, achievementName, islandName, rankName } from "./i18n/atlas.ts";
import type { AccountAction } from "./ui/account.ts";
import { SoundEngine } from "./audio/sound.ts";
import {isMode} from "./engine/economyMode.ts";
import { ALL_GOODS, BUILDING_DEFS, TICK_MS } from "./engine/buildings.ts";
import { setTradeRule } from "./engine/trade.ts";
import { advanceHarborCharter, fulfillHarborOrder } from "./engine/harbor.ts";
import { deserializeGameState } from "./engine/save.ts";
import {
  canPlaceBuilding,
  createInitialState,
  foundCampaignTown,
  demolishBuilding,
  extinguishFire,
  getBuildingAt,
  getKontor,
  placeBuilding,
  setTaxLevel,
  stepSimulation,
  toggleBuildingPause,
  tradeWithMerchant,
} from "./engine/simulation.ts";
import type { Building, GameState, GridPos } from "./engine/types.ts";
import { DE } from "./i18n/de.ts";
import { groundOffset, groundWorld, twistDelta } from "./render/cameraNavigation.ts";
import { type Camera3D, ThreeIslandRenderer } from "./render/threeRenderer.ts";
import { anchorForTap, buildingCenterOf } from "./ui/advice.ts";
import { HudController, type ModalKind, type ToastTone, type Tool } from "./ui/hud.ts";

const canvas = document.getElementById("game-canvas") as HTMLCanvasElement | null;
const hudRoot = document.getElementById("hud-root");
if (!canvas || !hudRoot) {
  throw new Error("Missing #game-canvas or #hud-root");
}

// Overlap the session check with texture generation and scene setup.
const lab = import.meta.env.DEV && import.meta.env.MODE === "lab" ? await import("./dev/lab.ts") : null;
const rustPreview = import.meta.env.MODE === "rust";
const sample = rustPreview ? new URLSearchParams(location.search).get("island") : null;
const demo = sample === "harbour" || sample === "town" || sample === "rush" ? sample : null;
const exampleId = lab || demo ? null : new URLSearchParams(location.search).get("spielprobe");
const session = lab || demo ? { user: null, offline: false } : resumeUser(exampleId === null);
if ((lab || rustPreview) && new URLSearchParams(location.search).get("simulation") === "ts") {
  setSimulationBackendMode("ts");
}
const simulation = initSimulation();
const sound = new SoundEngine(!demo && exampleId === null);
const renderer = new ThreeIslandRenderer(canvas, { classicSea: lab?.classicSea() });
// WebGL keeps the last presented picture until the next draw. Edits can
// change that picture even while the clock is stopped.
let sceneDirty = true;
const invalidateScene = () => { sceneDirty = true; };
function restoreView() {
  renderer.restoreView();
  invalidateScene();
}
canvas.addEventListener("webglcontextrestored", restoreView);
window.addEventListener("pageshow", restoreView);

document.documentElement.dataset.simulation = (await simulation).backend;
const { user, offline } = await session;
async function openSample(name: string) {
  const response = await fetch("/islands/" + name + ".json");
  const archive = response.ok && decodeArchive(await response.text());
  if (!archive) throw Error("Preview island unavailable");
  return new Trial(null, archive);
}

const trial = demo ? await openSample(demo) :
  exampleId === null ? null : await openTrial(user, exampleId).catch(() => null);
if (exampleId !== null && !trial) {
  document.getElementById("launch")?.remove();
  hudRoot.innerHTML = `<div class="voyage-loading trial-unavailable" role="alert"><p>${PLAY.failed}</p><a class="btn" href="/">${PLAY.retry}</a></div>`;
  // Stop before opening any real profile. A failed trial must never lead to edits on a real island.
  await new Promise<never>(() => {});
}
let profile: Profile = trial ?? (lab ? lab.createProfile() : user ? await Profile.open(user, offline) : Profile.guest());
let state = activeTown(profile.archive);
let seenFirsts = new Set(Object.keys(state.story?.firsts ?? {}));
sampleStock(state);
sound.enterIsland(state.tick > 0 ? "return" : "welcome");
let accountBusy = false;
let simAccumulator = 0;
let simDebtMs = 0;
let autosaveCounter = 0;

// --- Interaction state ------------------------------------------------------------

let selectedTool: Tool | null = null;
/** Footprint anchor of the pending placement, or the tapped building's anchor when demolishing. */
let previewPos: GridPos | null = null;
let demolishTargetId: number | null = null;
let justBuilt = false;
let roadPlan: RoadPlan | null = null;
/** The end of the route the player tapped. The next tap on the map moves it. */
let roadPick: RoadEnd | null = null;
let dragMode: "pan" | "orbit" | "road" | null = null;
/** A route being drawn or changed: which end follows the finger, and what to restore if the drag is broken off. */
let roadDrag: {
  plan: RoadPlan;
  end: RoadEnd;
  /** True when both ends were set before, so this drag moves one of them. */
  moving: boolean;
  prior: RoadPlan | null;
  priorPreview: GridPos | null;
  key: string;
  tile: GridPos | null;
} | null = null;
let roadKind: RoadKind = "dirt";
let movingHouseId: number | null = null;
let gardenHome: number | undefined;
let facing: Facing | undefined;
let showSites = true;
let selectedBuildingId: number | null = null;
let activeModal: ModalKind = "title";
let atTitle = true;
let updating = false;
let applyUpdate: (() => void) | undefined;
let libraryView: LibraryView = { entries: [] };
let tutorial = readTutorial();
// A brief acceleration belongs to this view. The archive keeps the chosen speed.
let shortWait: ShortWait | null = null;
let toast: { text: string; tone: ToastTone; medal?: string } | null = null;
let toastTimer: number | null = null;
let lastSeenNoticeId = state.notices[0]?.id ?? 0;
let resumeSpeed: 1 | 2 | 3 = state.speed === 0 ? 1 : state.speed;
let saveFailed = false;
// Read before anything on the start screen can save the island again.
const lastPlayed = profile.lastPlayed;
let question: "open" | "thanks" | undefined;

const audience = (): Audience => (!profile.user ? "guest" : profile.user.admin ? "owner" : "captain");
// Anonymous milestones for everyone. The voluntary recording below is a separate choice.
if (!trial && !lab)
  watchPlay(
    () => ({ state, playing: !atTitle && !accountBusy && !document.hidden }),
    (event) => void count(event, audience()),
    () => [
      layout(),
      document.documentElement.dataset.renderer?.includes("WebGPU") ? "webgpu" : "webgl",
      `language-${language}`,
      ...(matchMedia("(display-mode: standalone)").matches ? (["installed"] as const) : []),
    ],
    noteLongGame,
  );
const pace = new PaceMeter((event) => void count(event, audience()), () => {
  const ratio = renderer.externalViewport?.ratio;
  return {
    dpr: Math.round(devicePixelRatio * 100),
    ...(ratio ? { drawn: Math.round(ratio * 100) } : {}),
    quality: renderer.qualityLevel,
    graphics: document.documentElement.dataset.renderer?.includes("WebGPU") ? "webgpu" : "webgl",
  };
});
if (!trial && !lab && !tutorial && !offline && !isFreshGame(state, profile.archive.towns.length)) {
  const asking = askNow(lastPlayed, Date.now());
  if (asking) question = "open";
  if (asking === "first") void count("asked", audience());
}

// Only game actions enter the playtest. Private dialogs and isolated trials
// have no recording surface. Keep account changes out of a guest session.
const recorder =
  trial || lab
    ? null
    : new Recorder(() => ({
        user: profile.user,
        state,
        title: atTitle,
        tutorial,
        get foreground() {
          return (
            !atTitle &&
            !accountBusy &&
            profile.status !== "expired" &&
            activeModal !== "account" &&
            activeModal !== "saves" &&
            activeModal !== "newgame" &&
            !document.querySelector("dialog[open]")
          );
        },
        running: !activeModal && !accountBusy && state.speed !== 0,
      }), pace);
if (recorder) {
  document.body.classList.add("can-record");
  hudRoot.addEventListener(
    "click",
    (event) => {
      const d = (event.target as Element).closest<HTMLElement>("[data-action]")?.dataset;
      if (d?.nudge) recorder.event("hint", d.nudge.split("-")[0]);
      if (d?.action === "nudge-close") recorder.event("dismiss", "advice");
      if (d?.action === "book-tab") recorder.event("open", d.tab);
      if (d?.action === "dock-page") recorder.event("open", d.page);
      if (d?.action === "confirm-placement" && (event.target as Element).closest("[disabled],[aria-disabled=true]"))
        recorder.event("reject", selectedTool ?? "placement", previewPos ?? undefined);
    },
    true,
  );
}

// --- Camera -------------------------------------------------------------------------

const camera: Camera3D = {
  targetX: 24,
  targetZ: 28,
  distance: 20,
  yaw: Math.PI * 0.25,
  pitchOffset: 0,
};
const goalCam: Camera3D = { ...camera };
const streets = new StreetRuntime(invalidateScene);
// Direct launches can plan routes while the GPU starts up. A slow worker
// can still deliver the first walkers after the island is visible.
if (trial) streets.prepare(state);
let visit: TownVisit | StreetVisit | null = null;
let returnCamera: Camera3D | undefined;

function frameTitle() {
  const k = getKontor(state);
  if (!k) return;
  const center = buildingCenterOf(k);
  const narrow = innerWidth <= 520 || (innerHeight > innerWidth && innerWidth < 720);
  Object.assign(goalCam, { distance: narrow ? 14 : 12, yaw: 0.44, pitchOffset: narrow ? 0.16 : 0.04 });
  centerOnGrid(center);
  const target = renderer.framePoint(
    center,
    goalCam,
    innerWidth,
    innerHeight,
    innerWidth * (narrow ? 0.5 : 0.71),
    innerHeight * (narrow ? (innerHeight <= 620 ? 0.24 : 0.3) : 0.53),
  );
  // The title camera can look back from open water, beyond the normal pan bounds.
  if (target) Object.assign(goalCam, { targetX: target.x, targetZ: target.y });
  Object.assign(camera, goalCam);
}

function leaveTitle() {
  atTitle = false;
  if (question) settleQuestion();
  question = undefined;
  if (returnCamera) Object.assign(goalCam, returnCamera);
  else {
    centerOnKontor(true);
    const fresh = isFreshGame(state, profile.archive.towns.length);
    void count(fresh ? "start" : "resume", audience());
    const returned = fresh || trial ? [] : returnEvents(lastPlayed, Date.now());
    if (returned.length && profile.claimReturn(Date.now()))
      for (const event of returned) void count(event, audience());
  }
  returnCamera = undefined;
  openModal(null);
  recorder?.event("continue", tutorial ? "tutorial" : "play");
}

function leaveVisit(restore: boolean) {
  if (!visit) return;
  if (restore) Object.assign(goalCam, visit.origin);
  else {
    goalCam.pitchOffset = 0.1;
    goalCam.distance = clampDistance(Math.max(10, goalCam.distance));
  }
  visit = null;
  keysHeld.clear();
  refreshHud(true);
}

function clampDistance(d: number): number {
  const aspect = Math.max(0.65, Math.min(1, innerWidth / innerHeight));
  const limit = state.mapWidth <= 48 ? 40 : Math.min(405, state.mapWidth * 1.65 / aspect);
  return Math.max(6.2, Math.min(limit, d));
}

function clampTarget(x: number, z: number): { x: number; z: number } {
  return {
    x: Math.max(2, Math.min(state.mapWidth + (state.neighborhood ? 6 : -3), x)),
    z: Math.max(2, Math.min(state.mapHeight + (state.neighborhood ? 12 : state.expedition?.stage ? 6 : -3), z)),
  };
}

function centerOnGrid(pos: GridPos, smooth = false): void {
  const c = clampTarget(pos.x, pos.y);
  goalCam.targetX = c.x;
  goalCam.targetZ = c.z;
  if (!smooth) {
    camera.targetX = c.x;
    camera.targetZ = c.z;
  }
}

function centerOnKontor(smooth = false): void {
  const kontor = getKontor(state);
  if (!kontor) return;
  // Leave the left of the island clear for the Hafenbuch and show the full quay.
  const distance = window.innerHeight > window.innerWidth ? 29 : 23;
  Object.assign(goalCam, { distance, yaw: 0.55, pitchOffset: 0.04 });
  centerOnGrid({ x: kontor.x - 1, y: kontor.y - 0.15 }, smooth);
  if (!smooth) Object.assign(camera, goalCam);
}

// --- Feedback & persistence ---------------------------------------------------------

function showToast(text: string, tone: ToastTone = "info", durationMs = 2800, medal?: string): void {
  toast = { text, tone, medal };
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast = null;
    toastTimer = null;
    refreshHud(true);
  }, durationMs);
  refreshHud(true);
}

/** Saves to browser storage. Reports the first failure (and every explicit one) to the player. */
function persist(explicit = false): boolean {
  const ok = profile.save(!atTitle);
  if (explicit) void profile.sync();
  if (!ok && (explicit || !saveFailed)) showToast(DE.toasts.saveFailed, "error", 6000);
  else if (ok && explicit) showToast(DE.toasts.saved, "success");
  saveFailed = !ok;
  return ok;
}

function checkAwards(): void {
  const prev = profile.archive.progress;
  const next = updateProgress(prev, state);
  const earned = next.earned.filter((id) => !prev.earned.includes(id));
  if (!earned.length && prev.lit.length === next.lit.length) return;
  profile.archive.progress = next;
  persist();
  if (tutorial || !earned.length || (state.stats.harborStage ?? 0) < 2) return;
  const oldXp = xpFor(prev);
  const xp = xpFor(next);
  const lines = [ACCOUNT.earned(earned.map(achievementName).join(", "), xp - oldXp)];
  if (rankFor(next) > rankFor(prev)) lines.push(ACCOUNT.promoted(rankName(rankFor(next))));
  for (const island of ISLANDS) {
    if (oldXp < island.unlockAt && xp >= island.unlockAt) lines.push(ACCOUNT.unlocked(islandName(island.seed)));
  }
  sound.playUpgrade();
  showToast(lines.join("\n"), "success", 5200, earned.at(-1));
}

function findBuilding(id: number | null): Building | undefined {
  return id === null ? undefined : state.buildings.find((b) => b.id === id);
}

// --- Commands -----------------------------------------------------------------------

function clearPlacement(): void {
  roadPlan = null;
  roadPick = null;
  // A finger may still hold one end. Its next move must not bring the route back.
  roadDrag = null;
  if (dragMode === "road") dragMode = null;
  previewPos = null;
  demolishTargetId = null;
  justBuilt = false;
}

let guidedPlot = false;
function selectTool(tool: Tool | null): void {
  shortWait = null;
  guidedPlot = false;
  selectedTool = tool;
  if (tool !== "road") roadKind = "dirt";
  movingHouseId = null;
  gardenHome = undefined;
  facing = undefined;
  clearPlacement();
  selectedBuildingId = null;
}

function openModal(modal: ModalKind): void {
  shortWait = null;
  if (trial && modal === "account") return manageTrial();
  if (modal === "neighbors" && toast?.text === PEOPLE.welcome) toast = null;
  const previous = activeModal;
  if (previous && !modal && previous !== "title") recorder?.event("close", previous);
  activeModal = modal;
  recorder?.tick();
  if (modal) recorder?.event("open", modal);
  keysHeld.clear();
  refreshHud(true);
  if (modal === "title") applyUpdate?.();
}

function setSpeed(speed: 0 | 1 | 2 | 3): void {
  if (accountBusy || (!shortWait && speed === state.speed)) return;
  const previous = shortWait ? 3 : state.speed;
  shortWait = null;
  if (previous !== speed) sound.playSpeedChange(previous, speed);
  if (speed !== 0) resumeSpeed = speed;
  state.speed = speed;
  recorder?.event("speed", undefined, undefined, speed);
  recorder?.tick();
  refreshHud(true);
}

/** A close-up can put the front edge under the inspector, especially on a tablet. */
function revealFacing(pos: GridPos, footprint: number): void {
  const panel = hudRoot!.querySelector(".facing-controls")?.closest(".panel")?.getBoundingClientRect();
  if (!panel) return;
  const sidePanel = panel.left > innerWidth * 0.3 && panel.right > innerWidth * 0.85;
  const target = renderer.frameFacing(pos, footprint, goalCam, innerWidth, innerHeight, panel, sidePanel);
  if (target) centerOnGrid(target, true);
}

function buildingCommand(action: "move" | "turn" | "reverse" | "auto"): void {
  const selected = findBuilding(selectedBuildingId);
  if (action === "move") {
    if (!selected || selected.type !== "house" || selected.buildProgress < 100 || selected.onFire) return;
    selectTool("house");
    movingHouseId = selected.id;
    facing = selected.facing;
  } else {
    const type = selectedTool ?? selected?.type;
    const pos = selectedTool ? previewPos : selected;
    if (!type || type === "road" || type === "demolish" || !pos) return;
    const current = buildingFacing(state, type, pos, selectedTool ? facing : selected?.facing);
    const next = action === "auto" ? undefined : turnFacing(current, action === "turn" ? "left" : "right");
    if (selectedTool) facing = next;
    else if (selected && rotateBuilding(state, selected.id, next)) persist();
    else return;
    revealFacing(pos, BUILDING_DEFS[type].footprint);
  }
  if (action === "move") sound.playTap();
  else sound.playRotate();
  refreshHud(true);
}

function connectionSource() {
  return roadPlan?.connection ? getBuildingAt(state, roadPlan.from.x, roadPlan.from.y) : undefined;
}

function previewConnection(b: Building, kind: RoadKind): void {
  const plan = planConnection(state, b.id, kind);
  if (!plan) {
    const grade = buildingAccess(state, b);
    const served = meetsStreetGrade(grade, kind);
    if (served) returnToBuilding(b);
    showToast(served ? PLAN.already : PLAN.noConnection, served ? "info" : "error");
    return;
  }
  if (toast?.tone === "success" && !toast.medal) toast = null;
  selectTool("road");
  roadKind = kind;
  roadPlan = plan;
  previewPos = plan.to;
  sound.playTap();
  refreshHud(true);
  frameConnection(plan);
}

// Keep the entire offer visible, including turns outside the endpoints.
function frameConnection(plan: RoadPlan): void {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const p of plan.path) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  const panel = hudRoot!.querySelector(".road-panel")?.getBoundingClientRect();
  const side = panel && panel.left > innerWidth * .5;
  const usableWidth = side ? panel.left : innerWidth;
  const usableHeight = side ? innerHeight : panel?.top ?? innerHeight;
  const span = Math.hypot(right - left, bottom - top);
  const room = Math.max(130, Math.min(usableWidth - 60, usableHeight - 130));
  goalCam.distance = clampDistance(Math.max(13, (span + 2.5) * 1.5 * innerHeight / room));
  goalCam.pitchOffset = .42;
  const center = { x: (left + right) / 2, y: (top + bottom) / 2 };
  centerOnGrid(center, true);
  const target = renderer.framePoint(center, goalCam, innerWidth, innerHeight, usableWidth / 2, (usableHeight + 92) / 2);
  if (target) centerOnGrid(target, true);
}

// Frame the park and the flower pins together. A suggested site can sit at
// the far edge of its neighbourhood, especially for the last missing garden.
function frameGarden(site: GridPos, homes: GridPos[]): void {
  const panel = hudRoot!.querySelector(".facing-sheet")?.getBoundingClientRect();
  if (!panel) return;
  const guide = hudRoot!.querySelector(".site-survey")?.getBoundingClientRect();
  const side = panel.left > innerWidth / 2;
  const width = side ? panel.left : innerWidth;
  const top = width < 720 ? guide?.bottom ?? 105 : 100;
  const bottom = side ? innerHeight : panel.top;
  const left = width < 720 ? 0 : guide?.right ?? 0;
  const room = Math.max(130, Math.min(width - left - 48, bottom - top - 32));
  const xs = [site.x, ...homes.map(p => p.x)];
  const ys = [site.y, ...homes.map(p => p.y)];
  const dx = Math.max(...xs) - Math.min(...xs);
  const dy = Math.max(...ys) - Math.min(...ys);
  const center = { x: Math.min(...xs) + dx / 2, y: Math.min(...ys) + dy / 2 };
  goalCam.distance = clampDistance(Math.max(15, (Math.hypot(dx, dy) + 1.6) * 1.36 * innerHeight / room));
  goalCam.pitchOffset = 0.48;
  centerOnGrid(center, true);
  const target = renderer.framePoint(center, goalCam, innerWidth, innerHeight, (width + left) / 2, (top + bottom) / 2);
  if (target) centerOnGrid(target, true);
}

function returnToBuilding(b: Building): void {
  selectTool(null);
  selectedBuildingId = b.id;
  Object.assign(goalCam, { distance: 15, pitchOffset: .1 });
  centerOnGrid(buildingCenterOf(b), true);
  refreshHud(true);
  revealFacing(b, BUILDING_DEFS[b.type].footprint);
}

function confirmPlacement(): void {
  if (!selectedTool || !previewPos) return;
  if (selectedTool === "house" && movingHouseId !== null) {
    const id = movingHouseId;
    if (!moveHouse(state, id, previewPos.x, previewPos.y, facing)) {
      recorder?.event("reject", "move", previewPos);
      showToast(DE.ui.moveFailed, "error");
      return;
    }
    recorder?.event("move", "house", previewPos, id);
    sound.playBuild();
    selectTool(null);
    selectedBuildingId = id;
    persist();
  } else if (selectedTool === "road") {
    if (!roadPlan) return;
    const source = connectionSource();
    if (roadPlan.connection && !source) {
      selectTool(null);
      showToast(PLAN.changed, "error");
      return;
    }
    if (!buildRoad(state, roadPlan)) {
      recorder?.event("reject", "road", previewPos);
      if (source && state.gold >= roadPlan.gold) {
        returnToBuilding(source);
        showToast(PLAN.changed, "error");
        return;
      }
      showToast(state.gold < roadPlan.gold ? PLAN.funds : PLAN.blocked, "error");
      return;
    }
    recorder?.event("road", roadKind, previewPos, roadPlan.gold);
    // A longer lane gets a short cascade of cobbles, capped at four impacts.
    const impacts = Math.min(4, Math.ceil((roadPlan.fresh.length + roadPlan.upgrades.length) / 3));
    for (let i = 0; i < impacts; i++) sound.playRoad();
    if (source) {
      const message = roadKind === "stone" ? PLAN.paved : PLAN.linked;
      returnToBuilding(source);
      if (persist()) showToast(message, "success");
      return;
    }
    clearPlacement();
    justBuilt = true;
    persist();
  } else if (selectedTool === "demolish") {
    const target = findBuilding(demolishTargetId);
    if (!target || target.type === "kontor") return;
    const res = demolishBuilding(state, target.x, target.y);
    if (res.ok) {
      recorder?.event("demolish", target.type, target, target.id);
      sound.playDemolish();
      clearPlacement();
      if (selectedBuildingId === target.id) selectedBuildingId = null;
      persist();
    }
  } else {
    if (!fitsGardenPlan(state, selectedTool, previewPos, gardenHome)) {
      showToast(GARDEN.tooFar, "info");
      return;
    }
    const res = placeBuilding(state, selectedTool, previewPos.x, previewPos.y);
    if (res.ok) {
      void count("build", audience());
      recorder?.event("place", res.building.type, previewPos, res.building.id);
      if (facing !== undefined) rotateBuilding(state, res.building.id, facing);
      // The next plot may have a different street or shoreline.
      if (selectedTool === "house" || selectedTool === "fishery") facing = undefined;
      if (isGarden(selectedTool)) {
        const { completed } = gardenImpact(state, selectedTool, res.building, res.building.id);
        const prior = profile.archive.progress.earned.length;
        if (completed) checkAwards();
        if (completed && prior === profile.archive.progress.earned.length) {
          showToast(GARDEN.finished(completed), "success");
          sound.playUpgrade();
        } else if (!completed) sound.playSelect(selectedTool);
      } else sound.playBuild();
      clearPlacement();
      justBuilt = true;
      if (guidedPlot) selectTool(null);
      if (tutorial && (isGarden(res.building.type) || ["woodcutter","house","fishery"].includes(res.building.type))) {
        selectTool(null);
        if (!tutorialStep(state)) sound.playUpgrade();
      }
      persist();
    } else {
      recorder?.event("reject", res.reason, previewPos);
      showToast(DE.placementErrors[res.reason], "error");
    }
  }
  refreshHud(true);
}

function toggleView() {
  const watching = hudRoot!.classList.toggle("observing");
  if (watching) selectTool(null);
  hudRoot!.querySelector("details.camera-options")?.removeAttribute("open");
  const button = hudRoot!.querySelector<HTMLButtonElement>(".watch-island")!;
  button.setAttribute("aria-label", watching ? TOWN.back : TOWN.watch);
  button.title = watching ? TOWN.back : TOWN.watchHint;
  refreshHud(true);
}

function handleEscape(): void {
  if (shortWait) return setSpeed(state.speed);
  if(hudRoot!.classList.contains("observing"))return toggleView();
  if (accountBusy) return;
  if (visit) return leaveVisit(true);
  if (hud.cancelLocalPrompt()) return;
  const source = connectionSource();
  if (!activeModal && source) return returnToBuilding(source);
  if (activeModal) {
    return closeScreen();
  } else if (movingHouseId !== null) {
    const id = movingHouseId;
    selectTool(null);
    selectedBuildingId = id;
  } else if (previewPos) {
    clearPlacement();
  } else if (selectedTool) {
    selectTool(null);
  } else if (selectedBuildingId !== null) {
    selectedBuildingId = null;
  }
  refreshHud(true);
}

function startNewState(next: GameState, message: string): void {
  if (next !== activeTown(profile.archive)) profile.archive = selectTown(profile.archive, next);
  visit = null;
  state = next;
  seenFirsts = new Set(Object.keys(state.story?.firsts ?? {}));
  sampleStock(state);
  atTitle = false;
  if (question) settleQuestion();
  question = undefined;
  returnCamera = undefined;
  libraryView = {entries: []};
  tutorial = readTutorial();
  sound.enterIsland(state.tick === 0 ? "voyage" : null);
  simAccumulator = 0;
  simDebtMs = 0;
  autosaveCounter = 0;
  lastSeenNoticeId = state.notices[0]?.id ?? 0;
  resumeSpeed = state.speed === 0 ? 1 : state.speed;
  selectTool(null);
  activeModal = null;
  centerOnKontor(false);
  if (persist()) showToast(message, "success");
  refreshHud(true);
}

function manageTrial() {
  if (!trial || document.querySelector("dialog[open]")) return;
  if (import.meta.env.MODE === "rust" && demo) return sampleControls(demo, language);
  trialControls(state, () => {
    if (activeModal === "menu") openModal(null);
    refreshHud(true);
  });
}

async function handleAccount(command: AccountAction, name: string) {
  if (lab || accountBusy) return;
  if (trial) return manageTrial();
  if (command === "admin" || command === "playtest" || command === "recording") {
    const current = profile;
    const onDenied = (status: number) => {
      if (profile !== current || !profile.user) return;
      if (status === 401) profile.expire();
      if (status === 403) delete profile.user.admin;
      if (status === 428) return void handleAccount("login", "");
      refreshHud(true);
    };
    if (command === "recording") {
      recorder?.tick();
      if (recorder) showRecording(recorder, profile.user, onDenied);
      return;
    }
    if (!profile.user || activeModal !== "account") return;
    if (command === "admin" && profile.user.admin) showReport(profile.user, onDenied);
    else if (command === "playtest") showPlaytest(profile.user, onDenied);
    return;
  }
  if (command === "register" && !parseName(name)) {
    showToast(ACCOUNT.nameRequired, "error");
    return;
  }
  accountBusy = true;
  refreshHud(true);
  try {
    if (command === "login" || command === "register") {
      persist();
      const signedIn = await authenticate(command === "register" ? name : undefined);
      if (import.meta.env.PROD) void checkAccess().catch(() => {});
      const account = await Profile.open(signedIn);
      if (command === "register") account.archive = profile.archive;
      profile = account;
      startNewState(activeTown(profile.archive), ACCOUNT.welcome(signedIn.name));
      await profile.sync();
    } else if (command === "logout" || command === "delete") {
      if (command === "logout") persist();
      const owner = profile.user?.id;
      let failedCleanup = false;
      await profile.signOut(command === "delete");
      if (owner && command === "delete") {
        recorder?.forgetDeletedAccount(owner);
        setTutorial(false);
        forgetQuestion();
        await new SaveLibrary(owner).clear().catch(() => { failedCleanup = true; });
      }
      profile = Profile.guest();
      startNewState(activeTown(profile.archive), command === "delete" ? ACCOUNT.removed : ACCOUNT.out);
      if (import.meta.env.PROD) {
        forgetAccess();
        if (!(await checkAccess().catch(() => null))?.allowed) return location.replace(location.pathname);
      }
      if (failedCleanup) showToast(START.cleanup, "error", 6500);
      return;
    } else if (command === "cloud" || command === "device") {
      if (command === "device") profile.save();
      await profile.resolve(command === "cloud");
      if (profile.status === "ready") startNewState(activeTown(profile.archive), ACCOUNT.saved);
    } else {
      profile.save();
      await profile.sync();
      if (profile.status === "ready") showToast(ACCOUNT.saved, "success");
    }
    if (profile.status === "conflict") openModal("account");
    else if (profile.status !== "ready") showToast(ACCOUNT.status[profile.status], "error", 5000);
  } catch (error) {
    const message =
      error instanceof ApiError && error.status === 429
        ? ACCOUNT.slow
        : error instanceof ApiError && error.status === 409
          ? ACCOUNT.status[profile.status]
          : error instanceof Error && ["NotAllowedError", "AbortError"].includes(error.name)
            ? ACCOUNT.cancelled
            : ACCOUNT.failed;
    showToast(message, "error", 5000);
  } finally {
    accountBusy = false;
    recorder?.tick();
    refreshHud(true);
  }
}

// --- HUD ------------------------------------------------------------------------------

function tutorialKey() {
  if (lab) return "hafenkrone.lab.tutorial";
  return `hafenkrone.intro.${profile.user?.id ?? "guest"}`;
}

function readTutorial() {
  if (trial) return false;
  try {
    return localStorage.getItem(tutorialKey()) === String(state.seed);
  } catch {
    return false;
  }
}

function setTutorial(value: boolean) {
  shortWait = null;
  tutorial = value;
  if (trial) return;
  try {
    if (value) localStorage.setItem(tutorialKey(), String(state.seed));
    else localStorage.removeItem(tutorialKey());
  } catch {
    /* The guide also works without storage. */
  }
}

// Native details toggles do not bubble. Count the opened guide, never a click to close it.
hudRoot.addEventListener("toggle", ({ target }) => {
  if (target instanceof HTMLDetailsElement && target.open && target.classList.contains("quick-guide"))
    void count("guide", audience());
}, true);

hudRoot.addEventListener("change", (event) => {
  const picker = event.target;
  if (!(picker instanceof HTMLSelectElement) || !picker.hasAttribute("data-language")) return;
  const next = picker.value;
  picker.value = language;
  if (accountBusy || trial || updating || next === language) return;
  if (["conflict", "expired", "saving"].includes(profile.status)) {
    showToast(LANGUAGE.blocked, "error");
    return;
  }
  if (!lab && !atTitle && !persist()) return;
  switchLanguage(next);
});

function closeScreen() {
  if (libraryView.prompt) {
    libraryView.prompt = undefined;
    libraryView.error = undefined;
    refreshHud(true);
    return;
  }
  if (activeModal === "title") return leaveTitle();
  if (activeModal === "releases" && !atTitle) return openModal("menu");
  openModal(atTitle ? "title" : null);
}

async function handleTitle(action: string, slot?: string, name?: string, guide = false, mode?: string) {
  if (accountBusy) return;
  if (trial && !["tour", "meet", "skip", "lesson", "audio", "cancel"].includes(action)) return manageTrial();
  if (action === "lesson") {
    recorder?.event("lesson", tutorialStep(state)?.type);
    const next = tutorialStep(state);
    if (!next) return;
    if (next.site) {
      if (next.site.paused || next.site.onFire) returnToBuilding(next.site);
      else if (!state.speed) setSpeed(1);
    } else {
      selectTool(next.type);
      suggestSite();
      refreshHud(true);
    }
    return;
  }
  sound.playTap();
  if (action === "home") {
    selectTool(null);
    returnCamera = { ...goalCam };
    atTitle = true;
    frameTitle();
    return openModal("title");
  }
  if (action === "continue") return leaveTitle();
  if (action === "tutorial") {
    if (!tutorialStep(state)) {
      libraryView = { entries: [], guide: true };
      return openModal("newgame");
    }
    setTutorial(true);
    selectTool(null);
    return leaveTitle();
  }
  if (action === "meet") {
    if (!tutorial || tutorialStep(state) || !firstLetter(state)) return;
    recorder?.event("finish", "tutorial");
    setTutorial(false);
    hud.showHousehold(0);
    return openModal("neighbors");
  }
  if (action === "skip" || action === "tour") {
    recorder?.event(tutorialStep(state) ? "skip" : "finish", "tutorial");
    setTutorial(false);
    if (action === "tour") startVisit("orbit");
    else refreshHud(true);
    return;
  }
  if (action === "audio" || action === "account") return openModal(action);
  if (action === "new") {
    libraryView = { entries: [], guide: isFreshGame(state, profile.archive.towns.length) };
    return openModal("newgame");
  }
  if (action === "cancel") return closeScreen();

  if (action === "saves") {
    const suggestion = gameIsland(state.seed).split(" · ")[0]!;
    libraryView = { entries: [], name: suggestion.slice(0, 32), busy: true };
    openModal("saves");
  } else if (activeModal !== "saves" && activeModal !== "newgame") return;
  libraryView.error = libraryView.message = undefined;
  if (name !== undefined) libraryView.name = name;
  if (action === "small" || action === "large") {
    const seed =
      action === "small"
        ? 1492
        : encodeFrontierSeed({
            shape: "cape",
            size: 128,
            number: 1 + (crypto.getRandomValues(new Uint32Array(1))[0]! % FRONTIER_NUMBER_MAX),
          });
    libraryView.prompt = { action: "begin", seed };
  } else if (action === "restart") libraryView.prompt = { action };
  else if (action === "load" || action === "restartCopy" || action === "remove") {
    const entry = libraryView.entries.find((e) => e.id === slot);
    if (entry) libraryView.prompt = { action, entry };
  }
  if (!["saves", "copy", "confirm"].includes(action)) return refreshHud(true);

  if (action === "confirm") libraryView.guide = guide;
  const library = new SaveLibrary(profile.user?.id ?? null);
  accountBusy = libraryView.busy = true;
  refreshHud(true);
  try {
    const prompt = libraryView.prompt;
    if (action === "copy") {
      const entry = await library.save(name ?? "", profile.archive);
      libraryView.entries.unshift(entry);
      libraryView.message = START.saved;
      sound.playCoin();
    } else if (action === "saves") libraryView.entries = await library.list();
    else if (prompt?.action === "remove") {
      await library.remove(prompt.entry.id);
      libraryView.entries = libraryView.entries.filter((e) => e.id !== prompt.entry.id);
      libraryView.prompt = undefined;
      libraryView.message = START.removed;
    } else if (prompt) {
      if (prompt.action === "begin" && isMode(mode)) prompt.mode = mode;
      if (!(await changeGame(profile, library, prompt))) {
        libraryView.error = profile.status === "conflict" ? START.conflict : START.failed;
        return;
      }
      sound.playSail();
      startNewState(
        activeTown(profile.archive),
        prompt.action === "load" ? START.loaded : prompt.action === "begin" ? DE.toasts.newIsland : START.restarted,
      );
      setTutorial(guide);
      void count(prompt.action === "load" ? "resume" : "start", audience());
      if (guide && !saveFailed) toast = null;
      void profile.sync();
    }
  } catch (error) {
    libraryView.error = error instanceof SaveError && error.reason === "name" ? START.invalid : START.failed;
  } finally {
    accountBusy = libraryView.busy = false;
    refreshHud(true);
  }
}

function suggestSite() {
  if (!selectedTool || selectedTool === "demolish" || selectedTool === "road") return;
  const site = surveySites(state, selectedTool, movingHouseId,gardenHome).best;
  if (!site) {
    const home = gardenHome === undefined ? undefined : findBuilding(gardenHome);
    if(home) {
      returnToBuilding(home);
      showToast(PEOPLE.noPlot,"info");
    }
    return;
  }
  previewPos = { x: site.x, y: site.y };
  const off = (BUILDING_DEFS[selectedTool].footprint - 1) / 2;
  // Pull back from street level so neighbouring roofs don't obscure the suggested site.
  const center = { x: site.x + off, y: site.y + off };
  goalCam.distance = Math.max(goalCam.distance, 18);
  centerOnGrid(center, true);
  sound.playTap();
  refreshHud(true);
  if (isGarden(selectedTool)) {
    const affected = new Set(gardenImpact(state, selectedTool, site).ids);
    frameGarden(center, state.buildings.filter((b) => affected.has(b.id)).map(buildingCenterOf));
  }
}

function startVisit(mode: ConstructorParameters<typeof TownVisit>[0], slot?:number, home?:number) {
  selectTool(null);
  if (state.speed === 0) setSpeed(1);
  else if (mode === "life" && home === undefined) {
    const event = gathering(islandDay(state.tick), islandTime(state.tick).hour);
    if (event && event !== "lanterns") sound.playBuskers();
    else sound.playTap();
  } else sound.playTap();
  // A walk from the map opens on a conversation when one has just
  // started. A walk from a letter always follows the requested person.
  if (mode === "walk" && slot === undefined) {
    slot = streetMeeting(renderer.pedestrians)?.slot;
  }
  if (mode === "routes") {
    visit = new StreetVisit(goalCam, streets, home);
    visit.update(state, goalCam, streets.frame(state,simAccumulator/TICK_MS));
    openModal(null);
    return;
  }
  visit = new TownVisit(mode, state, goalCam, matchMedia("(prefers-reduced-motion: reduce)").matches,slot,home);
  visit.update(state, renderer, goalCam, (state.tick * TICK_MS + simAccumulator) / 1000);
  openModal(null);
}

const hud = new HudController(hudRoot, {
  onAccount: handleAccount,
  onLetter(index,home,choice){
    if(activeModal!=="neighbors" || !replyToNeighbor(state,index,home,choice)) return;
    recorder?.event("letter", "neighbors", undefined, index * 3 + (choice === "open" ? 2 : choice));
    if(choice==="open") {
      const house=findBuilding(home)!;
      const center=buildingCenterOf(house);
      renderer.honors.celebrate("family",center.x,center.y,(state.tick*TICK_MS+simAccumulator)/1000);
      sound.playUpgrade();
    } else sound.playTap();
    persist();
    refreshHud(true);
  },
  onGardenPlan(home,tool){
    if(activeModal!=="neighbors" || !isGarden(tool))return;
    activeModal=null;
    selectTool(tool);
    guidedPlot=true;
    gardenHome = home;
    suggestSite();
  },
  onWalkWith(home) {
    if(activeModal!=="neighbors")return;
    const walker=renderer.pedestrians.find(p=>p.active && p.activity!=="indoors" && p.neighbor!==undefined && p.homeHouseId===home);
    if(walker)startVisit("walk",walker.slot);
  },
  onCouncil(thread, option) {
    if (activeModal !== "council") return;
    if (option !== null) {
      if (!decide(state,thread,option)) return;
      recorder?.event("council", thread, undefined, option);
      sound.playUpgrade();
      persist();
    }
    const stage = chapter(state,thread);
    if (!stage) return;
    selectTool(null);
    const pos = councilQuay(state,thread);
    Object.assign(goalCam, {distance:innerWidth<600 ? 12 : 9.5, pitchOffset:.16, yaw:.36});
    centerOnGrid(pos,true);
    openModal(null);
    if (option !== null && !saveFailed) showToast(VIEW.gift(VIEW.landmarks[thread],stage),"success");
  },
  onJump(pos,id) {
    if (activeModal!=="chart") return;
    sound.playTap();
    selectTool(null);
    const b=findBuilding(id??null);
    selectedBuildingId=b?.id??null;
    Object.assign(goalCam,{distance:b?15:23,pitchOffset:.1});
    centerOnGrid(b?buildingCenterOf(b):pos,true);
    openModal(null);
    if(b)revealFacing(b,BUILDING_DEFS[b.type].footprint);
  },
  onVisit(mode, home) {
    recorder?.event("follow", mode);
    if (mode === "routes" && !activeModal && home && findBuilding(home)?.type === "house") {
      return startVisit(mode, undefined, home);
    }
    if (activeModal === "neighbors" && mode === "life" && home && findBuilding(home)?.type === "house") return startVisit(mode, undefined, home);
    if (activeModal === "chart" || (activeModal === "calendar" && mode === "life")) startVisit(mode);
  },
  onObserve: toggleView,
  onVisitControl(command) {
    if(!visit)return;
    if (visit instanceof StreetVisit && visit.command(command)) {
      sound.playTap();
      invalidateScene();
      return;
    }
    if (visit instanceof TownVisit && command.startsWith("partner-")) {
      if (visit.followPartner(renderer, Number(command.slice(8)))) {
        sound.playTap();
        visit.update(state, renderer, goalCam, (state.tick * TICK_MS + simAccumulator) / 1000);
        refreshHud(true);
      }
      return;
    }
    if(command==="pause")setSpeed(state.speed===0?resumeSpeed:0);
    else if(command==="next")visit.next();
    else leaveVisit(command==="exit");
  },
  onShipping(id) {
    if (activeModal !== "shipping" || !shippingAction(state,id)) return;
    const [verb, ship, choice] = id.split(":");
    if (verb === "build") recorder?.event("ship", ship);
    else if (verb === "port" || verb === "export" || verb === "back")
      recorder?.event(verb, choice, undefined, Number(ship));
    else
      recorder?.event(
        "ship",
        verb === "auto" ? choice : verb === "trip" ? "on" : verb,
        undefined,
        verb === "reserve" ? Number(choice) : Number(ship),
      );
    sound.playTap();
    persist();
    refreshHud(true);
  },
  onCampaign(command,id,guild) {
    if (activeModal !== "campaign") return;
    if (command === "resume" || command === "start") {
      const seed = CAMPAIGN_BASE + id;
      if (missionIndex(seed) === null) return;
      const saved = profile.archive.towns.find(s => s.expedition);
      const town = command === "resume" ? saved : foundCampaignTown(seed,profile.archive.seals ?? [],guild, state.mode ?? "classic");
      if (!town || town === state || !persist()) return;
      recorder?.event("sail", "campaign", undefined, id);
      sound.playSail();
      startNewState(town, ACCOUNT.sail(C.name(town.seed - CAMPAIGN_BASE)));
      void profile.sync();
      if (command === "resume") openModal("campaign");
      return;
    }
    const e = state.expedition;
    if (!e) return;
    if (command === "view" && e.stage) {
      openModal(null);
      const k = getKontor(state)!;
      goalCam.distance = 14;
      goalCam.yaw = 0.3;
      centerOnGrid({ x:k.x+10, y:k.y+16 },true);
      return;
    }
    if (command === "finish") {
      if (!finishStage(state)) return;
      recordVictory(profile.archive, state);
      sound.playUpgrade();
    } else if (command.startsWith("supply-")) {
      if (!purchaseForExhibition(state, command)) return;
      sound.playCoin();
    } else {
      if (command === "auto" && currentStage(state)) e.automatic = !e.automatic;
      else if (command === "deliver") {
        if (!contribute(state,0)) return;
      } else if (command === "work" || command === "sail") {
        if (!chooseCharter(state, command)) return;
      } else return;
      sound.playTap();
    }
    recorder?.event("campaign", command.startsWith("supply-") ? "supply" : command, undefined, e.stage);
    if (persist() && command === "finish") void profile.sync();
    refreshHud(true);
  },
  onSail(seed) {
    if (!canVisit(profile.archive, seed) || state.seed === seed) return;
    const town = profile.archive.towns.find((s) => s.seed === seed) ?? createInitialState(seed, undefined, state.mode ?? "classic");
    recorder?.event("sail", "atlas", undefined, seed);
    sound.playSail();
    startNewState(town, ACCOUNT.sail(ISLANDS.some((i) => i.seed === seed) ? islandName(seed) : ACCOUNT.extra));
    void profile.sync();
  },
  onMixer(action) {
    if (action === "master") sound.toggle();
    else if (action === "next") sound.nextPiece();
    else if (action === "sample") sound.playShip();
    else if (action === "preview") sound.previewVoice();
    else {
      sound.toggleChannel(action);
      if (action === "effects") sound.playTap();
    }
    refreshHud(true);
  },
  onMapToggle() {
    showSites = !showSites;
    refreshHud(true);
  },
  onSuggest: suggestSite,
  onTitle: handleTitle,
  onQuestion(answer) {
    if (question !== "open") return;
    if (settleQuestion() && answer) void count(`stop-${answer}`, audience());
    question = answer ? "thanks" : undefined;
    sound.playTap();
    refreshHud(true);
  },
  onCommission(id) {
    if (activeModal !== "harbor") return;
    const plan = commission(state, id);
    if (!plan?.site) return;
    recorder?.event("project", plan.kind, plan.site, plan.level + 1);
    const pos = buildingCenterOf(plan.site);
    activeModal = null;
    selectTool(null);
    // Look down into the courtyard, clear of the neighboring gables.
    Object.assign(goalCam, { distance: 9.5, pitchOffset: 0.47 });
    centerOnGrid(pos, true);
    renderer.honors.celebrate("honor", pos.x, pos.y, (state.tick * TICK_MS + simAccumulator) / 1000);
    showToast(WORK_TEXT[plan.kind][plan.level + 1]!, "success", 3800);
    sound.playUpgrade();
    persist();
    refreshHud(true);
  },
  onStall(id) {
    if (activeModal !== "calendar" || !bookStall(state, id)) return;
    recorder?.event("stall", id);
    sound.playTap();
    persist();
    refreshHud(true);
  },
  onDream(kind, fund) {
    if (activeModal !== "harbor") return;
    if (fund) {
      if (!endow(state,kind)) return;
      recorder?.event("endow", kind);
      const b = honorSite(state,kind);
      activeModal = null;
      selectTool(null);
      if (b) {
        const pos = buildingCenterOf(b);
        centerOnGrid(pos,true);
        renderer.honors.celebrate("honor",pos.x,pos.y,(state.tick*TICK_MS+simAccumulator)/1000);
      }
      showToast(TITLES[kind][0],"success",4000);
      sound.playUpgrade();
    } else {
      if (!followAmbition(state,kind)) return;
      recorder?.event("ambition", kind);
      sound.playTap();
    }
    persist();
    refreshHud(true);
  },
  onHonorReady() {
    sound.playUpgrade();
  },
  onSelectTool(tool, toggle, guided) {
    sound.playTap();
    activeModal = null;
    recorder?.event(toggle && selectedTool === tool ? "cancel" : "select", tool ?? undefined);
    selectTool(toggle && selectedTool === tool ? null : tool);
    if (guided && selectedTool) {
      guidedPlot = true;
      suggestSite();
    }
    refreshHud(true);
  },
  onBuilding: buildingCommand,
  onConnect() {
    const b = findBuilding(selectedBuildingId);
    if (!b || b.onFire || hud.confirmingDemolition) return;
    previewConnection(b, buildingAccess(state, b) === "dirt" ? "stone" : "dirt");
  },
  onRoadKind(kind) {
    const source = connectionSource();
    if (source) return previewConnection(source, kind);
    roadKind = kind;
    if (roadPlan) roadPlan = planRoad(state, roadPlan.from, roadPlan.to, kind);
    sound.playTap();
    refreshHud(true);
  },
  onResearch(id) {
    if (research(state,id)) {
      recorder?.event("research", id);
      sound.playUpgrade();
      sound.narrate(["discovery"]);
      persist();
    } else showToast(DE.ui.researchFailed, "error");
    refreshHud(true);
  },
  onConfirmPlacement: confirmPlacement,
  onCancelPlacement() {
    recorder?.event("cancel", selectedTool ?? undefined, previewPos ?? undefined);
    sound.playTap();
    const source = connectionSource();
    if (source) return returnToBuilding(source);
    if (movingHouseId !== null) {
      const id = movingHouseId;
      selectTool(null);
      selectedBuildingId = id;
    } else if (previewPos) clearPlacement();
    else selectTool(null);
    refreshHud(true);
  },
  onShortWait(enable) {
    if (!enable) {
      if (shortWait) setSpeed(state.speed);
      return;
    }
    if (shortWait || activeModal || selectedTool || selectedBuildingId || visit || accountBusy || document.hidden) return;
    shortWait = beginWait(state, tutorial);
    if (!shortWait) return;
    recorder?.event("speed", "advice", undefined, 3);
    sound.playSpeedChange(state.speed, 3);
    refreshHud(true);
  },
  onSetSpeed: setSpeed,
  onVolume(channel, level, commit) {
    sound.setVolume(channel, level, commit);
    // Retry on release for browsers that reject an audio start mid-drag.
    if (commit && level > 0) sound.unlock();
    return sound.mix;
  },
  onOpenModal(modal) {
    if (modal==="neighbors" && visit)leaveVisit(false);
    if (modal === "audio") sound.unlock();
    sound.playTap();
    if (!modal) closeScreen();
    else openModal(modal);
  },
  onFocusNotice(id) {
    const notice = state.notices.find((n) => n.id === id);
    if (!notice?.focusPos) return;
    sound.playTap();
    activeModal = null;
    centerOnGrid(notice.focusPos, true);
    refreshHud(true);
  },
  onFocusBuilding(id, pos) {
    sound.playTap();
    const b = findBuilding(id);
    activeModal = null;
    selectTool(null);
    if (b) {
      selectedBuildingId = b.id;
      centerOnGrid(buildingCenterOf(b), true);
      revealFacing(b, BUILDING_DEFS[b.type].footprint);
    } else {
      centerOnGrid(pos, true);
    }
    refreshHud(true);
  },
  onAdjustCamera(action, direction, seconds) {
    if (action === "zoom") {
      goalCam.distance = clampDistance(goalCam.distance * Math.exp(direction * (seconds === undefined ? 0.248 : seconds)));
    } else if (action === "rotate") {
      if (seconds === undefined) sound.playTap();
      goalCam.yaw += direction * (seconds === undefined ? Math.PI / 4 : seconds * 1.6);
    } else {
      const tilt = goalCam.pitchOffset + direction * (seconds === undefined ? 0.1 : seconds * 0.4);
      goalCam.pitchOffset = Math.max(-0.24, Math.min(0.28, tilt));
    }
  },
  onToggleCloseup() {
    sound.playTap();
    if (goalCam.distance > 11) {
      goalCam.distance = 8.2;
      goalCam.pitchOffset = -0.05;
    } else {
      goalCam.distance = 20.5;
      goalCam.pitchOffset = 0;
    }
  },
  onCenterKontor() {
    sound.playTap();
    centerOnKontor(true);
  },
  onCloseInspector() {
    selectedBuildingId = null;
    refreshHud(true);
  },
  onTogglePauseBuilding(id) {
    const building = findBuilding(id);
    if (building) recorder?.event(building.paused ? "resume" : "pause", building.type, building, id);
    sound.playTap();
    toggleBuildingPause(state, id);
    refreshHud(true);
  },
  onExtinguishFire(id) {
    const res = extinguishFire(state, id);
    if (res.ok) sound.playCoin();
    else if (res.reason === "not_enough_gold") showToast(DE.toasts.extinguishNoGold, "error");
    refreshHud(true);
  },
  onDemolishBuilding(id) {
    const b = findBuilding(id);
    if (!b || b.type === "kontor") return;
    const res = demolishBuilding(state, b.x, b.y);
    if (res.ok) {
      recorder?.event("demolish", b.type, b, id);
      sound.playDemolish();
      selectedBuildingId = null;
      persist();
    }
    refreshHud(true);
  },
  onSetTaxLevel(level) {
    sound.playTap();
    setTaxLevel(state, level);
    recorder?.event("tax", level);
    refreshHud(true);
  },
  onTrade(dir, good, amount) {
    const res = tradeWithMerchant(state, dir, good, amount, true);
    if (res.ok) {
      recorder?.event("trade", good, undefined, dir === "buy" ? res.qty : -res.qty);
      sound.playCoin();
      checkAwards();
      persist();
    } else if (res.reason) {
      recorder?.event("reject", res.reason);
      showToast(DE.toasts.tradeFailed[res.reason] ?? DE.toasts.orderFailed, "error");
    }
    refreshHud(true);
  },
  onTradeRule(good, side, level) {
    sound.playTap();
    setTradeRule(state, good, side, level);
    persist();
    refreshHud(true);
  },
  onFulfillOrder() {
    if (fulfillHarborOrder(state)) {
      recorder?.event("order", "trader");
      // Credit a completed harbor goal now, even though time rests while the dialog is open.
      advanceHarborCharter(state);
      sound.narrate(["order"]);
      checkAwards();
      sound.playCoin();
      persist();
    } else {
      recorder?.event("reject", "trader");
      showToast(DE.toasts.orderFailed, "error");
    }
    refreshHud(true);
  },
  onSaveNow() {
    if (trial) return manageTrial();
    sound.playTap();
    if (persist(true)) activeModal = null;
    refreshHud(true);
  },
  onExportSave() {
    if (trial) return manageTrial();
    const blob = new Blob([encodeArchive(profile.archive)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ATLAS_DE.fileName;
    a.click();
    URL.revokeObjectURL(url);
    showToast(DE.toasts.exported, "success");
  },
  onImportSave(json) {
    if (trial) return manageTrial();
    const archive = decodeArchive(json);
    const loaded = archive ? activeTown(archive) : deserializeGameState(json);
    if (!loaded) {
      showToast(DE.toasts.importInvalid, "error");
      return;
    }
    if (!window.confirm(archive ? ACCOUNT.importQuestion : ACCOUNT.importSingle)) return;
    if (archive) profile.archive = archive;
    startNewState(loaded, DE.toasts.imported);
    void count("resume", audience());
  },
  onNewIsland(seed) {
    if (trial) return manageTrial();
    sound.playSail();
    startNewState(createInitialState(seed, undefined, state.mode ?? "classic"), DE.toasts.newIsland);
    void count("start", audience());
    void profile.sync();
  },
}, state.tick === 0, !!trial);

function refreshHud(force = false): void {
  if (force) {
    invalidateScene();
    recorder?.tick();
  }
  sound.setMusicIntensity(Math.min(1, state.stats.peakPopulation / 130));
  hud.render(
    {
      state,
      tutorial, waiting: !!shortWait, library: libraryView, question,
      progress: profile.archive.progress,
      point: { x:camera.targetX,y:camera.targetZ,yaw:camera.yaw,distance:camera.distance,
        conversation: activeModal === "chart" && !!streetMeeting(renderer.pedestrians),
        pedestrians:activeModal==="chart" && renderer.pedestrians.some(p=>p.active&&p.activity!=="indoors") },
      walking: activeModal==="neighbors" ? renderer.pedestrians.filter(p=>p.active && p.activity!=="indoors" && p.neighbor!==undefined).map(p=>p.homeHouseId) : undefined,
      visit: visit?.getView(state.speed===0),
      seals: profile.archive.seals,
      visited: profile.archive.towns.map((s) => s.seed),
      account: { trial: !!trial, user: profile.user, status: profile.status, busy: accountBusy, updatedAt: profile.updatedAt },
      selectedTool,
      previewPos,
      selectedBuildingId,
      demolishTargetId,
      justBuilt,
      mix: sound.mix,
      showSites,
      roadPlan, roadPick, roadKind, movingHouseId, gardenHome, facing,
      activeModal,
      toast,
    },
    force,
  );
}

// --- Map picking ----------------------------------------------------------------------

interface CanvasPoint {
  x: number;
  y: number;
  w: number;
  h: number;
}

function canvasPoint(clientX: number, clientY: number): CanvasPoint {
  const rect = canvas!.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top, w: rect.width, h: rect.height };
}

function gridAt(p: CanvasPoint): GridPos {
  return renderer.screenToGrid(p.x, p.y, p.w, p.h, camera);
}

/** Building under the pointer: precise model hit first, footprint tile as fallback. */
function pickBuilding(p: CanvasPoint): Building | undefined {
  const modelHit = findBuilding(renderer.screenToBuildingId(p.x, p.y, p.w, p.h, camera));
  if (modelHit) return modelHit;
  const grid = gridAt(p);
  return getBuildingAt(state, grid.x, grid.y);
}

function traderNear(grid: GridPos): boolean {
  return state.trader.phase === "docked" && Math.hypot(grid.x - state.trader.x, grid.y - state.trader.y) <= 2.8;
}

function worldAt(p: CanvasPoint): { x: number; z: number } {
  return groundWorld(camera, p.x, p.y, p.w, p.h);
}

function nearbyByProximity(worldX: number, worldZ: number, origin: GridPos): GridPos[] {
  const cands: GridPos[] = [
    { x: origin.x + 1, y: origin.y },
    { x: origin.x - 1, y: origin.y },
    { x: origin.x, y: origin.y + 1 },
    { x: origin.x, y: origin.y - 1 },
  ];
  cands.sort(
    (a, b) =>
      (a.x - worldX) * (a.x - worldX) +
      (a.y - worldZ) * (a.y - worldZ) -
      ((b.x - worldX) * (b.x - worldX) + (b.y - worldZ) * (b.y - worldZ)),
  );
  return cands;
}

function resolveRoadAnchor(clientX: number, clientY: number, allowSnap: boolean): { point: GridPos; valid: boolean } {
  const p = canvasPoint(clientX, clientY);
  const grid = gridAt(p);
  const building = pickBuilding(p);
  let point: GridPos = building && building.type !== "road" ? { x: building.x, y: building.y } : grid;
  if (roadAccess(state, point).length > 0) return { point, valid: true };
  if (allowSnap) {
    const world = worldAt(p);
    const snapped = nearbyByProximity(world.x, world.z, grid).find((cand) => roadAccess(state, cand).length > 0);
    if (snapped) return { point: snapped, valid: true };
  }
  return { point, valid: false };
}

function planEndToCursor(plan: RoadPlan, end: RoadEnd, clientX: number, clientY: number, allowSnap: boolean): { point: GridPos; plan: RoadPlan } {
  const p = canvasPoint(clientX, clientY);
  const grid = gridAt(p);
  const building = pickBuilding(p);
  const point: GridPos = building && building.type !== "road" ? { x: building.x, y: building.y } : grid;
  const next = moveRoadEnd(state, plan, end, point, roadKind);
  if (allowSnap && next.to && !next.path.length) {
    const world = worldAt(p);
    for (const cand of nearbyByProximity(world.x, world.z, grid)) {
      const alt = moveRoadEnd(state, plan, end, cand, roadKind);
      if (alt.path.length > 0) return { point: cand, plan: alt };
    }
  }
  return { point, plan: next };
}

/** Records a new route or a moved end, and why the result cannot be built. */
function noteRoadPlan(plan: RoadPlan, moved: RoadEnd | null): void {
  recorder?.event("preview", moved === "from" ? "road_start" : moved === "to" ? "road_end" : "road", previewPos ?? undefined);
  if (plan.to && !plan.path.length) recorder?.event("reject", "blocked", previewPos ?? undefined);
  else if (plan.gold > state.gold) recorder?.event("reject", "not_enough_gold", previewPos ?? undefined);
}

function handleMapTap(clientX: number, clientY: number, isTouch = false): void {
  shortWait = null;
  if (hudRoot!.classList.contains("observing"))return;
  if (visit) return leaveVisit(false);
  const p = canvasPoint(clientX, clientY);

  if (selectedTool === "demolish") {
    const target = pickBuilding(p);
    demolishTargetId = target?.id ?? null;
    previewPos = target ? { x: target.x, y: target.y } : gridAt(p);
    recorder?.event("preview", "demolish", previewPos, target?.id);
    if (!target || target.type === "kontor") recorder?.event("reject", target?.type ?? "empty", previewPos);
    sound.playTap();
    refreshHud(true);
    return;
  }

  if (selectedTool === "road") {
    // A suggested connection has fixed endpoints. Keep map taps from silently
    // switching the player to manual planning while inspecting the quote.
    if (roadPlan?.connection) return;
    if (!roadPlan) {
      const anchor = resolveRoadAnchor(clientX, clientY, isTouch);
      const near = !anchor.valid && isTouch ? nearestRoadStart(state, camera, p, worldAt(p)) : null;
      if (near) Object.assign(anchor, { point: near, valid: true });
      if (!anchor.valid) {
        recorder?.event("reject", "road", anchor.point);
        const issue = roadEndIssue(state, anchor.point, "from");
        showToast(issue ? `${issue.title} ${issue.hint}` : PLAN.badStart, "error");
        return;
      }
      roadPlan = planRoad(state, anchor.point, null, roadKind);
      previewPos = anchor.point;
      noteRoadPlan(roadPlan, null);
    } else {
      const grid = gridAt(p);
      const onEnd = (end: RoadEnd) => {
        const tile = endTile(roadPlan!, end);
        return tile?.x === grid.x && tile.y === grid.y;
      };
      const hit = roadEndAt(roadPlan, camera, p, isTouch);
      // With an end picked, only the marker's own tile counts as the marker. Close tiles are targets.
      if (hit && (!roadPick || onEnd(hit))) {
        roadPick = roadPick === hit ? null : hit;
        sound.playTap();
        refreshHud(true);
        return;
      }
      const moved = roadPlan.to ? (roadPick ?? "to") : null;
      const planned = planEndToCursor(roadPlan, moved ?? "to", clientX, clientY, isTouch);
      roadPlan = planned.plan;
      previewPos = planned.point;
      roadPick = null;
      noteRoadPlan(roadPlan, moved);
    }
    justBuilt = false;
    sound.playTap();
    refreshHud(true);
    return;
  }
  // The tool stays selected after building. A tap on a building that cannot be the next plot means that building.
  if (selectedTool && justBuilt && movingHouseId === null) {
    const plot = anchorForTap(selectedTool, gridAt(p));
    const hit = pickBuilding(p);
    if (hit && hit.type !== "road" && !canPlaceBuilding(state, selectedTool, plot.x, plot.y).ok) selectTool(null);
  }
  if (selectedTool) {
    const def = BUILDING_DEFS[selectedTool];
    const grid = gridAt(p);
    previewPos = def.footprint > 1 ? anchorForTap(selectedTool, grid) : grid;
    if (recorder?.enabled) {
      recorder.event("preview", selectedTool, previewPos);
      if (movingHouseId !== null) {
        const reason = previewHouseMove(state, movingHouseId, previewPos.x, previewPos.y);
        if (reason) recorder.event("reject", reason, previewPos);
      } else {
        const result = canPlaceBuilding(state, selectedTool, previewPos.x, previewPos.y);
        if (!result.ok) recorder.event("reject", result.reason, previewPos);
        else if (!fitsGardenPlan(state, selectedTool, previewPos, gardenHome)) recorder.event("reject", "blocked", previewPos);
      }
    }
    justBuilt = false;
    sound.playTap();
    refreshHud(true);
    if (isGarden(selectedTool)) revealFacing(previewPos, def.footprint);
    return;
  }

  const thread=renderer.pickLandmark(p.x,p.y,p.w,p.h,camera);
  if(thread){
    sound.playTap();
    hud.showNeighbor(thread);
    openModal("council");
    return;
  }

  if (renderer.screenHitsTrader(p.x, p.y, p.w, p.h, camera)) {
    sound.playTap();
    openModal("trader");
    return;
  }

  const modelHit = findBuilding(renderer.screenToBuildingId(p.x, p.y, p.w, p.h, camera));
  const grid = gridAt(p);
  if (!modelHit && traderNear(grid)) {
    sound.playTap();
    openModal("trader");
    return;
  }

  const b = modelHit ?? getBuildingAt(state, grid.x, grid.y);
  recorder?.event(b ? "inspect" : "ground", b?.type ?? "empty", grid, b?.id);
  if (b) {
    sound.playSelect(b.type);
    selectedBuildingId = selectedBuildingId === b.id ? null : b.id;
  } else {
    selectedBuildingId = null;
  }
  refreshHud(true);
  if (b && selectedBuildingId === b.id && b.type !== "road") revealFacing(b, BUILDING_DEFS[b.type].footprint);
}

// --- Pointer gestures: pan, orbit, pinch-zoom, twist-rotate ------------------------------

/** Movement in CSS pixels before a press counts as a drag instead of a tap. */
const TAP_SLOP_PX = 9;
// Very close fingertips give noisy angles and magnify tiny movements.
const MIN_SPAN = 32;

interface TrackedPointer {
  x: number;
  y: number;
}

const activePointers = new Map<number, TrackedPointer>();
let pressStart: { x: number; y: number } | null = null;
let lastPointer: { x: number; y: number } | null = null;
let dragging = false;
let tapCandidate = false;
let pinch: {
  dist: number;
  angle: number;
  dirty: boolean;
  midX: number;
  midY: number;
  twisting: boolean;
} | null = null;

function pointerPair(): [TrackedPointer, TrackedPointer] | null {
  const pts = [...activePointers.values()];
  return pts.length >= 2 ? [pts[0]!, pts[1]!] : null;
}

function startPinch(): void {
  const pair = pointerPair();
  if (!pair) return;
  const [a, b] = pair;
  pinch = {
    dist: Math.max(MIN_SPAN, Math.hypot(b.x - a.x, b.y - a.y)),
    angle: Math.atan2(b.y - a.y, b.x - a.x),
    dirty: false,
    midX: (a.x + b.x) / 2,
    midY: (a.y + b.y) / 2,
    twisting: false,
  };
}

function groundAt(x: number, y: number) {
  return groundOffset(goalCam, x, y, innerWidth, innerHeight);
}

function moveGround(from: ReturnType<typeof groundAt>, x: number, y: number, direct: boolean) {
  const to = groundAt(x, y);
  const next = clampTarget(goalCam.targetX + from.x - to.x, goalCam.targetZ + from.z - to.z);
  goalCam.targetX = next.x;
  goalCam.targetZ = next.z;
  // Touch follows the finger on the very next frame. Keep the spring for button and mouse input.
  if (direct) Object.assign(camera, goalCam);
}

// Safari reports the two pointers separately. Sample them together so parallel
// drags don't briefly look like pinches or twists between pointermove events.
function applyPinch() {
  if (!pinch?.dirty) return;
  pinch.dirty = false;
  const pair = pointerPair();
  if (!pair) return;
  if (visit) leaveVisit(false);
  const [a, b] = pair;
  const from = groundAt(pinch.midX, pinch.midY);
  const dist = Math.max(MIN_SPAN, Math.hypot(b.x - a.x, b.y - a.y));
  goalCam.distance = clampDistance(goalCam.distance * pinch.dist / dist);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  if (dist === MIN_SPAN || pinch.dist === MIN_SPAN) pinch.angle = angle;
  else goalCam.yaw += twistDelta(pinch, angle);
  pinch.dist = dist;
  pinch.midX = (a.x + b.x) / 2;
  pinch.midY = (a.y + b.y) / 2;
  moveGround(from, pinch.midX, pinch.midY, true);
}

/** A second finger, a cancelled touch or a lost window brings back the route from before the drag. */
function dropRoadDrag(): void {
  if (roadDrag && dragging && selectedTool === "road") {
    roadPlan = roadDrag.prior;
    previewPos = roadDrag.priorPreview;
    refreshHud(true);
  }
  roadDrag = null;
}

function resetGesture(): void {
  dropRoadDrag();
  activePointers.clear();
  dragMode = null;
  pressStart = null;
  lastPointer = null;
  dragging = false;
  tapCandidate = false;
  pinch = null;
}

function updateRoadDragAt(clientX: number, clientY: number, isTouch: boolean, force = false): void {
  if (!roadDrag || selectedTool !== "road") return;
  const p = canvasPoint(clientX, clientY);
  const rawGrid = gridAt(p);
  let key = `${rawGrid.x},${rawGrid.y}`;
  if (isTouch) {
    const world = worldAt(p);
    const nearest = nearbyByProximity(world.x, world.z, rawGrid)[0]!;
    key += `:${nearest.x},${nearest.y}`;
  }
  if (!force && roadDrag.key === key) return;
  roadDrag.key = key;
  const planned = planEndToCursor(roadDrag.plan, roadDrag.end, clientX, clientY, isTouch);
  if (
    force ||
    roadDrag.tile?.x !== planned.point.x ||
    roadDrag.tile.y !== planned.point.y
  ) {
    roadDrag.tile = planned.point;
    roadPick = null;
    roadPlan = planned.plan;
    previewPos = planned.point;
    justBuilt = false;
    refreshHud(true);
  }
}

canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());

canvas.addEventListener("pointerdown", (ev) => {
  sound.unlock();
  canvas.setPointerCapture(ev.pointerId);
  activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

  if (activePointers.size === 1) {
    roadDrag = null;
    if (ev.button === 2 || ev.shiftKey) {
      dragMode = "orbit";
    } else if (selectedTool === "road" && !roadPlan?.connection && !hudRoot!.classList.contains("observing") && !visit) {
      const isTouch = ev.pointerType === "touch";
      // With a finished route, only its two markers can be dragged. Anywhere else the map pans.
      const p = canvasPoint(ev.clientX, ev.clientY);
      let plan = roadPlan;
      let end = roadEndAt(roadPlan, camera, p, isTouch);
      if (!plan) {
        const anchor = resolveRoadAnchor(ev.clientX, ev.clientY, isTouch);
        if (anchor.valid) {
          plan = planRoad(state, anchor.point, null, roadKind);
          end = "to";
        }
      } else if (!plan.to) {
        // Only the start is set. Dragging from it draws the route.
        const g = gridAt(p);
        const tol = isTouch ? 1 : 0;
        // At a large building the marker stands on the doorstep, away from the tapped tile.
        const starts = [plan.from, endTile(plan, "from")!];
        if (starts.some((tile) => Math.abs(g.x - tile.x) <= tol && Math.abs(g.y - tile.y) <= tol)) end = "to";
      }
      dragMode = plan && end ? "road" : "pan";
      if (plan && end)
        roadDrag = { plan, end, moving: !!roadPlan?.to, prior: roadPlan, priorPreview: previewPos, key: "", tile: null };
    } else {
      dragMode = "pan";
    }
    pressStart = { x: ev.clientX, y: ev.clientY };
    lastPointer = { x: ev.clientX, y: ev.clientY };
    dragging = false;
    tapCandidate = ev.button === 0;
  } else if (activePointers.size === 2) {
    // A second finger cancels any in-flight road drag preview and turns the gesture into pinch/twist.
    dropRoadDrag();
    tapCandidate = false;
    dragMode = null;
    if (!visit) Object.assign(goalCam, camera);
    startPinch();
  }
});

canvas.addEventListener("pointermove", (ev) => {
  const tracked = activePointers.get(ev.pointerId);
  if (!tracked) return;
  tracked.x = ev.clientX;
  tracked.y = ev.clientY;

  if (activePointers.size >= 2 && pinch) {
    pinch.dirty = true;
    return;
  }

  if (activePointers.size !== 1 || !dragMode || !pressStart || !lastPointer) return;

  // Measure from the press origin, so slow drags still register as drags.
  if (!dragging && Math.hypot(ev.clientX - pressStart.x, ev.clientY - pressStart.y) > TAP_SLOP_PX) {
    dragging = true;
    tapCandidate = false;
    if (!visit && ev.pointerType === "touch" && dragMode !== "road") Object.assign(goalCam, camera);
  }
  if (!dragging) return;
  if (visit) leaveVisit(false);

  if (dragMode === "road" && roadDrag) {
    // Recalculate whenever either the raw tile or its nearest cardinal snap neighbor changes.
    updateRoadDragAt(ev.clientX, ev.clientY, ev.pointerType === "touch", false);
  } else if (dragMode === "orbit") {
    const dx = ev.clientX - lastPointer.x;
    const dy = ev.clientY - lastPointer.y;
    goalCam.yaw -= dx * 0.0075;
    goalCam.pitchOffset = Math.max(-0.24, Math.min(0.28, goalCam.pitchOffset + dy * 0.0045));
  } else {
    moveGround(groundAt(lastPointer.x, lastPointer.y), ev.clientX, ev.clientY, ev.pointerType === "touch");
  }
  lastPointer.x = ev.clientX;
  lastPointer.y = ev.clientY;
});

function endPointer(ev: PointerEvent, cancelled: boolean): void {
  if (!activePointers.has(ev.pointerId)) return;
  if (!cancelled) applyPinch();
  const wasTap = !cancelled && tapCandidate && activePointers.size === 1 && !dragging;
  const wasRoadDrag = dragMode === "road" && dragging && activePointers.size === 1;
  if (cancelled && wasRoadDrag) dropRoadDrag();
  else if (!cancelled && wasRoadDrag) {
    // Resolve the exact final pointer position on release so rapid drags never leave a stale endpoint.
    updateRoadDragAt(ev.clientX, ev.clientY, ev.pointerType === "touch", true);
    if (roadPlan && roadDrag) {
      noteRoadPlan(roadPlan, roadDrag.moving ? roadDrag.end : null);
      sound.playTap();
      refreshHud(true);
    }
    roadDrag = null;
  } else if (!cancelled && pinch && activePointers.size === 2) {
    recorder?.event(pinch.twisting ? "turn" : "zoom", "map");
  } else if (
    !cancelled &&
    !wasTap &&
    dragging &&
    activePointers.size === 1 &&
    pressStart &&
    Math.hypot(ev.clientX - pressStart.x, ev.clientY - pressStart.y) > TAP_SLOP_PX
  ) {
    recorder?.event(dragMode === "orbit" ? "turn" : "pan", "map");
  }
  activePointers.delete(ev.pointerId);

  if (activePointers.size === 1) {
    // Pinch ended with one finger still down: continue as a pan without jumping.
    const rest = [...activePointers.values()][0]!;
    pinch = null;
    dragMode = "pan";
    roadDrag = null;
    dragging = true;
    tapCandidate = false;
    pressStart = { x: rest.x, y: rest.y };
    lastPointer = { x: rest.x, y: rest.y };
  } else if (activePointers.size === 0) {
    resetGesture();
  } else {
    startPinch();
  }

  if (wasTap) handleMapTap(ev.clientX, ev.clientY, ev.pointerType === "touch");
}

canvas.addEventListener("pointerup", (ev) => endPointer(ev, false));
canvas.addEventListener("pointercancel", (ev) => endPointer(ev, true));
canvas.addEventListener("lostpointercapture", (ev) => endPointer(ev, true));

canvas.addEventListener(
  "wheel",
  (ev) => {
    ev.preventDefault();
    if (visit) leaveVisit(false);
    recorder?.event("zoom", "map");
    const delta = Math.max(-120, Math.min(120, ev.deltaY));
    goalCam.distance = clampDistance(goalCam.distance * Math.exp(delta * 0.0022));
  },
  { passive: false },
);

// Safari's own pinch gesture would zoom the page when it starts on the HUD.
document.addEventListener("gesturestart", (ev) => ev.preventDefault());

// --- Keyboard --------------------------------------------------------------------------

const CAMERA_KEYS = new Set(["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"]);
const keysHeld = new Set<string>();

function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      (target instanceof HTMLInputElement && target.type !== "range") ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT")
  );
}

window.addEventListener("keydown", (ev) => {
  if (updating) return;
  if (document.querySelector("dialog[open]")) return;
  const key = ev.key.toLowerCase();
  if (isTextInput(ev.target) && !(activeModal === "saves" && key === "escape" && !ev.isComposing)) return;

  if (key === "escape") {
    ev.preventDefault();
    handleEscape();
    return;
  }
  // Modifier chords (Cmd+W, Ctrl+S…) must not start camera movement: macOS drops their keyup.
  if (ev.metaKey || ev.ctrlKey || ev.altKey) {
    keysHeld.clear();
    return;
  }
  if (key === "enter" && previewPos && !activeModal && document.activeElement === document.body) {
    ev.preventDefault();
    // A held key must never confirm another preview. Demolition needs its own button.
    if (!ev.repeat && selectedTool !== "demolish" && !accountBusy) confirmPlacement();
    return;
  }
  if (activeModal || accountBusy) return;
  if (key === "f8") {
    ev.preventDefault();
    if (!ev.repeat) hud.performanceOverlay.cycle();
    return;
  }
  if (key === " ") {
    // Space belongs to a focused dialog control when a dialog is open.
    ev.preventDefault();
    if (!ev.repeat) setSpeed(state.speed === 0 ? resumeSpeed : 0);
    return;
  }
  if (key === "0" || key === "1" || key === "2" || key === "3") {
    ev.preventDefault();
    if (!ev.repeat) setSpeed(Number(key) as GameState["speed"]);
    return;
  }
  if (key === "m" && !ev.repeat) {
    if (hudRoot!.classList.contains("observing")) toggleView();
    if(visit) leaveVisit(false);
    openModal("chart");
    return;
  }
  if (visit) {
    if (key==="arrowright" && !ev.repeat) visit.next();
    return;
  }
  if (key === "r" && !ev.repeat && !hud.confirmingDemolition) {
    buildingCommand(ev.shiftKey ? "reverse" : "turn");
    return;
  }
  if (CAMERA_KEYS.has(key)) {
    if (key.startsWith("arrow")) ev.preventDefault();
    keysHeld.add(key);
  }
});

window.addEventListener("keyup", (ev) => {
  const key = ev.key.toLowerCase();
  if (key === " " && !activeModal && !accountBusy && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !isTextInput(ev.target)) {
    ev.preventDefault();
  }
  if (key === "meta" || key === "control" || key === "alt") keysHeld.clear();
  keysHeld.delete(key);
});

// Never leave keys or fingers "stuck" when focus leaves the page.
window.addEventListener("blur", () => {
  keysHeld.clear();
  resetGesture();
});
document.addEventListener("visibilitychange", () => {
  // A background tab has no reliable frame cadence. Discard its elapsed wall time.
  hud.performanceOverlay.suspend();
  pace.suspend();
  lastFrameMs = performance.now();
  simDebtMs = simAccumulator;
  restoreView();
  if (document.hidden) {
    shortWait = null;
    keysHeld.clear();
    resetGesture();
    persist();
    void profile.sync();
  }
});

function applyKeyboardCamera(dtSec: number): void {
  if (keysHeld.size === 0) return;
  const move = goalCam.distance * 0.65 * dtSec;
  const cosY = Math.cos(camera.yaw);
  const sinY = Math.sin(camera.yaw);
  let fx = 0;
  let fz = 0;
  if (keysHeld.has("w") || keysHeld.has("arrowup")) {
    fx -= sinY * move;
    fz -= cosY * move;
  }
  if (keysHeld.has("s") || keysHeld.has("arrowdown")) {
    fx += sinY * move;
    fz += cosY * move;
  }
  if (keysHeld.has("a") || keysHeld.has("arrowleft")) {
    fx -= cosY * move;
    fz += sinY * move;
  }
  if (keysHeld.has("d") || keysHeld.has("arrowright")) {
    fx += cosY * move;
    fz -= sinY * move;
  }
  if (fx !== 0 || fz !== 0) {
    const next = clampTarget(goalCam.targetX + fx, goalCam.targetZ + fz);
    goalCam.targetX = next.x;
    goalCam.targetZ = next.z;
  }
  if (keysHeld.has("q")) goalCam.yaw -= 1.6 * dtSec;
  if (keysHeld.has("e")) goalCam.yaw += 1.6 * dtSec;
}

// --- Notices -----------------------------------------------------------------------------

// Dialogs freeze the island. Start any new effects once the player can actually see them.
function celebrateFirsts(timeSec:number) {
  if (activeModal || !state.story || state.speed === 0) return;
  let latest;
  for (const key of FIRSTS) {
    const entry = state.story.firsts[key];
    if (!entry || seenFirsts.has(key)) continue;
    seenFirsts.add(key);
    const place = findBuilding(entry.building);
    if (place) {
      const {x,y} = buildingCenterOf(place);
      if (key === "light") {
        const offset = kontorBeaconOffset(state, {x,y}, place.id);
        // Keep the new beacon in sight when returning from the charter trade.
        if (!visit && !selectedTool && !selectedBuildingId) centerOnKontor(true);
        renderer.honors.celebrate(key,x + offset.x,y + offset.z,timeSec);
      } else renderer.honors.celebrate(key,x,y,timeSec);
    }
    latest = key;
  }
  if (!latest) return;
  if (toast?.tone !== "error") showToast(latest==="family"?PEOPLE.welcome:MEMORY[latest],"success",latest==="family"?5200:3600);
  if (latest === "sailing") sound.playSail();
  else if (latest === "family") sound.playSelect("house");
  else if (latest === "chain" || latest === "light") sound.playUpgrade();
}

function processNewNotices(): void {
  const fresh = state.notices.filter((n) => n.id > lastSeenNoticeId);
  if (fresh.length === 0) return;
  lastSeenNoticeId = Math.max(...fresh.map((n) => n.id));
  sound.narrate(fresh.map((notice) => notice.code).reverse());
  for (const n of fresh) {
    if (n.code !== "trader_rules") continue;
    for (const good of ALL_GOODS) if (n.params?.[good]) recorder?.system("trade", good, Number(n.params[good]));
  }

  if (fresh.some(n => n.code === "harbor_5")) return;
  if ((state.stats.harborStage ?? 0) < 2 && fresh.every(n => n.severity !== "danger")) return;
  if (fresh.some((n) => n.code === "trader_arrived")) sound.playShip();
  const latest = fresh[0]!;
  if (latest.code === "trader_arrived" || latest.code === "trader_rules") return;
  if (latest.code === "festival") {
    sound.playUpgrade();
    return;
  }
  if (latest.code.startsWith("harbor_") || latest.code === "upgrade_settlers" || latest.code === "upgrade_citizens") {
    sound.playUpgrade();
  } else {
    sound.playAlert(latest.severity === "danger");
  }
}

// --- Resize, autosave & main loop ----------------------------------------------------------

let portrait = innerHeight > innerWidth;
function handleResize(): void {
  invalidateScene();
  renderer.resize(window.innerWidth, window.innerHeight);
  const turned = portrait !== (innerHeight > innerWidth);
  portrait = innerHeight > innerWidth;
  if (atTitle) frameTitle();
  if (turned && roadPlan?.connection) frameConnection(roadPlan);
}

window.addEventListener("resize", handleResize);
window.addEventListener("pagehide", () => persist());
window.addEventListener("storage", (event) => {
  if (!profile.user || (event.key !== lastPlayer && event.key !== null)) return;
  try {
    if (JSON.parse(event.newValue ?? "null")?.id === profile.user.id) return;
  } catch { /* Treat corrupt account metadata as signed out. */ }
  for (const box of document.querySelectorAll<HTMLDialogElement>("dialog.playtest-panel:not(.render-retry)")) {
    box.close();
    box.remove();
  }
  profile.expire();
  refreshHud(true);
});

let renderFailure: HTMLDialogElement | undefined;
if (nativeScene) {
  const label = (name: string) => {
    document.documentElement.dataset.renderer = name;
    document.querySelectorAll(".news-version [data-renderer]").forEach(node => { node.textContent = name; });
  };
  const { install } = await import("./render/gpu/live.mjs");
  // Keep the game and unsaved edits alive if the last available backend fails.
  function renderRestored() {
    renderFailure?.close();
    renderFailure?.remove();
    renderFailure = undefined;
  }
  function renderFailed(restore: () => Promise<unknown> = useWebGL) {
    renderRestored();
    if (!trial && !atTitle) persist();
    const box = renderFailure = document.createElement("dialog");
    box.className = "playtest-panel render-retry";
    box.innerHTML = `<div class="playtest-scroll"><p role="alert">${DE.menu.renderFailed}</p>
      <button class="btn btn-teal">${DE.menu.retryView}</button></div>`;
    box.oncancel = event => event.preventDefault();
    const retry = box.querySelector("button")!;
    retry.onclick = async () => {
      retry.disabled = true;
      try {
        await restore();
        renderRestored();
      } catch (error) {
        console.warn("WebGL still unavailable", error);
        retry.disabled = false;
      }
    };
    document.body.append(box);
    box.showModal();
  }
  const host = { renderer, state: () => state, invalidateScene, renderFailed, renderRestored };
  const useWebGL = async () => {
    await install(host, { streets: true, webgl: true });
    label("WebGL");
    invalidateScene();
  };
  if ("gpu" in navigator && navigator.gpu && new URLSearchParams(location.search).get("engine") !== "webgl") {
    try {
      await install(host, {
        streets: true, fallback: useWebGL,
      });
      label("Rust · WebGPU");
    } catch (error) {
      console.warn("WebGPU unavailable, continuing with WebGL", error);
      await useWebGL();
    }
  } else {
    await useWebGL();
  }
}

const runMeasurement = import.meta.env.MODE === "rust" && demo === "rush" && new URLSearchParams(location.search).get("measure") === "1";
if (trial) {
  document.body.classList.add("trial");
  atTitle = false;
  activeModal = null;
  centerOnKontor();
  if (demo) {
    if (demo === "rush") Object.assign(goalCam, {targetX:81,targetZ:76,distance:23,yaw:.34,pitchOffset:.2});
    else if (demo === "town") {
      const mill = state.buildings.find(b => b.type === "windmill");
      if (mill) Object.assign(goalCam, {targetX:mill.x+.5,targetZ:mill.y+.5,distance:12,yaw:.72,pitchOffset:.1});
    } else {
      const k = getKontor(state);
      if (k) Object.assign(goalCam, {targetX:k.x+.15,targetZ:k.y+1.95,distance:14,yaw:.44,pitchOffset:.08});
    }
    Object.assign(camera, goalCam);
  }
  if (!runMeasurement) showToast(demo ? document.documentElement.dataset.renderer + " · " + PLAY.start : PLAY.start, "info", 4600);
}
handleResize();
refreshHud(true);

const probe = lab?.attach({
  renderer, camera, goalCam, hud, openModal, setSpeed, invalidateScene, streets,
  explore: () => startVisit("routes"),
  state: () => state, archive: () => profile.archive, tutorial: () => tutorial,
  selected: () => selectedBuildingId,
  focus(id) {
    selectTool(null);
    selectedBuildingId = id;
    refreshHud(true);
  },
  load(archive, meta) {
    visit = null;
    profile.archive = archive;
    startNewState(activeTown(archive), "");
    setTutorial(meta.tutorial);
    selectedBuildingId = meta.selected ?? null;
    toast = null;
    refreshHud(true);
  },
  stepped() {
    if (shortWait && waitEnded(state, shortWait)) shortWait = null;
    simAccumulator = 0;
    simDebtMs = 0;
    checkAwards();
    refreshHud(true);
  },
});

let lastFrameMs = performance.now();
let lastSpeed = 0;
let lastIslandMs = -1;
let lastDaylight = false;
const drawnCamera = { ...camera };

function loop(nowMs: number): void {
  const overlay = hud.performanceOverlay;
  const started = overlay.mode === "bar" || overlay.mode === "details" ? performance.now() : 0;
  let drawn = false;
  const rawDt = Math.max(0, nowMs - lastFrameMs);
  lastFrameMs = nowMs;

  const useStreets = !probe?.classic && !atTitle;
  if (useStreets) streets.prepare(state,false,sceneDirty);
  // A dialog stops the island without changing the player's chosen speed.
  const stopped = Boolean(activeModal || accountBusy || renderFailure || (trial && document.querySelector("dialog[open]")) || document.hidden);
  if (stopped) shortWait = null;
  const speed = stopped || probe?.hold || (!useStreets && probe?.planning) ? 0 : shortWait ? 3 : state.speed;
  const clockState = { debtMs: simDebtMs, renderMs: simAccumulator };
  // The player may have changed the speed or closed a dialog during a long
  // frame. The slower pace counts, so the island never runs ahead of the choice.
  const pacedSpeed = Math.min(speed, lastSpeed) as GameState["speed"];
  const plan = planIslandFrame(clockState, rawDt, pacedSpeed, stopped);
  lastSpeed = speed;
  const dt = plan.cameraDtMs;
  probe?.begin();
  const simStart = performance.now();
  let steps = 0;
  let waitOver = false;
  for (; steps < plan.steps && !waitOver; steps++) {
    if (useStreets && streets.planning) break;
    if (steps > 0 && performance.now() - simStart >= MAX_SIM_BUDGET_MS) break;
    const { year, phase: previousPhase } = islandTime(state.tick);
    stepSimulation(state, useStreets ? streets.beginStep() : probe?.services());
    // Start planning as soon as a house opens or residents move in. Even a
    // second tick in this frame must never force a synchronous Wasm replan.
    if (useStreets) streets.prepare(state, false, false);
    if (shortWait && waitEnded(state, shortWait)) {
      shortWait = null;
      // A fire or a docking ship ends the fast stretch at once. The rest of
      // this frame was planned at 3x and must not run past it.
      waitOver = true;
    }
    checkAwards();
    const now = islandTime(state.tick);
    if (!hud.daylightOnly && previousPhase !== "dusk" && now.phase === "dusk") sound.narrate(["sunset"]);
    if (now.year > year) sound.narrate(["new_year"]);
    if ((!toast || toast.tone === "info") && now.year > year) {
      showToast(DE.toasts.newYear(year + 1), "success", 4200);
      sound.playUpgrade();
    }
    autosaveCounter += 1;
  }

  const settled = finishIslandFrame(
    state.tick, clockState, waitOver ? endPlanAt(plan, steps) : plan, steps, useStreets && streets.planning,
  );
  simDebtMs = settled.clock.debtMs;
  simAccumulator = settled.clock.renderMs;
  const islandMs = settled.islandMs;
  probe?.simulated(steps);
  const frame = useStreets ? streets.frame(state,simAccumulator/TICK_MS) : null;
  if (!stopped && !visit) hud.advanceCamera(nowMs, dt);
  applyPinch();
  if (visit instanceof StreetVisit) visit.update(state,goalCam,frame);
  else if (visit) visit.update(state,renderer,goalCam,(state.tick*TICK_MS+simAccumulator)/1000);
  else applyKeyboardCamera(dt / 1000);

  // Smooth spring interpolation for a calm camera.
  const lerp = 1 - Math.exp(-dt * (visit instanceof TownVisit && visit.mode==="orbit" ? 0.0035 : 0.012));
  camera.targetX += (goalCam.targetX - camera.targetX) * lerp;
  camera.targetZ += (goalCam.targetZ - camera.targetZ) * lerp;
  camera.distance += (goalCam.distance - camera.distance) * lerp;
  camera.yaw += (goalCam.yaw - camera.yaw) * lerp;
  camera.pitchOffset += (goalCam.pitchOffset - camera.pitchOffset) * lerp;


  processNewNotices();
  celebrateFirsts(islandMs / 1000);
  if (!atTitle && activeModal !== "audio" && !accountBusy) sound.updateNarration(nowMs);

  if (autosaveCounter >= 60) {
    autosaveCounter -= 60;
    // Defer periodic autosave out of the active render frame so serialization never hitches animation.
    setTimeout(() => { if (!atTitle) persist(); }, 0);
  }

  const { hour, phase, season } = islandTime(islandMs / TICK_MS);
  sound.setMoment(hud.daylightOnly ? "day" : phase, season === 3);
  // Compare against the last *drawn* camera, so even tiny drags accumulate.
  if (sceneDirty || lastIslandMs !== islandMs || lastDaylight !== hud.daylightOnly ||
      Math.abs(camera.targetX - drawnCamera.targetX) > 1e-5 ||
      Math.abs(camera.targetZ - drawnCamera.targetZ) > 1e-5 ||
      Math.abs(camera.distance - drawnCamera.distance) > 1e-5 ||
      Math.abs(camera.yaw - drawnCamera.yaw) > 1e-6 ||
      Math.abs(camera.pitchOffset - drawnCamera.pitchOffset) > 1e-6) {
    if (plan.qualityDtMs > 0) renderer.sampleFrame(plan.qualityDtMs);
    // Pavements belong to the island even on the title screen or while routes load.
    renderer.setStreetFrame(frame, !probe?.classic);
    renderer.render(
      state, camera,
      { selectedTool, previewPos, selectedBuildingId, roadPlan, roadPick, showSites, roadKind, movingHouseId, gardenHome, facing, following: visit?.subject },
      islandMs, probe?.lightHour ?? (hud.daylightOnly ? 11 : hour), hour, { frameMs: nowMs, paused: !speed },
    );
    probe?.drawn();
    drawn = true;
    Object.assign(drawnCamera, camera);
    lastIslandMs = islandMs;
    lastDaylight = hud.daylightOnly;
    sceneDirty = false;
  }

  pace.frame({ now: nowMs, town: state, island: islandMs, speed: pacedSpeed, drawn });
  refreshHud();
  hud.syncTraderPulse(islandMs);
  probe?.frame(nowMs);
  if (overlay.mode !== "off") overlay.frame(nowMs, drawn, !!stopped, started, renderer.getTelemetry());
  requestAnimationFrame(loop);
}

// Build the island in steps, so the harbour stays alive and its bar tells the truth.
launchProgress(0.3);
await breathe();
let painted = performance.now();
for (const share of renderer.prepare(state)) {
  launchProgress(0.3 + 0.65 * share);
  if (performance.now() - painted < 24) continue;
  await breathe();
  painted = performance.now();
}
await renderer.settled();

// Let the entry module offer a retry if even the first draw fails.
await new Promise<void>((resolve, reject) => {
  requestAnimationFrame((now) => {
    try {
      loop(now);
      // The first callback includes loading the entire scene behind the
      // launch screen. Start measuring intervals from the first visible draw.
      hud.performanceOverlay.suspend();
      revealIsland();
      resolve();
    } catch (error) {
      reject(error);
    }
  });
});

if (runMeasurement) {
  const { measureRush } = await import("./ui/rushTest.ts");
  measureRush(goalCam, setSpeed);
}

// Registration stays behind admission. Trials may download an update but
// must never reload or write a real game to activate it.
applyUpdate = registerServiceWorker({
  game: trial ? undefined : {
    atMenu: () => atTitle && activeModal === "title" && !accountBusy &&
      !document.querySelector("dialog[open]") && !["conflict", "expired", "saving"].includes(profile.status),
    save: () => persist() && profile.status !== "saving",
    available() {
      if (!atTitle && !toast) showToast(START.updateReady, "info", 6000);
    },
    busy(value) {
      updating = value;
      document.getElementById("app")!.inert = value;
    },
  },
});

// Preserve local saves on a lost connection. A revoked guest returns to the
// entrance on the next online check, including when restoring a background tab.
if (import.meta.env.PROD && !trial) {
  let checking = false;
  const recheck = async () => {
    if (checking || accountBusy || document.hidden) return;
    checking = true;
    try {
      if (navigator.onLine ? !(await checkAccess()).allowed : !offlineAccess(Date.now())) {
        persist();
        location.replace(location.pathname);
      }
    } catch { /* A temporary outage must not discard the island. */ }
    finally { checking = false; }
  };
  window.addEventListener("online", recheck);
  window.addEventListener("pageshow", (event) => { if (event.persisted) void recheck(); });
  document.addEventListener("visibilitychange", recheck);
  setInterval(recheck, 60_000);
}

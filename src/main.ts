import "./styles/main.css";
import { SoundEngine } from "./audio/sound.ts";
import { TICK_MS } from "./engine/buildings.ts";
import {
  clearBrowserStorage,
  deserializeGameState,
  loadFromBrowserStorage,
  saveToBrowserStorage,
  serializeGameState,
} from "./engine/save.ts";
import {
  createInitialState,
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
import type { BuildingType, GameState, GridPos } from "./engine/types.ts";
import { DE } from "./i18n/de.ts";
import { type Camera3D, ThreeIslandRenderer } from "./render/threeRenderer.ts";
import { HudController, type ModalKind } from "./ui/hud.ts";

const canvas = document.getElementById("game-canvas") as HTMLCanvasElement | null;
const hudRoot = document.getElementById("hud-root");
if (!canvas || !hudRoot) {
  throw new Error("Missing #game-canvas or #hud-root");
}

const sound = new SoundEngine();
const renderer = new ThreeIslandRenderer(canvas);

let state: GameState = loadFromBrowserStorage() ?? createInitialState(1492);
let selectedTool: BuildingType | "demolish" | null = null;
let previewPos: GridPos | null = null;
let selectedBuildingId: number | null = null;
let activeModal: ModalKind = null;
let transientMessage: string | null = null;
let transientTimer: number | null = null;
let lastSeenNoticeId = state.notices[0]?.id ?? 0;

const camera: Camera3D = {
  targetX: 24,
  targetZ: 28,
  distance: 20,
  yaw: Math.PI * 0.25,
  pitchOffset: 0,
};

const goalCam: Camera3D = { ...camera };

function clampDistance(d: number): number {
  return Math.max(6.2, Math.min(40, d));
}

function clampTarget(x: number, z: number): { x: number; z: number } {
  return {
    x: Math.max(2, Math.min(state.mapWidth - 3, x)),
    z: Math.max(2, Math.min(state.mapHeight - 3, z)),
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
  if (kontor) {
    centerOnGrid({ x: kontor.x + 1, y: kontor.y - 3 }, smooth);
  }
}

function showTransient(msg: string): void {
  transientMessage = msg;
  if (transientTimer !== null) window.clearTimeout(transientTimer);
  transientTimer = window.setTimeout(() => {
    transientMessage = null;
    refreshHud();
  }, 2600);
  refreshHud();
}

const hud = new HudController(hudRoot, {
  onSelectTool(tool) {
    sound.playTap();
    selectedTool = selectedTool === tool ? null : tool;
    previewPos = null;
    selectedBuildingId = null;
    refreshHud();
  },
  onConfirmPlacement() {
    if (!selectedTool || !previewPos) return;
    if (selectedTool === "demolish") {
      const res = demolishBuilding(state, previewPos.x, previewPos.y);
      if (res.ok) {
        sound.playDemolish();
        previewPos = null;
        saveToBrowserStorage(state);
      }
    } else {
      const res = placeBuilding(state, selectedTool, previewPos.x, previewPos.y);
      if (res.ok) {
        sound.playBuild();
        previewPos = null;
        saveToBrowserStorage(state);
      } else {
        showTransient(DE.placementErrors[res.reason]);
      }
    }
    refreshHud();
  },
  onCancelPlacement() {
    sound.playTap();
    if (previewPos) {
      previewPos = null;
    } else {
      selectedTool = null;
    }
    refreshHud();
  },
  onSetSpeed(speed) {
    sound.playTap();
    state.speed = speed;
    refreshHud();
  },
  onToggleSound() {
    sound.toggle();
    refreshHud();
  },
  onOpenModal(modal) {
    sound.playTap();
    activeModal = modal;
    refreshHud();
  },
  onFocusPos(pos) {
    sound.playTap();
    centerOnGrid(pos, true);
  },
  onZoomDelta(factor) {
    goalCam.distance = clampDistance(goalCam.distance * factor);
  },
  onRotateDelta(radians) {
    sound.playTap();
    goalCam.yaw += radians;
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
    refreshHud();
  },
  onTogglePauseBuilding(id) {
    sound.playTap();
    toggleBuildingPause(state, id);
    refreshHud();
  },
  onExtinguishFire(id) {
    const res = extinguishFire(state, id);
    if (res.ok) {
      sound.playCoin();
    } else if (res.reason === "not_enough_gold") {
      showTransient("Nicht genügend Taler für die Eimerkette.");
    }
    refreshHud();
  },
  onDemolishBuilding(x, y) {
    const res = demolishBuilding(state, x, y);
    if (res.ok) {
      sound.playDemolish();
      selectedBuildingId = null;
      saveToBrowserStorage(state);
    }
    refreshHud();
  },
  onSetTaxLevel(level) {
    sound.playTap();
    setTaxLevel(state, level);
    refreshHud();
  },
  onTrade(dir, good, amount) {
    const res = tradeWithMerchant(state, dir, good, amount);
    if (res.ok) {
      sound.playCoin();
      saveToBrowserStorage(state);
    } else if (res.reason === "not_enough_gold") {
      showTransient("Nicht genügend Taler.");
    } else if (res.reason === "not_enough_goods") {
      showTransient("Nicht genügend Waren vorhanden.");
    } else if (res.reason === "storage_full") {
      showTransient("Dein Lager ist voll. Baue einen weiteren Marktplatz.");
    }
    refreshHud();
  },
  onSaveNow() {
    saveToBrowserStorage(state);
    sound.playTap();
    activeModal = null;
    showTransient(DE.ui.savedToast);
  },
  onExportSave() {
    const blob = new Blob([serializeGameState(state)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hafenkrone-insel-${state.seed}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showTransient("Spielstand exportiert.");
  },
  onImportSave(json) {
    const loaded = deserializeGameState(json);
    if (!loaded) {
      showTransient("Die Datei ist kein gültiger Hafenkrone-Spielstand.");
      return;
    }
    state = loaded;
    lastSeenNoticeId = state.notices[0]?.id ?? 0;
    selectedTool = null;
    previewPos = null;
    selectedBuildingId = null;
    activeModal = null;
    saveToBrowserStorage(state);
    centerOnKontor(false);
    showTransient("Spielstand erfolgreich geladen!");
  },
  onNewIsland() {
    clearBrowserStorage();
    const newSeed = Math.floor(Date.now() % 100000);
    state = createInitialState(newSeed);
    lastSeenNoticeId = state.notices[0]?.id ?? 0;
    selectedTool = null;
    previewPos = null;
    selectedBuildingId = null;
    activeModal = null;
    saveToBrowserStorage(state);
    centerOnKontor(false);
    showTransient("Eine neue Insel erwartet dich!");
  },
});

function refreshHud(): void {
  hud.currentNoticeFocus = state.notices[0]?.focusPos ?? null;
  hud.render({
    state,
    selectedTool,
    previewPos,
    selectedBuildingId,
    soundEnabled: sound.enabled,
    activeModal,
    transientMessage,
  });
}

// --- Smooth 3D Orbit, Pan, Pinch-Zoom, Twist-Rotate & Keyboard Controls ---

const activePointers = new Map<number, { x: number; y: number }>();
let dragMode: "pan" | "orbit" | null = null;
let lastPointer: { x: number; y: number } | null = null;
let pointerMoved = false;
let pinchStartDist = 0;
let pinchStartAngle = 0;
let pinchStartZoom = 20;
let pinchStartYaw = 0;

canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());

canvas.addEventListener("pointerdown", (ev) => {
  sound.unlock();
  canvas.setPointerCapture(ev.pointerId);
  activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

  if (activePointers.size === 1) {
    // Right-click or Shift+drag orbits 360°; left-drag / 1-finger drag pans
    dragMode = ev.button === 2 || ev.shiftKey ? "orbit" : "pan";
    lastPointer = { x: ev.clientX, y: ev.clientY };
    pointerMoved = false;
  } else if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    pinchStartDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
    pinchStartAngle = Math.atan2(pts[1]!.y - pts[0]!.y, pts[1]!.x - pts[0]!.x);
    pinchStartZoom = goalCam.distance;
    pinchStartYaw = goalCam.yaw;
    pointerMoved = true;
    dragMode = null;
  }
});

canvas.addEventListener("pointermove", (ev) => {
  if (!activePointers.has(ev.pointerId)) return;
  activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

  if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
    const angle = Math.atan2(pts[1]!.y - pts[0]!.y, pts[1]!.x - pts[0]!.x);
    if (pinchStartDist > 12) {
      goalCam.distance = clampDistance(pinchStartZoom * (pinchStartDist / dist));
      const dAngle = angle - pinchStartAngle;
      goalCam.yaw = pinchStartYaw - dAngle;
    }
    return;
  }

  if (activePointers.size === 1 && lastPointer && dragMode) {
    const dx = ev.clientX - lastPointer.x;
    const dy = ev.clientY - lastPointer.y;
    if (Math.hypot(dx, dy) > 4) {
      pointerMoved = true;
    }
    lastPointer = { x: ev.clientX, y: ev.clientY };

    if (dragMode === "orbit") {
      goalCam.yaw -= dx * 0.0075;
      goalCam.pitchOffset = Math.max(-0.24, Math.min(0.28, goalCam.pitchOffset + dy * 0.0045));
    } else if (pointerMoved) {
      // Pan cleanly aligned with current 3D camera yaw
      const panSpeed = goalCam.distance * 0.0018;
      const cosY = Math.cos(camera.yaw);
      const sinY = Math.sin(camera.yaw);
      const worldDx = (-dx * cosY - dy * sinY) * panSpeed;
      const worldDz = (dx * sinY - dy * cosY) * panSpeed;
      const next = clampTarget(goalCam.targetX + worldDx, goalCam.targetZ + worldDz);
      goalCam.targetX = next.x;
      goalCam.targetZ = next.z;
    }
  }
});

canvas.addEventListener("pointerup", (ev) => {
  const wasSingleTap = activePointers.size === 1 && !pointerMoved && ev.button === 0;
  activePointers.delete(ev.pointerId);
  if (activePointers.size === 0) {
    lastPointer = null;
    dragMode = null;
  }
  if (wasSingleTap) {
    handleMapTap(ev.clientX, ev.clientY);
  }
});

canvas.addEventListener("pointercancel", (ev) => {
  activePointers.delete(ev.pointerId);
});

canvas.addEventListener(
  "wheel",
  (ev) => {
    ev.preventDefault();
    const factor = ev.deltaY > 0 ? 1.1 : 0.9;
    goalCam.distance = clampDistance(goalCam.distance * factor);
  },
  { passive: false },
);

// Smooth keyboard camera controls for desktop
const keysHeld = new Set<string>();
window.addEventListener("keydown", (ev) => {
  if (activeModal) return;
  keysHeld.add(ev.key.toLowerCase());
});
window.addEventListener("keyup", (ev) => {
  keysHeld.delete(ev.key.toLowerCase());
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

function handleMapTap(clientX: number, clientY: number): void {
  const rect = canvas!.getBoundingClientRect();
  const grid = renderer.screenToGrid(
    clientX - rect.left,
    clientY - rect.top,
    rect.width,
    rect.height,
    camera,
  );

  // Tapping the docked trader ship opens the trade dialog
  if (
    !selectedTool &&
    state.trader.phase === "docked" &&
    Math.hypot(grid.x - state.trader.x, grid.y - state.trader.y) <= 2.8
  ) {
    sound.playTap();
    activeModal = "trader";
    refreshHud();
    return;
  }

  if (selectedTool === "road") {
    const res = placeBuilding(state, "road", grid.x, grid.y);
    if (res.ok) {
      sound.playBuild();
      previewPos = null;
      saveToBrowserStorage(state);
    } else {
      previewPos = grid;
      showTransient(DE.placementErrors[res.reason]);
    }
    refreshHud();
    return;
  }

  if (selectedTool) {
    if (previewPos && previewPos.x === grid.x && previewPos.y === grid.y) {
      if (selectedTool === "demolish") {
        const res = demolishBuilding(state, grid.x, grid.y);
        if (res.ok) {
          sound.playDemolish();
          previewPos = null;
          saveToBrowserStorage(state);
        }
      } else {
        const res = placeBuilding(state, selectedTool, grid.x, grid.y);
        if (res.ok) {
          sound.playBuild();
          previewPos = null;
          saveToBrowserStorage(state);
        } else {
          showTransient(DE.placementErrors[res.reason]);
        }
      }
    } else {
      sound.playTap();
      previewPos = grid;
    }
    refreshHud();
    return;
  }

  const b = getBuildingAt(state, grid.x, grid.y);
  if (b) {
    sound.playTap();
    selectedBuildingId = selectedBuildingId === b.id ? null : b.id;
  } else {
    selectedBuildingId = null;
  }
  refreshHud();
}

// --- Resize, Autosave & Main Loop ---

function handleResize(): void {
  renderer.resize(window.innerWidth, window.innerHeight);
}

window.addEventListener("resize", handleResize);
window.addEventListener("pagehide", () => {
  saveToBrowserStorage(state);
});

handleResize();
centerOnKontor(false);
refreshHud();

// Expose clean camera hook for automated visual verification & debugging
(window as unknown as { __setCamera?: (patch: Partial<Camera3D>) => void }).__setCamera = (
  patch,
) => {
  Object.assign(goalCam, patch);
  Object.assign(camera, patch);
};

let lastFrameMs = performance.now();
let simAccumulator = 0;
let autosaveCounter = 0;

function loop(nowMs: number): void {
  const dt = Math.min(100, nowMs - lastFrameMs);
  lastFrameMs = nowMs;

  applyKeyboardCamera(dt / 1000);

  // Smooth spring interpolation for silky 3D camera feel
  const lerp = 1 - Math.exp(-dt * 0.012);
  camera.targetX += (goalCam.targetX - camera.targetX) * lerp;
  camera.targetZ += (goalCam.targetZ - camera.targetZ) * lerp;
  camera.distance += (goalCam.distance - camera.distance) * lerp;
  camera.yaw += (goalCam.yaw - camera.yaw) * lerp;
  camera.pitchOffset += (goalCam.pitchOffset - camera.pitchOffset) * lerp;

  if (state.speed > 0) {
    simAccumulator += dt * state.speed;
    let steps = 0;
    while (simAccumulator >= TICK_MS && steps < 6) {
      stepSimulation(state);
      simAccumulator -= TICK_MS;
      steps += 1;
      autosaveCounter += 1;
    }
  }

  const latest = state.notices[0];
  if (latest && latest.id > lastSeenNoticeId) {
    lastSeenNoticeId = latest.id;
    if (latest.code === "upgrade_settlers" || latest.code === "upgrade_citizens") {
      sound.playUpgrade();
    } else if (latest.severity === "danger" || latest.severity === "warning") {
      sound.playAlert(latest.severity === "danger");
    } else {
      sound.playAlert(false);
    }
  }

  if (autosaveCounter >= 60) {
    autosaveCounter = 0;
    saveToBrowserStorage(state);
  }

  renderer.render(
    state,
    camera,
    {
      selectedTool,
      previewPos,
      selectedBuildingId,
    },
    nowMs,
  );

  refreshHud();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);

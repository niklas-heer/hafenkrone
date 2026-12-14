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
import { type Camera, gridToWorld, IsoRenderer, screenToGrid } from "./render/isoRenderer.ts";
import { HudController, type ModalKind } from "./ui/hud.ts";

const canvas = document.getElementById("game-canvas") as HTMLCanvasElement | null;
const hudRoot = document.getElementById("hud-root");
if (!canvas || !hudRoot) {
  throw new Error("Missing #game-canvas or #hud-root");
}

const sound = new SoundEngine();
const renderer = new IsoRenderer(canvas);

let state: GameState = loadFromBrowserStorage() ?? createInitialState(1492);
let selectedTool: BuildingType | "demolish" | null = null;
let previewPos: GridPos | null = null;
let selectedBuildingId: number | null = null;
let activeModal: ModalKind = null;
let transientMessage: string | null = null;
let transientTimer: number | null = null;
let lastSeenNoticeId = state.notices[0]?.id ?? 0;

const camera: Camera = { x: 0, y: 0, zoom: 1.05 };
let cameraTarget: { x: number; y: number } | null = null;

function centerOnGrid(pos: GridPos, smooth = false): void {
  const world = gridToWorld(pos.x, pos.y);
  if (smooth) {
    cameraTarget = { x: world.x, y: world.y };
  } else {
    camera.x = world.x;
    camera.y = world.y;
    cameraTarget = null;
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
        // Keep tool active for convenient multi-placement, clear preview square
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
    camera.zoom = clampZoom(camera.zoom * factor);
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

function clampZoom(z: number): number {
  return Math.max(0.55, Math.min(2.15, z));
}

// --- Pointer & Multi-Touch Camera + Tap Controls ---

const activePointers = new Map<number, { x: number; y: number }>();
let dragStartScreen: { x: number; y: number } | null = null;
let dragStartCamera: { x: number; y: number } | null = null;
let pointerMoved = false;
let pinchStartDist = 0;
let pinchStartZoom = 1;

canvas.addEventListener("pointerdown", (ev) => {
  sound.unlock();
  canvas.setPointerCapture(ev.pointerId);
  activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  cameraTarget = null;

  if (activePointers.size === 1) {
    dragStartScreen = { x: ev.clientX, y: ev.clientY };
    dragStartCamera = { x: camera.x, y: camera.y };
    pointerMoved = false;
  } else if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    pinchStartDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
    pinchStartZoom = camera.zoom;
    pointerMoved = true;
  }
});

canvas.addEventListener("pointermove", (ev) => {
  if (!activePointers.has(ev.pointerId)) return;
  activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

  if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
    if (pinchStartDist > 10) {
      camera.zoom = clampZoom(pinchStartZoom * (dist / pinchStartDist));
    }
    return;
  }

  if (activePointers.size === 1 && dragStartScreen && dragStartCamera) {
    const dx = ev.clientX - dragStartScreen.x;
    const dy = ev.clientY - dragStartScreen.y;
    if (Math.hypot(dx, dy) > 9) {
      pointerMoved = true;
    }
    if (pointerMoved) {
      camera.x = dragStartCamera.x - dx / camera.zoom;
      camera.y = dragStartCamera.y - dy / camera.zoom;
    }
  }
});

canvas.addEventListener("pointerup", (ev) => {
  const wasSingleTap = activePointers.size === 1 && !pointerMoved;
  activePointers.delete(ev.pointerId);
  if (activePointers.size === 0) {
    dragStartScreen = null;
    dragStartCamera = null;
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
    const factor = ev.deltaY < 0 ? 1.1 : 0.91;
    camera.zoom = clampZoom(camera.zoom * factor);
  },
  { passive: false },
);

function handleMapTap(clientX: number, clientY: number): void {
  const rect = canvas!.getBoundingClientRect();
  const grid = screenToGrid(
    clientX - rect.left,
    clientY - rect.top,
    rect.width,
    rect.height,
    camera,
  );

  // Check if player tapped the docked trader ship
  if (
    !selectedTool &&
    state.trader.phase === "docked" &&
    Math.hypot(grid.x - state.trader.x, grid.y - state.trader.y) <= 2.2
  ) {
    sound.playTap();
    activeModal = "trader";
    refreshHud();
    return;
  }

  if (selectedTool === "road") {
    // Roads place smoothly on a single tap for comfortable street building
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
    // Tap once to preview, tap the exact same tile again to confirm immediately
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

  // Inspection mode
  const b = getBuildingAt(state, grid.x, grid.y);
  if (b) {
    sound.playTap();
    selectedBuildingId = selectedBuildingId === b.id ? null : b.id;
  } else {
    selectedBuildingId = null;
  }
  refreshHud();
}

// --- Main Resize, Autosave & Game Loop ---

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

let lastFrameMs = performance.now();
let simAccumulator = 0;
let autosaveCounter = 0;

function loop(nowMs: number): void {
  const dt = Math.min(100, nowMs - lastFrameMs);
  lastFrameMs = nowMs;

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

  // Trigger audio cues for newly arrived notices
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

  // Periodic background autosave (~every 15 seconds of simulated time)
  if (autosaveCounter >= 60) {
    autosaveCounter = 0;
    saveToBrowserStorage(state);
  }

  // Smooth camera focus interpolation
  if (cameraTarget) {
    camera.x += (cameraTarget.x - camera.x) * 0.14;
    camera.y += (cameraTarget.y - camera.y) * 0.14;
    if (Math.hypot(cameraTarget.x - camera.x, cameraTarget.y - camera.y) < 1.5) {
      cameraTarget = null;
    }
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

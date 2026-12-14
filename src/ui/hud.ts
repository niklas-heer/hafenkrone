import {
  ALL_GOODS,
  BUILD_MENU_ORDER,
  BUILDING_DEFS,
  EMERGENCY_EXTINGUISH_COST,
  TIER_CONFIGS,
  TRADER_PRICES,
} from "../engine/buildings.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  isCoveredBy,
  isCoveredByMarketOrKontor,
} from "../engine/simulation.ts";
import type { BuildingType, GameState, GoodType, GridPos, TaxLevel } from "../engine/types.ts";
import { DE, formatNotice } from "../i18n/de.ts";

export type ModalKind = "trader" | "menu" | null;

export interface HudCallbacks {
  onSelectTool: (tool: BuildingType | "demolish" | null) => void;
  onConfirmPlacement: () => void;
  onCancelPlacement: () => void;
  onSetSpeed: (speed: 0 | 1 | 2 | 3) => void;
  onToggleSound: () => void;
  onOpenModal: (modal: ModalKind) => void;
  onFocusPos: (pos: GridPos) => void;
  onZoomDelta: (factor: number) => void;
  onRotateDelta: (radians: number) => void;
  onToggleCloseup: () => void;
  onCenterKontor: () => void;
  onCloseInspector: () => void;
  onTogglePauseBuilding: (buildingId: number) => void;
  onExtinguishFire: (buildingId: number) => void;
  onDemolishBuilding: (x: number, y: number) => void;
  onSetTaxLevel: (level: TaxLevel) => void;
  onTrade: (action: "buy" | "sell", good: GoodType, amount: number) => void;
  onSaveNow: () => void;
  onExportSave: () => void;
  onImportSave: (json: string) => void;
  onNewIsland: () => void;
}

export interface HudViewState {
  state: GameState;
  selectedTool: BuildingType | "demolish" | null;
  previewPos: GridPos | null;
  selectedBuildingId: number | null;
  soundEnabled: boolean;
  activeModal: ModalKind;
  transientMessage: string | null;
}

const BUILDING_ICONS: Record<BuildingType, string> = {
  kontor: "⚓",
  road: "🛤️",
  house: "🏠",
  woodcutter: "🪓",
  fishery: "🎣",
  sheep_farm: "🐑",
  weaver: "🧵",
  market: "⛺",
  chapel: "⛪",
  fire_station: "🚒",
  healer: "🌿",
};

export class HudController {
  private root: HTMLElement;
  private cb: HudCallbacks;
  private lastHtmlSignature = "";

  constructor(root: HTMLElement, cb: HudCallbacks) {
    this.root = root;
    this.cb = cb;
    this.root.addEventListener("click", (ev) => this.handleClick(ev));
  }

  public render(view: HudViewState): void {
    const { state, selectedTool, previewPos, selectedBuildingId, soundEnabled, activeModal } = view;
    const econ = computeEconomySummary(state);
    const latestNotice = state.notices[0];
    const selectedBuilding =
      selectedBuildingId !== null
        ? state.buildings.find((b) => b.id === selectedBuildingId)
        : undefined;

    // Lightweight signature check to avoid thrashing DOM at 60fps when nothing changed
    const sig = JSON.stringify({
      tick: Math.floor(state.tick / 2),
      gold: state.gold,
      goods: state.goods,
      speed: state.speed,
      tax: state.taxLevel,
      trader: state.trader.phase,
      traderStock: state.trader.stock,
      drought: state.droughtTicksRemaining > 0,
      notice: latestNotice?.id ?? 0,
      tool: selectedTool,
      preview: previewPos,
      sel: selectedBuilding
        ? [
            selectedBuilding.id,
            selectedBuilding.residents,
            selectedBuilding.tier,
            selectedBuilding.satisfaction,
            selectedBuilding.outputBuffer,
            selectedBuilding.onFire,
            selectedBuilding.sick,
            selectedBuilding.paused,
            Math.round(selectedBuilding.efficiency * 100),
          ]
        : null,
      sound: soundEnabled,
      modal: activeModal,
      msg: view.transientMessage,
      pop: econ.totalPopulation,
      net: econ.netPerCycle,
    });

    if (sig === this.lastHtmlSignature) return;
    this.lastHtmlSignature = sig;

    const balanceSign = econ.netPerCycle >= 0 ? "+" : "";
    const balanceClass = econ.netPerCycle >= 0 ? "balance-pos" : "balance-neg";

    const goodsHtml = ALL_GOODS.map(
      (g) =>
        `<span class="pill" title="${DE.goods[g]} (max. ${econ.storageCapacity})">${DE.goodIcons[g]} ${state.goods[g]}</span>`,
    ).join("");

    const traderBtnClass =
      state.trader.phase === "docked" ? "btn trader-ready" : "btn";

    const advisorHtml = view.transientMessage
      ? `<div class="hud-panel advisor-toast info"><span class="advisor-icon">ℹ️</span><div class="advisor-text">${escapeHtml(view.transientMessage)}</div></div>`
      : latestNotice
        ? `<div class="hud-panel advisor-toast ${latestNotice.severity}" data-action="focus-notice">
            <span class="advisor-icon">${noticeIcon(latestNotice.severity)}</span>
            <div class="advisor-text">${escapeHtml(formatNotice(latestNotice.code))}</div>
          </div>`
        : "";

    const confirmHtml = this.renderConfirmBar(state, selectedTool, previewPos);
    const inspectorHtml = selectedBuilding ? this.renderInspector(state, selectedBuilding) : "";
    const dockHtml = this.renderBuildDock(selectedTool);
    const modalHtml = activeModal ? this.renderModal(state, econ, activeModal) : "";

    this.root.innerHTML = `
      <div class="top-bar">
        <div class="hud-panel resource-strip">
          <button class="pill pill-btn" data-action="open-modal" data-modal="trader" title="Steuern & Händler öffnen">
            🪙 <strong>${state.gold}</strong>
            <span class="${balanceClass}">(${balanceSign}${econ.netPerCycle})</span>
          </button>
          <span class="pill" title="Pioniere: ${econ.populationByTier[1]} · Siedler: ${econ.populationByTier[2]} · Bürger: ${econ.populationByTier[3]}">
            👥 <strong>${econ.totalPopulation}</strong>
          </span>
          ${goodsHtml}
        </div>

        <div class="hud-panel top-controls">
          <button class="btn ${state.speed === 0 ? "active" : ""}" data-action="speed" data-speed="0" title="Pause">⏸</button>
          <button class="btn ${state.speed === 1 ? "active" : ""}" data-action="speed" data-speed="1" title="Normal">1×</button>
          <button class="btn ${state.speed === 2 ? "active" : ""}" data-action="speed" data-speed="2" title="Schnell">2×</button>
          <button class="btn ${state.speed === 3 ? "active" : ""}" data-action="speed" data-speed="3" title="Sehr schnell">3×</button>
          <button class="${traderBtnClass}" data-action="open-modal" data-modal="trader" title="${DE.traderPhases[state.trader.phase]}">
            ⛵ ${DE.ui.trader}
          </button>
          <button class="btn" data-action="toggle-sound" title="${soundEnabled ? DE.ui.soundOn : DE.ui.soundOff}">
            ${soundEnabled ? "🔊" : "🔇"}
          </button>
          <button class="btn" data-action="open-modal" data-modal="menu" title="${DE.ui.menu}">⚙️</button>
        </div>
      </div>

      <div class="mid-layer">
        ${advisorHtml}
        <div class="zoom-stack">
          <button class="btn" data-action="zoom" data-factor="0.78" title="Heranzoomen">＋</button>
          <button class="btn" data-action="zoom" data-factor="1.28" title="Herauszoomen">－</button>
          <button class="btn" data-action="rotate" data-delta="-0.7854" title="Kamera links drehen">↺</button>
          <button class="btn" data-action="rotate" data-delta="0.7854" title="Kamera rechts drehen">↻</button>
          <button class="btn" data-action="closeup" title="Nahaufnahme (Dorf & Bewohner)">👁️</button>
          <button class="btn" data-action="center-kontor" title="Zum Kontor">⚓</button>
        </div>
        ${inspectorHtml}
        ${confirmHtml}
      </div>

      <div class="hud-panel bottom-dock">
        ${dockHtml}
      </div>

      ${modalHtml}
    `;
  }

  private renderConfirmBar(
    state: GameState,
    tool: BuildingType | "demolish" | null,
    pos: GridPos | null,
  ): string {
    if (!tool) return "";

    if (!pos) {
      const label =
        tool === "demolish"
          ? "Tippe auf ein Gebäude zum Abreißen."
          : `${DE.buildings[tool].name}: Tippe auf ein Feld der Insel.`;
      return `
        <div class="hud-panel confirm-bar">
          <span class="confirm-msg">${escapeHtml(label)}</span>
          <button class="btn" data-action="cancel-placement">✕ ${DE.ui.cancel}</button>
        </div>
      `;
    }

    if (tool === "demolish") {
      const target = state.buildings.find((b) => b.x === pos.x && b.y === pos.y);
      const valid = target && target.type !== "kontor";
      return `
        <div class="hud-panel confirm-bar">
          <span class="confirm-msg ${valid ? "" : "error"}">
            ${valid ? `${DE.buildings[target.type].name} wirklich abreißen?` : "Dieses Feld kann nicht abgerissen werden."}
          </span>
          ${valid ? `<button class="btn btn-danger" data-action="confirm-placement">✓ ${DE.ui.demolish}</button>` : ""}
          <button class="btn" data-action="cancel-placement">✕ ${DE.ui.cancel}</button>
        </div>
      `;
    }

    const check = canPlaceBuilding(state, tool, pos.x, pos.y);
    const def = BUILDING_DEFS[tool];
    const costParts = [
      def.cost.gold > 0 ? `${def.cost.gold}🪙` : "",
      def.cost.wood > 0 ? `${def.cost.wood}🪵` : "",
      def.cost.tools > 0 ? `${def.cost.tools}🔨` : "",
    ]
      .filter(Boolean)
      .join(" ");

    return `
      <div class="hud-panel confirm-bar">
        <span class="confirm-msg ${check.ok ? "" : "error"}">
          ${check.ok ? `${DE.buildings[tool].name} (${costParts})` : escapeHtml(DE.placementErrors[check.reason])}
        </span>
        ${check.ok ? `<button class="btn btn-primary" data-action="confirm-placement">✓ ${DE.ui.buildConfirm}</button>` : ""}
        <button class="btn" data-action="cancel-placement">✕</button>
      </div>
    `;
  }

  private renderInspector(
    state: GameState,
    b: GameState["buildings"][number],
  ): string {
    const info = DE.buildings[b.type];
    const def = BUILDING_DEFS[b.type];

    let statsHtml = "";
    if (b.buildProgress < 100) {
      statsHtml = `
        <div class="inspector-stats">
          <div class="stat-box">Baufortschritt<strong>${Math.round(b.buildProgress)}%</strong></div>
          <div class="stat-box">Status<strong>Träger unterwegs</strong></div>
        </div>
      `;
    } else if (b.type === "house") {
      const cfg = TIER_CONFIGS[b.tier];
      const hasMarket = isCoveredByMarketOrKontor(state, b.x, b.y);
      const hasChapel = isCoveredBy(state, b.x, b.y, "chapel");
      const hasFire = isCoveredBy(state, b.x, b.y, "fire_station");
      const hasHealer = isCoveredBy(state, b.x, b.y, "healer");
      statsHtml = `
        <div class="inspector-stats">
          <div class="stat-box">Stufe<strong>${DE.tiers[b.tier]}</strong></div>
          <div class="stat-box">Bewohner<strong>${b.residents} / ${cfg.maxResidents}</strong></div>
          <div class="stat-box">Zufriedenheit<strong>${b.satisfaction}%</strong></div>
          <div class="stat-box">Versorgung<strong>${hasMarket ? "✓ Markt" : "✕ Markt"} · ${hasChapel ? "✓ Kapelle" : "○ Kapelle"}</strong></div>
          <div class="stat-box">Schutz<strong>${hasFire ? "✓ Feuerw." : "○ Feuerw."}</strong></div>
          <div class="stat-box">Gesundheit<strong>${b.sick ? "🤒 Krank" : hasHealer ? "✓ Medicus" : "Gesund"}</strong></div>
        </div>
      `;
    } else if (def.produces) {
      const inputBox = def.consumes
        ? `<div class="stat-box">Eingang (${DE.goods[def.consumes]})<strong>${DE.goodIcons[def.consumes]} ${b.inputBuffer} / 4</strong></div>`
        : `<div class="stat-box">Unterhalt<strong>${def.upkeep} Taler</strong></div>`;
      statsHtml = `
        <div class="inspector-stats">
          <div class="stat-box">Produziert<strong>${DE.goodIcons[def.produces]} ${DE.goods[def.produces]}</strong></div>
          <div class="stat-box">Auslastung<strong>${Math.round(b.efficiency * 100)}%</strong></div>
          <div class="stat-box">Bereit zur Abholung<strong>${b.outputBuffer} / ${def.maxOutputBuffer ?? 4}</strong></div>
          ${inputBox}
        </div>
      `;
    } else {
      statsHtml = `
        <div class="inspector-stats">
          <div class="stat-box">Unterhalt<strong>${def.upkeep} Taler</strong></div>
          ${def.serviceRadius ? `<div class="stat-box">Reichweite<strong>${def.serviceRadius} Felder</strong></div>` : ""}
        </div>
      `;
    }

    const actions: string[] = [];
    if (b.onFire) {
      actions.push(
        `<button class="btn btn-danger" data-action="extinguish" data-id="${b.id}">🔥 ${DE.ui.extinguish} (${EMERGENCY_EXTINGUISH_COST}🪙)</button>`,
      );
    }
    if (b.type !== "house" && b.type !== "road" && b.type !== "kontor") {
      actions.push(
        `<button class="btn" data-action="toggle-pause" data-id="${b.id}">${b.paused ? "▶ Weiter" : "⏸ Pausieren"}</button>`,
      );
    }
    if (b.type !== "kontor") {
      actions.push(
        `<button class="btn btn-danger" data-action="demolish-now" data-x="${b.x}" data-y="${b.y}">🗑️ ${DE.ui.demolish}</button>`,
      );
    }

    return `
      <div class="hud-panel inspector-card">
        <div class="inspector-header">
          <h3 class="inspector-title">${BUILDING_ICONS[b.type]} ${info.name}${b.onFire ? " 🔥" : ""}</h3>
          <button class="btn" data-action="close-inspector" style="min-height:34px;min-width:34px;padding:0 8px">✕</button>
        </div>
        <p class="inspector-desc">${info.desc}</p>
        ${statsHtml}
        <div class="inspector-actions">${actions.join("")}</div>
      </div>
    `;
  }

  private renderBuildDock(selectedTool: BuildingType | "demolish" | null): string {
    const items = BUILD_MENU_ORDER.map((type) => {
      const def = BUILDING_DEFS[type];
      const info = DE.buildings[type];
      const active = selectedTool === type ? "active" : "";
      const costSummary = [
        def.cost.gold > 0 ? `${def.cost.gold}🪙` : "",
        def.cost.wood > 0 ? `${def.cost.wood}🪵` : "",
        def.cost.tools > 0 ? `${def.cost.tools}🔨` : "",
      ]
        .filter(Boolean)
        .join(" ");

      const thumbSrc =
        type === "road"
          ? null
          : `/sprites/${type === "house" ? "house_1" : type}.webp`;
      const iconHtml = thumbSrc
        ? `<img class="build-item-thumb" src="${thumbSrc}" alt="" draggable="false" />`
        : `<span class="build-item-icon">${BUILDING_ICONS[type]}</span>`;

      return `
        <button class="build-item ${active}" data-action="select-tool" data-tool="${type}" title="${info.desc}">
          ${iconHtml}
          <span class="build-item-name">${info.short}</span>
          <span class="build-item-cost">${costSummary}</span>
        </button>
      `;
    }).join("");

    const demActive = selectedTool === "demolish" ? "active" : "";
    return `
      ${items}
      <button class="build-item demolish ${demActive}" data-action="select-tool" data-tool="demolish" title="Gebäude abreißen">
        <span class="build-item-icon">🗑️</span>
        <span class="build-item-name">${DE.ui.demolish}</span>
        <span class="build-item-cost">50% 🪵</span>
      </button>
    `;
  }

  private renderModal(
    state: GameState,
    econ: ReturnType<typeof computeEconomySummary>,
    modal: Exclude<ModalKind, null>,
  ): string {
    if (modal === "trader") {
      const docked = state.trader.phase === "docked";
      const rows = ALL_GOODS.map((good) => {
        const prices = TRADER_PRICES[good];
        const stock = state.trader.stock[good];
        return `
          <tr>
            <td>${DE.goodIcons[good]} <strong>${DE.goods[good]}</strong></td>
            <td>${state.goods[good]} / ${econ.storageCapacity}</td>
            <td>${docked ? stock : "–"}</td>
            <td>
              <div class="trade-actions">
                <button class="btn" style="min-height:36px;padding:0 10px" ${docked ? "" : "disabled"} data-action="trade" data-dir="buy" data-good="${good}">
                  +5 (${prices.buy * 5}🪙)
                </button>
                <button class="btn" style="min-height:36px;padding:0 10px" ${docked ? "" : "disabled"} data-action="trade" data-dir="sell" data-good="${good}">
                  -5 (+${prices.sell * 5}🪙)
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join("");

      return `
        <div class="modal-backdrop" data-action="close-modal-bg">
          <div class="hud-panel modal-card">
            <div class="modal-header">
              <h2>⛵ Steuern & Freier Händler</h2>
              <button class="btn" data-action="open-modal" data-modal="">✕</button>
            </div>

            <div>
              <strong>Steuersatz</strong> (Einnahmen: +${econ.taxIncomePerCycle} · Unterhalt: -${econ.upkeepPerCycle} · Bilanz: ${econ.netPerCycle >= 0 ? "+" : ""}${econ.netPerCycle} Taler)
              <div class="tax-row">
                <button class="btn ${state.taxLevel === "low" ? "active" : ""}" data-action="tax" data-level="low">😊 ${DE.taxes.low}</button>
                <button class="btn ${state.taxLevel === "normal" ? "active" : ""}" data-action="tax" data-level="normal">🙂 ${DE.taxes.normal}</button>
                <button class="btn ${state.taxLevel === "high" ? "active" : ""}" data-action="tax" data-level="high">😠 ${DE.taxes.high}</button>
              </div>
            </div>

            <div>
              <strong>Freier Händler:</strong> ${DE.traderPhases[state.trader.phase]}
              <table class="trade-table">
                <thead>
                  <tr>
                    <th>Ware</th>
                    <th>Dein Lager</th>
                    <th>Schiff</th>
                    <th style="text-align:right">Handel</th>
                  </tr>
                </thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    // Menu modal
    return `
      <div class="modal-backdrop" data-action="close-modal-bg">
        <div class="hud-panel modal-card">
          <div class="modal-header">
            <h2>⚓ Hafenkrone — Menü</h2>
            <button class="btn" data-action="open-modal" data-modal="">✕</button>
          </div>
          <div class="menu-list">
            <button class="btn btn-primary" data-action="save-now">💾 ${DE.ui.saveNow}</button>
            <button class="btn" data-action="export-save">📤 ${DE.ui.exportSave} (JSON)</button>
            <button class="btn" data-action="import-save">📥 ${DE.ui.importSave} (JSON)</button>
            <button class="btn btn-danger" data-action="new-island">🏝️ ${DE.ui.newIsland}</button>
          </div>
          <div style="margin-top:16px">
            <strong>${DE.ui.guideTitle}</strong>
            <ul class="guide-list">
              <li><strong>Steuerung:</strong> Mit einem Finger verschieben, mit zwei Fingern zoomen.</li>
              <li><strong>Bauen:</strong> Gebäude unten wählen, auf ein Feld tippen und mit „Bauen“ bestätigen.</li>
              <li><strong>Aufstieg:</strong> Pioniere brauchen Fisch und Marktzugang. Siedler wünschen zusätzlich Stoff (Schaffarm + Weberei) und eine Kapelle für den Aufstieg zu Bürgern.</li>
              <li><strong>Schutz:</strong> Feuerwache und Medicus schützen deine Viertel vor Bränden und Krankheit.</li>
              <li><strong>Werkzeug:</strong> Wenn Werkzeug knapp wird, kaufe beim freien Händler am Kontor nach.</li>
            </ul>
          </div>
        </div>
      </div>
    `;
  }

  private handleClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    const el = target.closest<HTMLElement>("[data-action]");
    if (!el) return;

    const action = el.dataset.action;
    if (action === "close-modal-bg") {
      if (target === el) this.cb.onOpenModal(null);
      return;
    }

    switch (action) {
      case "select-tool": {
        const tool = el.dataset.tool as BuildingType | "demolish";
        this.cb.onSelectTool(tool);
        break;
      }
      case "confirm-placement":
        this.cb.onConfirmPlacement();
        break;
      case "cancel-placement":
        this.cb.onCancelPlacement();
        break;
      case "speed": {
        const s = Number(el.dataset.speed) as 0 | 1 | 2 | 3;
        this.cb.onSetSpeed(s);
        break;
      }
      case "toggle-sound":
        this.cb.onToggleSound();
        break;
      case "open-modal": {
        const m = el.dataset.modal;
        this.cb.onOpenModal(m === "trader" || m === "menu" ? m : null);
        break;
      }
      case "focus-notice": {
        const latest = this.currentNoticeFocus;
        if (latest) this.cb.onFocusPos(latest);
        break;
      }
      case "zoom":
        this.cb.onZoomDelta(Number(el.dataset.factor) || 1);
        break;
      case "rotate":
        this.cb.onRotateDelta(Number(el.dataset.delta) || 0);
        break;
      case "closeup":
        this.cb.onToggleCloseup();
        break;
      case "center-kontor":
        this.cb.onCenterKontor();
        break;
      case "close-inspector":
        this.cb.onCloseInspector();
        break;
      case "toggle-pause":
        this.cb.onTogglePauseBuilding(Number(el.dataset.id));
        break;
      case "extinguish":
        this.cb.onExtinguishFire(Number(el.dataset.id));
        break;
      case "demolish-now":
        this.cb.onDemolishBuilding(Number(el.dataset.x), Number(el.dataset.y));
        break;
      case "tax":
        this.cb.onSetTaxLevel(el.dataset.level as TaxLevel);
        break;
      case "trade":
        this.cb.onTrade(
          el.dataset.dir as "buy" | "sell",
          el.dataset.good as GoodType,
          5,
        );
        break;
      case "save-now":
        this.cb.onSaveNow();
        break;
      case "export-save":
        this.cb.onExportSave();
        break;
      case "import-save":
        this.triggerImportFile();
        break;
      case "new-island":
        if (window.confirm("Wirklich eine neue Insel beginnen? Der aktuelle Spielstand wird ersetzt.")) {
          this.cb.onNewIsland();
        }
        break;
    }
  }

  public currentNoticeFocus: GridPos | null = null;

  private triggerImportFile(): void {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const text = await file.text();
      this.cb.onImportSave(text);
    };
    input.click();
  }
}

function noticeIcon(severity: string): string {
  switch (severity) {
    case "success":
      return "✨";
    case "warning":
      return "⚠️";
    case "danger":
      return "🔥";
    default:
      return "🧭";
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

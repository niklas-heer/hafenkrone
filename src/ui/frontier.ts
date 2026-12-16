/**
 * Illustrated Free-Island (Frontier) generator modal: live nautical chart preview
 * derived from the real `encodeFrontierSeed(settings)` terrain, shape vignettes,
 * comparative size controls, seed number entry/reroll, and clear save-slot notice.
 */
import {
  encodeFrontierSeed,
  FRONTIER_SHAPES as SHAPES,
  FRONTIER_SIZES as SIZES,
  FRONTIER_NUMBER_MAX as MAX_FRONTIER_NUMBER,
  type FrontierSettings
} from "../engine/frontiers.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import {
  FRONTIER_DE,
  FRONTIER_SHAPES,
  FRONTIER_SIZES,
  type FrontierShape,
  type FrontierSize,
} from "../i18n/frontier.ts";
import { getIslandChartMetrics, renderIslandChart } from "./atlasChart.ts";
import { escapeHtml } from "./format.ts";
import { icon } from "./icons.ts";

const MIN_FRONTIER_NUMBER = 1;

function sanitizeNumber(value: number): number {
  if (!Number.isFinite(value)) return MIN_FRONTIER_NUMBER;
  return Math.max(MIN_FRONTIER_NUMBER, Math.min(MAX_FRONTIER_NUMBER, Math.round(value)));
}

/** Original engraved cartographic vignette illustrating each frontier coastal shape. */
function renderShapeVignette(shape: FrontierShape): string {
  const art: Record<FrontierShape, string> = {
    fjord: `
      <path d="M9 11 C15 6 26 5 35 7 C46 5 55 8 56 17 C57 26 53 35 45 36 C39 36 37 29 36 22 C35 16 32 13 30 16 C28 21 27 33 20 35 C12 37 7 29 8 20 Z"
        fill="#97beb9" fill-opacity="0.55" stroke="#265f69" stroke-width="0.7" stroke-dasharray="2 1.6"/>
      <path d="M12 13 C18 8 27 8 34 9 C43 8 51 11 52 18 C53 25 49 32 43 32 C39 32 38 25 37 19 C36 13 30 12 28 17 C26 23 25 31 19 32 C13 33 10 26 11 19 Z"
        fill="#ebd9af" stroke="#4d3720" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M15 14 C20 10 27 10 34 11 C41 10 48 13 49 18 C49 23 47 28 43 29 C40 29 39 23 38 17 C37 12 29 11 26 17 C24 23 23 28 18 29 C14 29 13 24 14 19 Z"
        fill="#c1cc95"/>
      <path d="M18 15 L16 19 L20 19 Z M23 13 L21 17 L25 17 Z M43 14 L41 18 L45 18 Z M46 19 L44 23 L48 23 Z"
        fill="#4f6c43" fill-opacity="0.82"/>`,
    delta: `
      <path d="M10 11 C19 6 45 6 54 12 C57 18 55 30 48 35 C38 38 24 38 14 34 C8 29 7 18 10 11 Z"
        fill="#97beb9" fill-opacity="0.52" stroke="#265f69" stroke-width="0.7" stroke-dasharray="2 1.6"/>
      <path d="M14 12 C22 8 42 8 50 12 C51 16 47 19 42 19 C36 19 33 15 30 16 C27 17 24 20 18 19 C13 18 12 15 14 12 Z"
        fill="#ebd9af" stroke="#4d3720" stroke-width="1.15" stroke-linejoin="round"/>
      <path d="M13 23 C17 21 24 22 25 27 C26 31 21 34 16 33 C11 32 10 26 13 23 Z"
        fill="#ebd9af" stroke="#4d3720" stroke-width="1.15" stroke-linejoin="round"/>
      <path d="M29 22 C33 20 38 22 39 27 C39 32 34 35 30 33 C26 32 26 25 29 22 Z"
        fill="#ebd9af" stroke="#4d3720" stroke-width="1.15" stroke-linejoin="round"/>
      <path d="M43 22 C47 21 52 24 51 29 C50 33 45 35 42 32 C40 29 40 24 43 22 Z"
        fill="#ebd9af" stroke="#4d3720" stroke-width="1.15" stroke-linejoin="round"/>
      <path d="M17 13 C23 10 41 10 47 13 C47 15 44 17 40 17 C35 17 33 14 30 15 C27 15 24 18 19 17 Z" fill="#c1cc95"/>
      <ellipse cx="18" cy="28" rx="4.5" ry="3.2" fill="#c1cc95"/>
      <ellipse cx="33" cy="28" rx="3.8" ry="3.6" fill="#c1cc95"/>
      <ellipse cx="46" cy="28" rx="3.5" ry="3.2" fill="#c1cc95"/>
      <path d="M26 11 L24 15 L28 15 Z M38 11 L36 15 L40 15 Z" fill="#4f6c43" fill-opacity="0.8"/>`,
    lagoon: `
      <ellipse cx="32" cy="22" rx="24" ry="16.5"
        fill="#97beb9" fill-opacity="0.52" stroke="#265f69" stroke-width="0.7" stroke-dasharray="2 1.6"/>
      <path d="M26 34 C14 33 9 25 11 17 C13 9 23 6 33 6 C44 6 53 11 54 19 C55 27 48 33 38 34 L37 29 C44 28 48 24 47 19 C46 14 40 11 32 11 C24 11 18 14 17 20 C16 25 20 28 27 29 Z"
        fill="#ebd9af" stroke="#4d3720" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M25 32 C16 30 12 24 14 18 C16 11 24 8 33 8 C42 8 50 12 51 19 C51 25 46 30 39 32 L38 29 C44 27 48 23 47 19 C46 14 40 11 32 11 C24 11 18 14 17 20 C16 24 20 28 26 29 Z"
        fill="#c1cc95"/>
      <ellipse cx="32" cy="21" rx="11.5" ry="6.5" fill="#97beb9" fill-opacity="0.7"/>
      <path d="M28 21 q2 -1.4 4 0 t4 0" fill="none" stroke="#245f69" stroke-width="0.9" stroke-linecap="round" stroke-opacity="0.55"/>
      <path d="M21 11 L19 15 L23 15 Z M44 12 L42 16 L46 16 Z" fill="#4f6c43" fill-opacity="0.8"/>`,
    lake: `
      <path d="M11 22 C11 11 20 6 33 6 C45 6 54 12 54 22 C54 32 45 38 32 38 C19 38 11 32 11 22 Z"
        fill="#97beb9" fill-opacity="0.52" stroke="#265f69" stroke-width="0.7" stroke-dasharray="2 1.6"/>
      <path d="M14 22 C14 13 22 8 32 8 C43 8 51 13 51 22 C51 30 43 35 32 35 C21 35 14 30 14 22 Z"
        fill="#ebd9af" stroke="#4d3720" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M17 22 C17 15 24 11 32 11 C41 11 48 15 48 22 C48 28 41 33 32 33 C23 33 17 28 17 22 Z"
        fill="#c1cc95"/>
      <path d="M22 22q3 -5 7 -3t-1 6q-5 2-6-3Z M32 15q10-2 8 3t-8-3Z M34 25q6-5 7 0t-7 0Z"
        fill="#8cb8b6" stroke="#265f69" stroke-width="0.9"/>
      <path d="M21 15 L19 19 L23 19 Z M44 15 L42 19 L46 19 Z M45 25 L43 29 L47 29 Z M20 26 L18 30 L22 30 Z"
        fill="#4f6c43" fill-opacity="0.8"/>`,
    cape: `
      <path d="M8 13 C10 6 17 4 21 8 C24 4 31 3 34 7 C38 3 46 3 49 8 C54 6 59 11 56 17 C60 22 57 30 51 31 C48 37 40 39 32 38 C23 39 15 37 12 31 C6 29 4 20 8 13 Z"
        fill="#97beb9" fill-opacity="0.52" stroke="#265f69" stroke-width="0.7" stroke-dasharray="2 1.6"/>
      <path d="M11 14 C12 8 18 7 20 11 C22 14 24 13 24 10 C25 6 31 6 33 10 C34 13 37 13 38 10 C40 6 46 6 47 10 C48 13 50 13 51 11 C54 10 57 14 54 18 C52 21 53 22 55 24 C57 28 52 31 48 30 C45 34 39 35 32 35 C25 35 18 34 15 30 C9 29 8 24 12 21 C14 19 13 18 11 17 Z"
        fill="#ebd9af" stroke="#4d3720" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M14 15 C15 11 18 11 19 13 C21 16 25 16 26 12 C27 9 30 9 31 12 C33 16 38 16 40 12 C41 9 45 9 45 12 C46 15 50 16 51 14 C53 14 54 16 52 19 C50 21 51 24 52 26 C52 28 49 28 46 28 C43 31 38 32 32 32 C26 32 20 31 18 28 C13 27 12 24 15 22 C17 20 16 17 14 15 Z"
        fill="#c1cc95"/>
      <path d="M22 23 q5 -3 10 0 t10 0" fill="none" stroke="#7d8952" stroke-width="0.8" stroke-linecap="round" stroke-opacity="0.7"/>
      <path d="M23 28 q4 -2.4 8 0 t8 0" fill="none" stroke="#7d8952" stroke-width="0.8" stroke-linecap="round" stroke-opacity="0.6"/>
      <path d="M15 12 L13 16 L17 16 Z M44 9 L42 13 L46 13 Z M52 17 L50 21 L54 21 Z" fill="#4f6c43" fill-opacity="0.82"/>`,
  };

  return `<svg class="frontier-shape-svg" viewBox="0 0 64 44" aria-hidden="true" focusable="false">
    <rect x="0.75" y="0.75" width="62.5" height="42.5" rx="6" fill="#d6e5e0" stroke="#a87b32" stroke-width="1" stroke-opacity="0.65"/>
    ${art[shape]}
  </svg>`;
}

/** Largest selectable map edge; every emblem is drawn to this common scale. */
const EMBLEM_MAX_SIZE = Math.max(...SIZES);
const ATLAS_SIZE = 48;

/**
 * True-to-scale miniature: the solid square is the chosen map, the dashed square a
 * 48 × 48 Seeatlas island, both measured against the largest frontier size.
 */
function renderSizeEmblem(size: FrontierSize): string {
  const unit = 32 / EMBLEM_MAX_SIZE;
  const span = size * unit;
  const offset = (36 - span) / 2;
  const atlasSpan = ATLAS_SIZE * unit;
  const atlasOffset = (36 - atlasSpan) / 2;
  return `<svg class="frontier-size-svg" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
    <rect x="${offset}" y="${offset}" width="${span}" height="${span}" rx="3.5" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.6"/>
    <rect x="${atlasOffset}" y="${atlasOffset}" width="${atlasSpan}" height="${atlasSpan}" rx="2" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 1.8" stroke-opacity="0.58"/>
  </svg>`;
}

/** Crisp nautical die icon matching the 24×24 line-art icon set. */
function diceIcon(): string {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <rect x="4" y="4" width="16" height="16" rx="3.2"/>
    <circle cx="8.8" cy="8.8" r="1" fill="currentColor" stroke="none"/>
    <circle cx="15.2" cy="8.8" r="1" fill="currentColor" stroke="none"/>
    <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>
    <circle cx="8.8" cy="15.2" r="1" fill="currentColor" stroke="none"/>
    <circle cx="15.2" cy="15.2" r="1" fill="currentColor" stroke="none"/>
  </svg>`;
}

function backArrowIcon(): string {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path d="M19.5 12h-14M10.5 7l-5 5 5 5"/>
  </svg>`;
}

function renderShapePicker(activeShape: FrontierShape): string {
  const buttons = SHAPES.map((shape) => {
    const copy = FRONTIER_SHAPES[shape];
    const active = shape === activeShape;
    return `
      <button type="button"
        class="frontier-shape-card ${active ? "is-active" : ""}"
        data-action="frontier-shape"
        data-shape="${shape}"
        aria-pressed="${active}">
        <span class="frontier-shape-art">${renderShapeVignette(shape)}</span>
        <span class="frontier-shape-copy">
          <span class="frontier-shape-name">${escapeHtml(copy.name)}</span>
          <span class="frontier-shape-tag">${escapeHtml(copy.tagline)}</span>
        </span>
        ${active ? `<span class="frontier-selected-mark" aria-hidden="true">${icon("check", "frontier-xs-icon")}</span>` : ""}
      </button>`;
  }).join("");

  return `
    <section class="frontier-group" aria-labelledby="frontier-shape-heading">
      <h3 id="frontier-shape-heading" class="frontier-group-title">${escapeHtml(FRONTIER_DE.shapeHeading)}</h3>
      <div class="frontier-shape-grid">${buttons}</div>
    </section>`;
}

function renderSizePicker(activeSize: FrontierSize): string {
  const buttons = SIZES.map((size) => {
    const copy = FRONTIER_SIZES[size];
    const active = size === activeSize;
    return `
      <button type="button"
        class="frontier-size-card ${active ? "is-active" : ""}"
        data-action="frontier-size"
        data-size="${size}"
        aria-pressed="${active}"
        title="${escapeHtml(copy.span)}">
        <span class="frontier-size-top">
          ${renderSizeEmblem(size)}
          <span class="frontier-size-head">
            <strong class="frontier-size-dims num">${escapeHtml(copy.dimensions)}</strong>
            <span class="frontier-size-name">${escapeHtml(copy.label)}</span>
          </span>
          <span class="frontier-size-badge num">${escapeHtml(copy.areaBadge)}</span>
        </span>
        <span class="frontier-size-desc">${escapeHtml(copy.description)}</span>
      </button>`;
  }).join("");

  return `
    <section class="frontier-group" aria-labelledby="frontier-size-heading">
      <h3 id="frontier-size-heading" class="frontier-group-title">${escapeHtml(FRONTIER_DE.sizeHeading)}</h3>
      <p class="frontier-group-hint">${escapeHtml(FRONTIER_DE.sizeHint)}</p>
      <div class="frontier-size-grid">${buttons}</div>
    </section>`;
}

function renderNumberControls(number: number): string {
  return `
    <section class="frontier-group" aria-labelledby="frontier-number-heading">
      <div class="frontier-group-head">
        <h3 id="frontier-number-heading" class="frontier-group-title">${escapeHtml(FRONTIER_DE.numberHeading)}</h3>
        <span class="frontier-range-tag num">1–${formatNumber(MAX_FRONTIER_NUMBER)}</span>
      </div>
      <p class="frontier-group-hint">${escapeHtml(FRONTIER_DE.numberHint)}</p>
      <div class="frontier-seed-row">
        <div class="frontier-input-wrap">
          <span class="frontier-input-prefix" aria-hidden="true">#</span>
          <input
            id="frontier-number"
            class="frontier-number-input num"
            type="number" required
            inputmode="numeric"
            min="${MIN_FRONTIER_NUMBER}"
            max="${MAX_FRONTIER_NUMBER}"
            step="1"
            value="${number}"
            aria-label="${escapeHtml(FRONTIER_DE.numberInputLabel)}"
          />
        </div>
        <div class="frontier-seed-actions">
          <button type="button" class="btn frontier-apply-btn" data-action="frontier-apply">
            ${icon("check")}<span>${escapeHtml(FRONTIER_DE.applyNumber)}</span>
          </button>
          <button type="button" class="btn frontier-reroll-btn" data-action="frontier-reroll">
            ${diceIcon()}<span>${escapeHtml(FRONTIER_DE.reroll)}</span>
          </button>
        </div>
      </div>
    </section>`;
}

function renderSlotNotice(): string {
  return `
    <aside class="frontier-slot-notice" aria-label="${escapeHtml(FRONTIER_DE.slotNoticeTitle)}">
      <span class="frontier-slot-icon">${icon("shield")}</span>
      <div class="frontier-slot-copy">
        <strong>${escapeHtml(FRONTIER_DE.slotNoticeTitle)}</strong>
        <p>${escapeHtml(FRONTIER_DE.slotNoticeBody)}</p>
      </div>
    </aside>`;
}

/** Renders the complete illustrated Free-Island generator modal HTML. */
export function renderFrontier(settings: FrontierSettings): string {
  const number = sanitizeNumber(settings.number);
  const normalized: FrontierSettings = {
    size: settings.size,
    shape: settings.shape,
    number,
  };
  const seed = encodeFrontierSeed(normalized);
  const shapeCopy = FRONTIER_SHAPES[normalized.shape];
  const sizeCopy = FRONTIER_SIZES[normalized.size];

  const chartSvg = renderIslandChart(seed, {
    lit: false,
    locked: false,
    current: true,
    alt: FRONTIER_DE.chartAlt(shapeCopy.name, normalized.size, number),
    className: "frontier-chart-svg",
  });
  const metrics = getIslandChartMetrics(seed);

  return `
    <div class="modal-backdrop" data-action="close-modal-bg">
      <div class="modal modal-frontier" role="dialog" aria-modal="true" aria-labelledby="modal-title-frontier">
        <header class="modal-head frontier-head">
          <span class="modal-emblem">${icon("compass")}</span>
          <div class="frontier-head-title">
            <h2 id="modal-title-frontier">${escapeHtml(FRONTIER_DE.title)}</h2>
            <span class="frontier-head-sub">${escapeHtml(FRONTIER_DE.subtitle)}</span>
          </div>
          <button type="button" class="icon-btn icon-btn-light" data-action="open-modal" data-modal="" title="${escapeHtml(DE.ui.close)}" aria-label="${escapeHtml(DE.ui.close)}">${icon("close")}</button>
        </header>
        <div class="modal-body frontier-body" data-scroll-key="modal-frontier">
          <div class="frontier-studio">
            <section class="frontier-stage" aria-label="${escapeHtml(FRONTIER_DE.previewLabel)}">
              <div class="frontier-chart-card">
                <div class="frontier-chart-frame">
                  ${chartSvg}
                  <div class="frontier-chart-badges">
                    <span class="frontier-pill frontier-pill-shape">
                      ${icon("island", "frontier-xs-icon")}<span>${escapeHtml(shapeCopy.name)}</span>
                    </span>
                    <span class="frontier-pill frontier-pill-code num">
                      <span>${escapeHtml(sizeCopy.dimensions)}</span>
                      <span class="frontier-pill-sep" aria-hidden="true">·</span>
                      <span>${escapeHtml(FRONTIER_DE.numberBadge(number))}</span>
                    </span>
                  </div>
                </div>
                <div class="frontier-chart-dossier">
                  <div class="frontier-dossier-head">
                    <div>
                      <span class="eyebrow">${escapeHtml(shapeCopy.character)}</span>
                      <h3 class="frontier-dossier-title">${escapeHtml(shapeCopy.name)} · <span class="num">${escapeHtml(sizeCopy.label)}</span></h3>
                    </div>
                  </div>
                  <p class="frontier-dossier-desc">${escapeHtml(shapeCopy.description)}</p>
                  <p class="frontier-chart-caption">${icon("anchor", "frontier-xs-icon")}<span>${escapeHtml(FRONTIER_DE.previewCaption)}</span></p>
                  <dl class="frontier-survey" aria-label="${escapeHtml(FRONTIER_DE.survey.regionLabel)}">
                    <div class="frontier-stat">
                      <dt>${escapeHtml(FRONTIER_DE.survey.sizeLabel)}</dt>
                      <dd class="num">${escapeHtml(FRONTIER_DE.survey.dimensionsValue(metrics.width, metrics.height))}</dd>
                    </div>
                    <div class="frontier-stat">
                      <dt>${escapeHtml(FRONTIER_DE.survey.landLabel)}</dt>
                      <dd class="num">${escapeHtml(FRONTIER_DE.survey.tilesValue(metrics.landTiles))}</dd>
                    </div>
                    <div class="frontier-stat">
                      <dt>${escapeHtml(FRONTIER_DE.survey.forestLabel)}</dt>
                      <dd class="num">${escapeHtml(FRONTIER_DE.survey.percentValue(metrics.forestPct))}</dd>
                    </div>
                    <div class="frontier-stat">
                      <dt>${escapeHtml(FRONTIER_DE.survey.coastLabel)}</dt>
                      <dd class="num">${escapeHtml(FRONTIER_DE.survey.tilesValue(metrics.coastTiles))}</dd>
                    </div>
                  </dl>
                </div>
              </div>
              ${renderSlotNotice()}
            </section>
            <div class="frontier-controls">
              ${renderShapePicker(normalized.shape)}
              ${renderSizePicker(normalized.size)}
              ${renderNumberControls(number)}
            </div>
          </div>
        </div>
        <footer class="modal-foot frontier-foot">
          <button type="button" class="btn btn-ghost frontier-back-btn" data-action="open-modal" data-modal="menu">
            ${backArrowIcon()}<span>${escapeHtml(FRONTIER_DE.backToMenu)}</span>
          </button>
          <div class="frontier-foot-right">
            <span class="modal-paused">${icon("pause")}${escapeHtml(DE.trade.pausedNote)}</span>
            <button type="button" class="btn btn-teal frontier-proceed-btn" data-action="new-island" title="${escapeHtml(FRONTIER_DE.proceedHint)}">
              ${icon("ship")}<span>${escapeHtml(FRONTIER_DE.proceed)}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>`;
}

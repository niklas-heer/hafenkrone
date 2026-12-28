import { languageOffer, languagePicker } from "./language.ts";
import { newsLink } from "./releases.ts";
import { recordingLink } from "./recording.ts";
/**
 * Title / start screen overlay rendered inside `[data-region="modal"]`.
 * Sits over the live 3D harbor with the Kontor framed to the right; keeps the
 * scenery open and unobstructed while presenting a compact dark-teal & brass
 * navigation cabinet with warm parchment selections on the left.
 */
import { missionIndex } from "../engine/destinations.ts";
import { frontierSettings } from "../engine/frontiers.ts";
import { computeEconomySummary } from "../engine/simulation.ts";
import type { GameState } from "../engine/types.ts";
import { ISLANDS } from "../engine/voyages.ts";
import { ACCOUNT } from "../i18n/account.ts";
import { islandName } from "../i18n/atlas.ts";
import { C } from "../i18n/campaign.ts";
import { FRONTIER_SHAPES } from "../i18n/frontier.ts";
import { TITLE } from "../i18n/title.ts";
import { ENTRANCE } from "../i18n/entrance.ts";
import { productionGame } from "../metrics.ts";
import { stopReasons } from "../site-events.ts";
import { escapeHtml } from "./format.ts";
import { icon, type IconName } from "./icons.ts";

import { TOWN } from "../i18n/town.ts";
type TitleActionId = "continue" | "tutorial" | "new" | "saves" | "account" | "audio";

interface NavEntry {
  readonly id: Exclude<TitleActionId, "account" | "audio">;
  readonly label: string;
  readonly symbol: IconName;
  readonly primary: boolean;
}

/** Resolves the localised name for the active island seed. */
function currentIslandTitle(seed: number): string {
  const mission = missionIndex(seed);
  if (mission !== null) return C.name(mission);
  const frontier = frontierSettings(seed);
  if (frontier) return FRONTIER_SHAPES[frontier.shape].name;
  if (ISLANDS.some((island) => island.seed === seed)) return islandName(seed);
  return ACCOUNT.extra;
}

/** Original hand-drawn maritime harbour-crown crest (unique `hk-title-*` gradient IDs). */
function renderCrestArtwork(): string {
  return `<svg class="title-crest" viewBox="0 0 184 98" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="hk-title-gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fff4cc" />
        <stop offset="46%" stop-color="#e8c77d" />
        <stop offset="100%" stop-color="#b5812e" />
      </linearGradient>
      <linearGradient id="hk-title-gold-deep" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#d6ae62" />
        <stop offset="100%" stop-color="#8b6120" />
      </linearGradient>
      <linearGradient id="hk-title-sea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1f5864" />
        <stop offset="65%" stop-color="#0f343c" />
        <stop offset="100%" stop-color="#081e24" />
      </linearGradient>
      <radialGradient id="hk-title-glow" cx="50%" cy="46%" r="50%">
        <stop offset="0%" stop-color="#fff3bd" stop-opacity="0.72" />
        <stop offset="55%" stop-color="#e8c77d" stop-opacity="0.24" />
        <stop offset="100%" stop-color="#e8c77d" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- Subtle sunlit compass rays & coastal seabirds -->
    <g class="title-crest-rays" stroke="#f6e4b8" stroke-linecap="round" opacity="0.48">
      <line x1="92" y1="3" x2="92" y2="8" stroke-width="1.3" />
      <line x1="56" y1="14" x2="61" y2="18" stroke-width="1.1" />
      <line x1="128" y1="14" x2="123" y2="18" stroke-width="1.1" />
      <line x1="39" y1="44" x2="49" y2="47" stroke-width="1" />
      <line x1="145" y1="44" x2="135" y2="47" stroke-width="1" />
    </g>
    <g fill="none" stroke="#f6e4b8" stroke-width="1.35" stroke-linecap="round" opacity="0.78">
      <path d="M27 29q4-3.5 8 0q4-3.5 8 0" />
      <path d="M141 27q3.5-3 7 0q3.5-3 7 0" />
      <path d="M40 20q2.5-2.2 5 0q2.5-2.2 5 0" opacity="0.65" />
    </g>

    <!-- Twin curved brass harbour-scroll flourishes -->
    <g fill="none" stroke="url(#hk-title-gold)" stroke-linecap="round" stroke-linejoin="round">
      <path d="M61 61c-16 1-24-7-36-4c-4 1-6 4.5-3 7.5c4 3.5 13 2 19-1.5" stroke-width="2.1" />
      <path d="M63 72c-13 5-25 4-35-1" stroke-width="1.5" opacity="0.88" />
      <path d="M123 61c16 1 24-7 36-4c4 1 6 4.5 3 7.5c-4 3.5-13 2-19-1.5" stroke-width="2.1" />
      <path d="M121 72c13 5 25 4 35-1" stroke-width="1.5" opacity="0.88" />
    </g>
    <g fill="#e8c77d" stroke="#5c3e12" stroke-width="0.8">
      <path d="M48 66c-4-4-8-5-11-3c3 3 7 5 11 3z" />
      <path d="M136 66c4-4 8-5 11-3c-3 3-7 5-11 3z" />
      <circle cx="20" cy="66" r="1.7" />
      <circle cx="164" cy="66" r="1.7" />
    </g>

    <!-- Central enameled maritime shield with Kontor gable & lighthouse beacon -->
    <path
      d="M64 41h56v21c0 14.5-12.5 23.5-28 28.5C76.5 85.5 64 76.5 64 62z"
      fill="url(#hk-title-gold-deep)"
      stroke="#4b320d"
      stroke-width="1.5"
      stroke-linejoin="round"
    />
    <path
      d="M67.5 44h49v17.8c0 12.2-10.5 19.8-24.5 24.4c-14-4.6-24.5-12.2-24.5-24.4z"
      fill="url(#hk-title-sea)"
      stroke="#f6e4b8"
      stroke-width="0.95"
    />
    <circle cx="92" cy="56" r="19" fill="url(#hk-title-glow)" class="title-crest-beacon" />
    <polygon points="92,50 69,45 69,55" fill="#fff2b5" opacity="0.28" />
    <polygon points="92,50 115,45 115,55" fill="#fff2b5" opacity="0.28" />

    <!-- Kontor stepped gable & lantern tower inside the shield -->
    <path
      d="M78 72V59h3.5v-3.5H85V52h14v3.5h3.5V59h3.5v13z"
      fill="#f6ecd5"
      stroke="#142d34"
      stroke-width="1.1"
      stroke-linejoin="round"
    />
    <path d="M77.5 59h29M81.5 55.5h21M85 52h14" stroke="#b54432" stroke-width="1.9" stroke-linecap="round" />
    <rect x="89.5" y="47.5" width="5" height="4.5" rx="1" fill="#fff2b5" stroke="#7d5213" stroke-width="0.85" />
    <path d="M88.5 47.5L92 44.5l3.5 3z" fill="#b54432" />
    <path d="M89.2 72v-6.2a2.8 2.8 0 0 1 5.6 0V72z" fill="#6f4720" />
    <rect x="82.5" y="61.5" width="3.5" height="3.8" rx="0.6" fill="#e8b84f" />
    <rect x="98" y="61.5" width="3.5" height="3.8" rx="0.6" fill="#e8b84f" />
    <line x1="73" y1="72.4" x2="111" y2="72.4" stroke="#d6ae62" stroke-width="1.7" stroke-linecap="round" />

    <!-- Stylized Baltic waves below the quay -->
    <path
      d="M72.5 76.6c4.5-2.2 8.5-2.2 13 0s8.5 2.2 13 0s8.5-2.2 13 0"
      fill="none"
      stroke="#9fd0d6"
      stroke-width="1.6"
      stroke-linecap="round"
    />
    <path
      d="M78 80.5c3.8-1.6 7-1.6 10.5 0s6.8 1.6 10.5 0s5.4-1.2 7.2 0"
      fill="none"
      stroke="#6baeb6"
      stroke-width="1.25"
      stroke-linecap="round"
    />

    <!-- Anchor finial below the shield -->
    <path
      d="M92 89.5v4.5M87 92.2c2.8 2.2 7.2 2.2 10 0"
      fill="none"
      stroke="url(#hk-title-gold)"
      stroke-width="1.8"
      stroke-linecap="round"
    />

    <!-- The Golden Hafenkrone (Maritime Crown) atop the shield -->
    <path
      d="M65 37l-5.5-18.5l13.5 9.5l5.5-10.5l6.5 9L92 12l7 14.5l6.5-9l5.5 10.5l13.5-9.5L119 37z"
      fill="url(#hk-title-gold)"
      stroke="#55380f"
      stroke-width="1.5"
      stroke-linejoin="round"
    />
    <path
      d="M65.5 36.2c17.5-2.4 35.5-2.4 53 0l-1.5 5.4c-16.5-2.2-33.5-2.2-50 0z"
      fill="url(#hk-title-gold-deep)"
      stroke="#55380f"
      stroke-width="1.35"
      stroke-linejoin="round"
    />
    <!-- Crown pearls & cloisonné jewels -->
    <g fill="#fff7dc" stroke="#5c3e12" stroke-width="0.9">
      <circle cx="59.5" cy="18.2" r="2.1" />
      <circle cx="78.5" cy="17.2" r="1.9" />
      <circle cx="92" cy="11.4" r="2.7" />
      <circle cx="105.5" cy="17.2" r="1.9" />
      <circle cx="124.5" cy="18.2" r="2.1" />
    </g>
    <circle cx="92" cy="38.2" r="2.3" fill="#245f69" stroke="#f6e4b8" stroke-width="0.85" />
    <circle cx="78" cy="38.6" r="1.65" fill="#b84434" stroke="#f6e4b8" stroke-width="0.7" />
    <circle cx="106" cy="38.6" r="1.65" fill="#b84434" stroke="#f6e4b8" stroke-width="0.7" />
  </svg>`;
}

/** Delicate hand-drawn brass compass divider beneath the wordmark. */
function renderBrassRule(): string {
  return `<svg class="title-rule" viewBox="0 0 240 14" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="hk-title-rule-l" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#e8c77d" stop-opacity="0" />
        <stop offset="100%" stop-color="#e8c77d" stop-opacity="0.92" />
      </linearGradient>
      <linearGradient id="hk-title-rule-r" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#e8c77d" stop-opacity="0.92" />
        <stop offset="100%" stop-color="#e8c77d" stop-opacity="0" />
      </linearGradient>
    </defs>
    <line x1="10" y1="7" x2="103" y2="7" stroke="url(#hk-title-rule-l)" stroke-width="1.35" stroke-linecap="round" />
    <line x1="137" y1="7" x2="230" y2="7" stroke="url(#hk-title-rule-r)" stroke-width="1.35" stroke-linecap="round" />
    <circle cx="108" cy="7" r="1.6" fill="#e8c77d" />
    <polygon points="120,2 125.5,7 120,12 114.5,7" fill="#f6e4b8" stroke="#6f4f1c" stroke-width="0.9" />
    <circle cx="132" cy="7" r="1.6" fill="#e8c77d" />
  </svg>`;
}

function renderNavButton(entry: NavEntry): string {
  const cls = entry.primary ? "title-btn is-primary" : "title-btn";
  return `<button type="button" class="${cls}" data-action="title" data-id="${entry.id}">
    <span class="title-btn-badge">${icon(entry.symbol)}</span>
    <span class="title-btn-label">${escapeHtml(entry.label)}</span>
    ${icon("chevronRight", "title-btn-arrow")}
  </button>`;
}

function renderUtilityButton(id: "account" | "audio", symbol: IconName, label: string): string {
  const escaped = escapeHtml(label);
  return `<button type="button" class="title-util" data-action="title" data-id="${id}">
    ${icon(symbol)}<span class="title-util-label">${escaped}</span>
  </button>`;
}

function renderQuestion(state: "open" | "thanks"): string {
  const Q = TITLE.question;
  if (state === "thanks") return `<section class="title-question"><p role="status">${Q.thanks}</p></section>`;
  return `<section class="title-question" aria-labelledby="title-question-heading">
    <header><h2 id="title-question-heading">${Q.title}</h2>
      <button type="button" data-action="question" data-id="skip" title="${Q.skip}" aria-label="${Q.skip}">${icon("close")}</button></header>
    <div class="title-answers">${stopReasons.map((id) => `<button type="button" data-action="question" data-id="${id}">${Q.answers[id]}</button>`).join("")}</div>
    <small>${Q.note}</small></section>`;
}

/**
 * Renders the full-viewport title screen layer (`.modal.title-screen`) for
 * insertion inside `[data-region="modal"]`. Focus trapping and initial focus
 * reuse the existing `.modal` dialog selectors without adding a dim backdrop.
 */
export function renderTitle(
  state: GameState,
  fresh: boolean,
  userName: string | null,
  tutorial: boolean,
  recording = false,
  unread = 0,
  question?: "open" | "thanks",
): string {
  const continueLabel = tutorial
    ? TITLE.resumeTutorial
    : fresh
      ? TITLE.freePlay
      : TITLE.continue;
  const continueIcon: IconName = tutorial ? "compass" : fresh ? "ship" : "play";
  const tutorialPrimary = fresh && !tutorial;

  const entries: NavEntry[] = [];
  if (tutorialPrimary) {
    entries.push(
      { id: "tutorial", label: TITLE.tutorial, symbol: "compass", primary: true },
      { id: "continue", label: continueLabel, symbol: continueIcon, primary: false },
      { id: "new", label: TITLE.newGame, symbol: "island", primary: false },
      { id: "saves", label: TITLE.saves, symbol: "book", primary: false },
    );
  } else {
    entries.push(
      { id: "continue", label: continueLabel, symbol: continueIcon, primary: true },
      { id: "new", label: TITLE.newGame, symbol: "island", primary: false },
      { id: "saves", label: TITLE.saves, symbol: "book", primary: false },
    );
    if (!tutorial) {
      entries.push({ id: "tutorial", label: TITLE.tutorial, symbol: "compass", primary: false });
    }
  }

  const primaryEntry = entries[0]!;
  const secondaryEntries = entries.slice(1);

  const islandPlaque = fresh
    ? (state.mode ? `<span class="title-mode">${TOWN.modes[state.mode]} · ${TOWN.selectMode}</span>` : "")
    : `<div class="title-island">
        <span class="title-island-name">${icon("anchor")}<strong>${escapeHtml(currentIslandTitle(state.seed))}</strong></span>
        <span class="title-island-pop num">${icon("people")}<span>${escapeHtml(TITLE.residents(computeEconomySummary(state).totalPopulation))}</span></span>
      </div>`;

  const accountName = userName?.trim() ? userName.trim() : TITLE.guest;

  return `<div class="modal title-screen" role="dialog" aria-modal="true" aria-labelledby="title-screen-heading">
    <div class="title-column">
      <header class="title-masthead">
        ${renderCrestArtwork()}
        <h1 id="title-screen-heading" class="title-wordmark">${escapeHtml(TITLE.heading)}</h1>
        ${renderBrassRule()}
      </header>
      <div class="title-panel">
        <span class="title-rivet title-rivet-tl" aria-hidden="true"></span>
        <span class="title-rivet title-rivet-tr" aria-hidden="true"></span>
        <span class="title-rivet title-rivet-bl" aria-hidden="true"></span>
        <span class="title-rivet title-rivet-br" aria-hidden="true"></span>
        ${fresh ? `<p class="title-tagline">${escapeHtml(TITLE.tagline)}</p>` : ""}
        ${islandPlaque}
        <nav class="title-nav" aria-label="${escapeHtml(TITLE.navLabel)}">
          ${renderNavButton(primaryEntry)}
          <div class="title-secondary">
            ${secondaryEntries.map(renderNavButton).join("")}
          </div>
        </nav>
        <div class="title-utility">
          ${renderUtilityButton("account", "people", accountName)}
          ${renderUtilityButton("audio", "music", TITLE.audio)}
        </div>
        ${recording ? recordingLink() : ""}
      </div>
      ${question ? renderQuestion(question) : ""}
      ${newsLink(unread)}
      ${productionGame() ? `<small class="title-counts">${ENTRANCE.totals}</small>` : ""}
    </div>
    <div class="title-language">${fresh ? languageOffer() : ""}${languagePicker()}</div>
  </div>`;
}

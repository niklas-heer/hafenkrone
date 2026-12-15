/** Island calendar: an illustrated sailing almanac modal body and the compact HUD time badge. */
import { TICKS_PER_DAY, DAYS_PER_SEASON, DAYS_PER_YEAR, SEASONS_PER_YEAR, islandTime, yearProgress, type DayPhase } from "../engine/calendar.ts";
import type { GameState } from "../engine/types.ts";
import { CAL, dayName, formatIslandClock, formatIslandDate, seasonName } from "../i18n/calendar.ts";
import { gathering, islandDay, nextMarket, nextTradition, showerStart, traditionOn } from "../engine/islandLife.ts";
import { renderMarket } from "./square.ts";
import { LIFE } from "../i18n/islandLife.ts";
import { escapeHtml } from "./format.ts";

// --- Small illustrations (24×24 strokes, no ids so many can share a page) ---------------

const SEASON_MOTIFS = [
  // Spring: a sprout with two leaves.
  `<path d="M12 21v-9"/><path d="M12 12c0-4 3-6.5 7.5-6.5 0 4-3 6.5-7.5 6.5z"/><path d="M12 15c0-3-2.2-5-6-5 0 3 2.2 5 6 5z"/>`,
  // Summer: a high sun.
  `<circle cx="12" cy="12" r="4"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>`,
  // Autumn: a falling leaf.
  `<path d="M5 19c0-8.5 6-14 14-14 0 8-5.5 14-14 14z"/><path d="M5 19l8.5-8.5"/>`,
  // Winter: a snow star.
  `<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5 12 6.5l2.5-2M9.5 19.5 12 17.5l2.5 2"/>`,
] as const;

const PHASE_ICONS: Record<DayPhase, string> = {
  dawn: `<path d="M3 18h18"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 6v4M9.5 8.5 12 6l2.5 2.5"/><path d="M4.5 13.5l1.5.8M19.5 13.5l-1.5.8"/>`,
  day: SEASON_MOTIFS[1],
  dusk: `<path d="M3 18h18"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 6v4M9.5 7.5 12 10l2.5-2.5"/><path d="M5 21h14" opacity=".55"/>`,
  night: `<path d="M19 14.5A7.5 7.5 0 1 1 10 5a6 6 0 0 0 9 9.5z"/><path d="M17 3.5v3M15.5 5h3"/>`,
};

function motif(season: number): string {
  return SEASON_MOTIFS[season] ?? SEASON_MOTIFS[0];
}

function glyph(paths: string, cls: string): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

// --- Year wheel --------------------------------------------------------------------------

const DEG = Math.PI / 180;

function xy(r: number, deg: number): [string, string] {
  const a = (deg - 90) * DEG;
  return [(r * Math.cos(a)).toFixed(2), (r * Math.sin(a)).toFixed(2)];
}

function polar(r: number, deg: number): string {
  return xy(r, deg).join(" ");
}

/** Annular sector between radii r0 < r1, clockwise from a0 to a1 degrees (0° at the top). */
function sector(r0: number, r1: number, a0: number, a1: number): string {
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${polar(r1, a0)}A${r1} ${r1} 0 ${large} 1 ${polar(r1, a1)}L${polar(r0, a1)}A${r0} ${r0} 0 ${large} 0 ${polar(r0, a0)}Z`;
}

function yearWheel(day: number, season: number, phase: DayPhase, progress: number, label: string): string {
  const step = 360 / DAYS_PER_YEAR;
  const handles: string[] = [];
  const days: string[] = [];
  for (let i = 0; i < DAYS_PER_YEAR; i++) {
    const mid = (i + 0.5) * step;
    const state = i + 1 === day ? "is-today" : i + 1 < day ? "is-past" : "";
    const knob = xy(104, mid);
    const num = xy(75, mid);
    handles.push(`<path class="cal-spoke" d="M${polar(88, mid)}L${polar(101, mid)}"/><circle class="cal-knob" cx="${knob[0]}" cy="${knob[1]}" r="5"/>`);
    days.push(
      `<path class="cal-day-seg cal-s${Math.floor(i / DAYS_PER_SEASON)} ${state}" d="${sector(63, 87, i * step + 1, (i + 1) * step - 1)}"/>` +
        `<text class="cal-day-num ${state}" x="${num[0]}" y="${num[1]}">${i + 1}</text>`,
    );
  }
  const seasonStep = 360 / SEASONS_PER_YEAR;
  const seasons = Array.from({ length: SEASONS_PER_YEAR }, (_, s) => {
    const [cx, cy] = xy(49, (s + 0.5) * seasonStep);
    const x = Number(cx);
    const y = Number(cy);
    return (
      `<path class="cal-season-seg cal-s${s} ${s === season ? "is-now" : ""}" d="${sector(36, 60, s * seasonStep + 1.5, (s + 1) * seasonStep - 1.5)}"/>` +
      `<g class="cal-season-motif ${s === season ? "is-now" : ""}" transform="translate(${x - 9} ${y - 9}) scale(.75)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${motif(s)}</g>`
    );
  }).join("");
  const angle = (progress * 360).toFixed(2);
  return `
    <svg class="cal-wheel" viewBox="-112 -112 224 224" role="img" aria-label="${escapeHtml(label)}">
      <g class="cal-handles">${handles.join("")}</g>
      <circle class="cal-rim" r="88"/>
      ${days.join("")}
      <circle class="cal-inner" r="61"/>
      ${seasons}
      <g class="cal-hand" transform="rotate(${angle})">
        <path d="M0 -30L0 -84"/>
        <path class="cal-hand-tip" d="M0 -92L-5 -82L5 -82Z"/>
      </g>
      <circle class="cal-hub" r="30"/>
      <g class="cal-hub-icon cal-phase-${phase}" transform="translate(-13 -13) scale(1.08)" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PHASE_ICONS[phase]}</g>
    </svg>`;
}

// --- Modal body --------------------------------------------------------------------------

function seasonColumn(s: number, today: number): string {
  const current = Math.floor((today - 1) / DAYS_PER_SEASON) === s;
  const days = Array.from({ length: DAYS_PER_SEASON }, (_, k) => {
    const day = s * DAYS_PER_SEASON + k + 1;
    const state = day === today ? "is-today" : day < today ? "is-past" : "";
    return `<li class="cal-day ${state}"${day === today ? ' aria-current="date"' : ""}>
        <span class="cal-day-n">${day}</span>
        <span class="cal-day-name">${escapeHtml(dayName(day))}</span>
      </li>`;
  }).join("");
  return `<section class="cal-season cal-s${s} ${current ? "is-now" : ""}">
      <header class="cal-season-head">
        ${glyph(motif(s), "cal-season-icon")}
        <h4>${escapeHtml(seasonName(s))}</h4>
      </header>
      <p class="cal-season-note">${escapeHtml(CAL.seasonNotes[s] ?? "")}</p>
      <ol class="cal-day-list">${days}</ol>
    </section>`;
}

function calendarOuting(state: GameState, hour: number) {
  const day = islandDay(state.tick);
  const fair = nextMarket(day, hour);
  const date = nextTradition(day, hour);
  const tradition = traditionOn(date)!;
  const rain = showerStart(state.seed, day);
  const live = gathering(day, hour);
  const entry = (event: "market" | typeof tradition, when: number, start: number, end: number) =>
    `<p><strong>${LIFE.events[event]}</strong> · ${live === event ? LIFE.now : LIFE.date(when, day)} · ${LIFE.hours(start, end)}</p>`;
  const market = entry("market", fair, 9, 14);
  const season = entry(tradition, date, tradition === "lanterns" ? 17 : 16, 21);
  const forecast = rain === undefined ? LIFE.dry : hour < rain + 1 ? LIFE.shower(rain)
    : hour < rain + 2 ? LIFE.bow : LIFE.after;
  return `<section class="cal-life"><div>
    ${date < fair ? season + market : market + season}
    <small>${forecast}</small>
    ${state.speed ? "" : `<small>${LIFE.paused}</small>`}
  </div><button class="btn btn-teal" data-action="visit" data-id="life">${live ? LIFE.watch : LIFE.outing}</button></section>`;
}

export function renderCalendar(state: GameState, daylightOnly: boolean): string {
  const time = islandTime(state.tick);
  const season = seasonName(time.season);
  const wheelLabel = CAL.wheelLabel(season, time.day, time.year);
  const seasons = Array.from({ length: SEASONS_PER_YEAR }, (_, s) => seasonColumn(s, time.day)).join("");
  return `
    <div class="cal">
      <div class="cal-hero">
        <figure class="cal-wheel-frame">${yearWheel(time.day, time.season, time.phase, yearProgress(time), wheelLabel)}</figure>
        <div class="cal-today">
          <p class="cal-kicker">${escapeHtml(CAL.subtitle)}</p>
          <p class="cal-phase cal-phase-${time.phase}">${glyph(PHASE_ICONS[time.phase], "cal-phase-icon")}<span>${escapeHtml(CAL.phases[time.phase])}</span></p>
          <p class="cal-clock"><strong>${formatIslandClock(time.hour)}</strong> <span>${CAL.clockSuffix}</span></p>
          <h3 class="cal-dayname">${escapeHtml(dayName(time.day))}</h3>
          <p class="cal-date">${escapeHtml(`${CAL.today} · ${season} · ${CAL.dayOfYear(time.day)}`)}</p>
          <p class="cal-era">${escapeHtml(CAL.era(time.year))}</p>
          <div class="cal-setting">
            <div>
              <strong>${CAL.daylightTitle}</strong>
              <small>${CAL.daylightHint}</small>
            </div>
            <button type="button" class="btn btn-sm cal-toggle ${daylightOnly ? "is-on" : "btn-ghost"}" data-action="toggle-daylight" aria-pressed="${daylightOnly}" aria-label="${CAL.daylightOn}">
              ${glyph(daylightOnly ? PHASE_ICONS.dusk : SEASON_MOTIFS[1], "cal-toggle-icon")}
              <span>${daylightOnly ? CAL.daylightOff : CAL.daylightOn}</span>
            </button>
          </div>
        </div>
      </div>
      ${calendarOuting(state, time.hour)}${renderMarket(state)}
      <h3 class="cal-heading">${CAL.daysHeading}</h3>
      <div class="cal-seasons">${seasons}</div>
      <aside class="cal-notes">
        <h4>${CAL.howTitle}</h4>
        <p>${CAL.howDay} ${CAL.howSpeed}</p>
        <p>${CAL.howIsland} ${CAL.howNarrative}</p>
      </aside>
    </div>`;
}

// --- HUD badge ---------------------------------------------------------------------------

export function renderTimeBadge(tick: number, daylightOnly: boolean): string {
  const time = islandTime(tick);
  const clock = formatIslandClock(time.hour);
  const full = `${formatIslandDate(time)} · ${CAL.phases[time.phase]}${daylightOnly ? ` · ${CAL.badgeDaylight}` : ""}`;
  const occasion = gathering(islandDay(tick), time.hour);
  const label = escapeHtml(CAL.badgeLabel(full) + (occasion ? " · " + LIFE.events[occasion] : ""));
  return `<button type="button" class="time-badge cal-phase-${time.phase}${daylightOnly ? " is-daylight" : ""}" data-action="open-modal" data-modal="calendar" aria-label="${label}" title="${label}">
    ${glyph(PHASE_ICONS[time.phase], "time-badge-icon")}
    <span class="time-badge-text">
      <span class="time-badge-clock">${clock}</span>
      <span class="time-badge-date">${occasion==="market" && tick>=TICKS_PER_DAY ? LIFE.events.market : escapeHtml(`${CAL.yearShort(time.year)} · ${CAL.dayShort(time.day)}`)}</span>
    </span>
  </button>`;
}

import { region } from "../i18n/locale.ts";
/** Read-only playtest report. The caller owns the dialog, loading, network and the two button actions. */
import "../styles/admin.css";
import { examples, type AdminReport, type CaptainReport, type Example, type PlayDay } from "../account/insights.ts";
import { islandTime } from "../engine/calendar.ts";
import { ADMIN as T } from "../i18n/admin.ts";
import { OVERVIEW } from "../i18n/overview.ts";
import { PLAY } from "../i18n/playtest.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import { SESSIONS } from "../i18n/sessionReport.ts";
import { gameIsland } from "../i18n/start.ts";
import { escapeHtml } from "./format.ts";
import { icon, type IconName } from "./icons.ts";

export const ADMIN_PAGE_SIZE = 25;
const WINDOW = 28;
const DAY_MS = 86_400_000;
const GOODS = ["fish", "wood", "tools", "cloth"] as const;
type Pattern = keyof typeof T.pattern;

const PICTURES: Record<Example, string> = {
  settlement: "kontor",
  town: "house_3",
  market: "market",
  port: "trader_ship",
  crisis: "woodcutter",
  campaign: "guildhall",
  honors: "observatory",
  community: "fountain",
};
const PATTERN_ICONS: Record<Pattern, IconName> = {
  away: "hourglass",
  stuck: "pause",
  shortage: "warning",
  leaving: "house",
  growing: "heart",
  fresh: "flag",
};

// The server counts calendar days in UTC, so every date here does too.
const longDate = new Intl.DateTimeFormat(region, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat(region, { day: "numeric", month: "short", timeZone: "UTC" });
const relative = new Intl.RelativeTimeFormat(region, { numeric: "auto" });
const dayOf = (ms: number) => Math.floor(ms / DAY_MS);
const dayNumber = (day: string) => dayOf(Date.parse(day));
const dayText = (day: number) => shortDate.format(day * DAY_MS);

/** Recent play days, newest first. Private captains never contribute, even if a server bug sends data. */
function played(c: CaptainReport, today: number): PlayDay[] {
  return c.sharing ? c.history.filter((d) => today - dayNumber(d.day) < WINDOW) : [];
}

function isActive(c: CaptainReport, today: number) {
  return c.savedAt !== null && today - dayOf(c.savedAt) < 7;
}

/** Signals from an opted-in captain's play days. Growth only compares days on one continuous island. */
export function findPatterns(history: PlayDay[], today: number): Pattern[] {
  const latest = history[0];
  if (!latest) return [];
  const found: Pattern[] = [];
  const now = latest.sample;
  const breakAt = history.findIndex((d, i) => {
    const newer = history[i - 1]?.sample;
    return newer && (d.sample.seed !== newer.seed || d.sample.tick > newer.tick);
  });
  const run = breakAt < 0 ? history : history.slice(0, breakAt);
  const first = run.at(-1)!.sample;
  const third = run[2]?.sample;

  if (today - dayNumber(latest.day) >= 7) found.push("away");
  if (GOODS.some((g) => run.slice(0, 3).filter((d) => d.sample.shortages.includes(g)).length >= 2))
    found.push("shortage");
  if (now.peak >= 10 && now.population <= now.peak * 0.8) found.push("leaving");
  if (third && now.buildings <= third.buildings && now.peak <= third.peak && now.stage <= third.stage)
    found.push("stuck");
  if (now.population > first.population && !found.includes("stuck")) found.push("growing");
  if (breakAt > 0) found.push("fresh");
  return found;
}

function goodNames(goods: PlayDay["sample"]["shortages"]) {
  return goods.filter(g => GOODS.includes(g)).map((g) => escapeHtml(DE.goods[g])).join(", ");
}

/** One column per calendar day, oldest on the left. Days without data stay visible as gaps. */
function columns(values: Map<number, number>, today: number, label: string, text: (n: number) => string) {
  const max = Math.max(1, ...values.values());
  const bars = Array.from({ length: WINDOW }, (_, i) => {
    const day = today - WINDOW + 1 + i;
    const value = values.get(day);
    return value === undefined
      ? "<i></i>"
      : `<i class="has-data" title="${escapeHtml(T.bar(dayText(day), text(value)))}"><b style="height:${Math.round((value / max) * 100)}%"></b></i>`;
  }).join("");
  return `<div class="admin-chart"><span class="admin-chart-max num" aria-hidden="true">${formatNumber(max)}</span>
    <div class="admin-columns" role="img" aria-label="${escapeHtml(label)}">${bars}</div>
    <div class="admin-axis" aria-hidden="true"><span>${dayText(today - WINDOW + 1)}</span><span>${dayText(today - 14)}</span><span>${T.today}</span></div></div>`;
}

function bars(rows: [label: string, value: number][], total: number) {
  return `<ul class="admin-bars">${rows
    .map(
      ([label, value]) =>
        `<li><span>${escapeHtml(label)}</span><span class="num">${T.of(value, total)}</span><i aria-hidden="true"><b style="width:${Math.round((value / Math.max(1, total)) * 100)}%"></b></i></li>`,
    )
    .join("")}</ul>`;
}

function overview(report: AdminReport, today: number) {
  const { accounts, offset, total } = report;
  const sharing = accounts.filter((c) => c.sharing);
  const volunteers = accounts.filter((c) => c.recording === "joined" || c.recording === "received");
  const histories = sharing.map((c) => played(c, today)).filter((h) => h.length);
  const tile = (name: string, value: string, note: string) =>
    `<div><dt>${name}</dt><dd><strong class="num">${value}</strong><small>${note}</small></dd></div>`;
  const tiles = `<dl class="admin-tiles">
    ${tile(T.accounts, formatNumber(total), T.accountsNote)}
    ${tile(T.active, T.of(accounts.filter((c) => isActive(c, today)).length, accounts.length), T.activeNote)}
    ${tile(T.recording, T.of(volunteers.length, accounts.length), T.received(volunteers.filter((c) => c.recording === "received").length))}
    ${tile(T.sharing, T.of(sharing.length, accounts.length), sharing.length ? T.returning(histories.filter((h) => h.length > 1).length) : T.sharingNote)}</dl>`;

  let charts = `<p class="admin-hint">${icon("info")}<span>${sharing.length ? T.noDays : T.noShared}</span></p>`;
  if (histories.length) {
    const days = new Map<number, number>();
    for (const h of histories) for (const d of h) days.set(dayNumber(d.day), (days.get(dayNumber(d.day)) ?? 0) + 1);
    const latest = histories.map((h) => h[0]!.sample);
    const waiting = T.stages.map((_, i) => latest.filter((s) => s.stage === i).length);
    const most = Math.max(...waiting);
    const shortages = GOODS.map((g): [string, number] => [
      DE.goods[g],
      latest.filter((s) => s.shortages.includes(g)).length,
    ])
      .filter(([, n]) => n)
      .sort((a, b) => b[1] - a[1]);
    charts = `${histories.length < 5 ? `<p class="admin-hint">${icon("info")}<span>${T.few}</span></p>` : ""}
      <div class="admin-charts">
        <section class="admin-wide"><h4>${T.daily}</h4><p>${T.dailyNote}</p>${columns(days, today, T.dailyAlt(Math.max(...days.values())), T.captainsOf)}</section>
        <section><h4>${T.reached}</h4><p>${T.reachedNote(latest.length)}</p>
          ${bars(
            T.stages.map((name, i) => [name, latest.filter((s) => s.stage > i).length]),
            latest.length,
          )}
          <p class="admin-reading">${most ? T.drop(T.stages[waiting.indexOf(most)]!, most) : T.noDrop}</p></section>
        <section><h4>${T.shortage}</h4><p>${T.shortageNote}</p>${shortages.length ? bars(shortages, latest.length) : `<p class="admin-reading">${T.noShortage}</p>`}</section>
      </div>`;
  }
  return `<section aria-labelledby="admin-overview"><h3 id="admin-overview">${T.overview}</h3>
    <p class="admin-scope">${T.scope(offset + 1, offset + accounts.length, total)}</p>${tiles}${charts}</section>`;
}

function progress(history: PlayDay[], today: number) {
  const { day, sample: s } = history[0]!;
  const { year, day: islandDay } = islandTime(s.tick);
  const facts = (keys: (keyof typeof T.facts)[]) =>
    `<dl class="admin-facts">${keys
      .map((k) => `<div><dt>${T.facts[k]}</dt><dd class="num">${k === "honors" ? T.of(s[k], 5) : formatNumber(s[k])}</dd></div>`)
      .join("")}</dl>`;
  const steps = T.stages.map((_, i) => `<i class="${i < s.stage ? "is-done" : ""}"></i>`).join("");
  const patterns = findPatterns(history, today);
  const population = new Map(history.map((d) => [dayNumber(d.day), d.sample.population]));
  const peak = Math.max(...population.values());
  const c = T.table;
  return `<details class="admin-more"><summary>${T.details}${icon("chevronDown")}</summary><div class="admin-progress">
    <p class="admin-island"><strong>${escapeHtml(gameIsland(s.seed))}</strong><span>${escapeHtml(Object.hasOwn(T.modes,s.mode) ? T.modes[s.mode] : T.modes.legacy)} · ${T.clock(year, islandDay)} · ${T.asOf(dayText(dayNumber(day)))}</span></p>
    <div class="admin-charter"><span><strong>${T.charter}</strong> ${T.charterOf(s.stage)}</span><span class="admin-steps" aria-hidden="true">${steps}</span>
      <span>${T.stages[s.stage] ? T.next(T.stages[s.stage]!) : T.complete}</span></div>
    ${s.shortages.length ? `<p class="admin-missing">${icon("warning")}${T.missing(goodNames(s.shortages))}</p>` : ""}
    <div class="admin-split"><section><h5>${T.town}</h5>${facts(["population", "peak", "homes", "buildings", "gold", "festivals"])}</section>
      <section><h5>${T.journey}</h5>${facts(["islands", "honors", "works", "voyages", "discoveries", "seals", "letters"])}</section></div>
    <section><h5>${T.history}</h5><p>${T.historyNote}</p>${columns(population, today, T.historyAlt(history.length, peak), T.people)}
      <details class="admin-days"><summary>${T.days(history.length)}${icon("chevronDown")}</summary>
        <div class="admin-table" tabindex="0" role="region" aria-label="${T.days(history.length)}"><table>
          <thead><tr>${[c.day, c.population, c.stage, c.saves, c.missing, c.island].map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
          <tbody>${history
            .map(
              (d) => `<tr><th scope="row">${dayText(dayNumber(d.day))}</th>
              <td class="num">${formatNumber(d.sample.population)}</td><td class="num">${T.of(d.sample.stage, 5)}</td><td class="num">${d.saves ? formatNumber(d.saves) : T.nothing}</td>
              <td>${goodNames(d.sample.shortages) || T.nothing}</td><td>${escapeHtml(gameIsland(d.sample.seed))}</td></tr>`,
            )
            .join("")}</tbody></table></div></details></section>
    <section><h5>${T.patterns}</h5>${patterns.length ? patternList(patterns) : `<p>${T.noPattern}</p>`}</section>
  </div></details>`;
}

function patternList(patterns: Pattern[]) {
  return `<ul class="admin-patterns">${patterns
    .map((p) => `<li>${icon(PATTERN_ICONS[p])}<div><strong>${T.pattern[p][0]}</strong><p>${T.pattern[p][1]}</p></div></li>`)
    .join("")}</ul>`;
}

function captain(c: CaptainReport, today: number) {
  const history = played(c, today);
  const state = c.savedAt === null ? "new" : isActive(c, today) ? "active" : "resting";
  const chips = findPatterns(history, today)
    .map((p) => `<li>${icon(PATTERN_ICONS[p])}${T.pattern[p][0]}</li>`)
    .join("");
  const saved =
    c.savedAt === null ? T.neverSaved : T.savedAt(relative.format(Math.min(0, dayOf(c.savedAt) - today), "day"));
  return `<li class="admin-captain"><header><h4>${escapeHtml(c.name)}</h4>
      <ul class="admin-chips"><li class="is-${state}">${T.states[state]}</li>
        <li>${T.recordingState[c.recording]}</li>
        ${history.length > 1 ? `<li class="is-returned">${icon("check")}${T.returned}</li>` : ""}${chips}</ul>
      <p>${saved} · ${T.since(longDate.format(c.createdAt))}</p></header>
    ${c.feedback ? `<figure class="admin-feedback"><figcaption>${T.feedback(longDate.format(c.feedback.at))}</figcaption><blockquote>${escapeHtml(c.feedback.text)}</blockquote></figure>` : ""}
    ${history.length ? progress(history, today) : `<p class="admin-quiet">${c.sharing ? T.noHistory : T.private}</p>`}</li>`;
}

function pager({ offset, total, accounts }: AdminReport) {
  const lastPage = Math.max(0, Math.ceil(total / ADMIN_PAGE_SIZE) - 1) * ADMIN_PAGE_SIZE;
  const previous = Math.min(lastPage, Math.max(0, offset - ADMIN_PAGE_SIZE));
  const next = offset + ADMIN_PAGE_SIZE;
  if (offset <= 0 && next >= total) return "";
  return `<nav class="admin-pager" aria-label="${T.pages}">
    <button type="button" class="btn" ${offset > 0 ? `data-admin-page="${previous}"` : "disabled"}>${icon("chevronLeft")}${T.previous}</button>
    <span class="num">${accounts.length ? T.range(offset + 1, offset + accounts.length, total) : ""}</span>
    <button type="button" class="btn" ${next < total ? `data-admin-page="${next}"` : "disabled"}>${T.nextPage}${icon("chevronRight")}</button></nav>`;
}

function testIslands() {
  return `<section aria-labelledby="admin-tests"><h3 id="admin-tests">${T.testTitle}</h3>
    <p class="admin-hint">${icon("shield")}<span>${T.testNote}</span></p>
    <div class="admin-examples">${examples
      .map((id) => {
        const [name, text] = T.examples[id];
        return `<button type="button" data-example="${id}"><img src="/sprites/${PICTURES[id]}.webp" alt="" loading="lazy" draggable="false">
          <span><strong>${name}</strong><small>${text}</small></span><em>${T.open}${icon("arrowRight")}</em></button>`;
      })
      .join("")}</div></section>`;
}

export function renderAdmin(report: AdminReport, now = Date.now()): string {
  const today = dayOf(now);
  const tab = (id: string, label: string, symbol: IconName, checked = "") =>
    `<input type="radio" name="admin-view" id="admin-view-${id}" ${checked}><label for="admin-view-${id}">${icon(symbol)}${label}</label>`;
  const body = report.accounts.length
    ? `${overview(report, today)}
      <section aria-labelledby="admin-captains"><h3 id="admin-captains">${T.captains}</h3><p class="admin-scope">${T.order}</p>
        <ul class="admin-captains">${report.accounts.map((c) => captain(c, today)).join("")}</ul></section>`
    : `<p class="admin-hint">${icon("info")}<span>${report.total ? T.emptyPage : T.empty}</span></p>`;
  // Radio buttons switch views natively with touch and arrow keys.
  return `<div class="admin-report"><div class="admin-views" role="radiogroup" aria-label="${T.views}">
      ${tab("overview", OVERVIEW.title, "chart", "checked")}${tab("report", OVERVIEW.accountsTab, "anchor")}${tab("islands", T.islands, "flag")}${tab("sessions", SESSIONS.title, "hourglass")}${tab("invites", T.invites, "people")}</div>
    <div class="admin-view admin-view-overview"><div id="play-overview"><p role="status">${PLAY.load}</p></div></div>
    <div class="admin-view admin-view-report">${body}${pager(report)}
      <details class="admin-more"><summary>${T.explain}${icon("chevronDown")}</summary>${patternList(Object.keys(T.pattern) as Pattern[])}</details>
      <section class="admin-limits" aria-labelledby="admin-limits"><h3 id="admin-limits">${T.limits}</h3><ul>${T.limitList.map((t) => `<li>${t}</li>`).join("")}</ul></section></div>
    <div class="admin-view admin-view-islands">${testIslands()}</div>
    <div class="admin-view admin-view-sessions"><div id="session-report"></div></div>
    <div class="admin-view admin-view-invites"><div id="invitation-report"></div></div></div>`;
}

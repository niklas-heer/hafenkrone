import { region } from "../i18n/locale.ts";
/** Invitation management, lifecycle conversion stats and 28-day activity graph for the Hafenamt. */
import "../styles/invitations.css";
import type { InvitationReport } from "../account/invitations.ts";
import { request, type User } from "../account/profile.ts";
import { formatNumber } from "../i18n/de.ts";
import { INVITATIONS as T } from "../i18n/invitations.ts";
import { escapeHtml } from "./format.ts";
import { icon, type IconName } from "./icons.ts";

export type Invitation = InvitationReport["invitations"][number];
export type InvitationDays = 1 | 7 | 30;
export type InvitationMutationResponse = InvitationReport & { code?: string };

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
export const MINUTE_MS = 60_000;
export const GUEST_DURATION_MS = 30 * DAY_MS;
export const MAX_INVITE_LABEL = 48;
const WINDOW_DAYS = 28;
const BATCH_SIZE = 25;
const FEW_INVITES = 5;
const VALID_DAYS = new Set<InvitationDays>([1, 7, 30]);

export type InvitationState =
  "open" | "guest_active" | "registered" | "expired" | "revoked" | "guest_expired" | "guest_revoked";

export type InvitationFilter = "all" | "open" | "guest" | "registered" | "ended";

export type PendingConfirm = { kind: "mode"; nextClosed: boolean } | { kind: "revoke"; id: string };

export interface CreatedSecret {
  code: string;
  label: string;
  id: string | null;
  feedback: string | null;
  feedbackKind: "ok" | "fallback";
}

export interface InvitationsViewState {
  busy: boolean;
  error: string | null;
  status: string | null;
  filter: InvitationFilter;
  draftLabel: string;
  draftDays: InvitationDays;
  confirm: PendingConfirm | null;
  secret: CreatedSecret | null;
  origin: string;
}

export interface DailyActivity {
  day: number;
  created: number;
  redeemed: number;
  registered: number;
}

export interface InvitationStats {
  total: number;
  counts: Record<InvitationState, number>;
  issued: number;
  redeemed: number;
  registered: number;
  activeGuests: number;
  unusedEnded: number;
  guestEnded: number;
  endedTotal: number;
  redeemRate: number;
  registerOfRedeemedRate: number;
  registerOfIssuedRate: number;
  medianToRedeemMs: number | null;
  medianToRegisterMs: number | null;
  series: DailyActivity[];
  maxDayValue: number;
  totals28: { created: number; redeemed: number; registered: number };
}

const longDate = new Intl.DateTimeFormat(region, {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const shortDate = new Intl.DateTimeFormat(region, {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const pctFormat = new Intl.NumberFormat(region, {
  style: "percent",
  maximumFractionDigits: 0,
});

const dayOf = (ms: number) => Math.floor(ms / DAY_MS);
const dayText = (day: number) => shortDate.format(day * DAY_MS);
const pct = (value: number) => pctFormat.format(value);

const COPY_SVG =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

const STATE_ICONS: Record<InvitationState, IconName> = {
  open: "hourglass",
  guest_active: "people",
  registered: "check",
  expired: "clock",
  revoked: "close",
  guest_expired: "clock",
  guest_revoked: "close",
};

/** Classify an invitation's current lifecycle state at `now` (ms UTC). */
export function classifyInvitation(inv: Invitation, now: number): InvitationState {
  if (inv.registered !== null) return "registered";
  if (inv.redeemed !== null) {
    if (inv.revoked !== null) return "guest_revoked";
    return now >= inv.redeemed + GUEST_DURATION_MS ? "guest_expired" : "guest_active";
  }
  if (inv.revoked !== null) return "revoked";
  return now >= inv.expires ? "expired" : "open";
}

/** Only unused open invitations and active guests can be cancelled/ended. Registered accounts cannot be revoked. */
export function canRevokeInvitation(inv: Invitation, now: number): boolean {
  const state = classifyInvitation(inv, now);
  return state === "open" || state === "guest_active";
}

export function normalizeInviteLabel(raw: string): string {
  return raw.trim().slice(0, MAX_INVITE_LABEL);
}

export function buildInviteLink(code: string, origin = typeof location !== "undefined" ? location.origin : ""): string {
  return `${origin}/#invite=${code}`;
}

function medianMs(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function formatRemaining(untilMs: number, now: number): string {
  const diff = Math.max(0, untilMs - now);
  if (diff >= DAY_MS) return T.remainingDays(Math.floor(diff / DAY_MS));
  return T.remainingHours(Math.ceil(diff / HOUR_MS));
}

function formatSpan(ms: number): string {
  if (ms >= DAY_MS) return T.durationDays(Math.round(ms / DAY_MS));
  if (ms >= HOUR_MS) return T.durationHours(Math.round(ms / HOUR_MS));
  return T.durationMinutes(Math.round(ms / MINUTE_MS));
}

export function computeInvitationStats(report: InvitationReport): InvitationStats {
  const counts: Record<InvitationState, number> = {
    open: 0,
    guest_active: 0,
    registered: 0,
    expired: 0,
    revoked: 0,
    guest_expired: 0,
    guest_revoked: 0,
  };
  let redeemed = 0;
  let registered = 0;
  const toRedeem: number[] = [];
  const toRegister: number[] = [];

  const today = dayOf(report.now);
  const firstDay = today - WINDOW_DAYS + 1;
  const series: DailyActivity[] = Array.from({ length: WINDOW_DAYS }, (_, i) => ({
    day: firstDay + i,
    created: 0,
    redeemed: 0,
    registered: 0,
  }));
  const bump = (ms: number | null, key: "created" | "redeemed" | "registered") => {
    if (ms === null) return;
    const idx = dayOf(ms) - firstDay;
    if (idx >= 0 && idx < WINDOW_DAYS) series[idx]![key]++;
  };

  for (const inv of report.invitations) {
    counts[classifyInvitation(inv, report.now)]++;
    if (inv.redeemed !== null || inv.registered !== null) redeemed++;
    if (inv.registered !== null) registered++;
    if (inv.redeemed !== null && inv.redeemed >= inv.created) toRedeem.push(inv.redeemed - inv.created);
    if (inv.registered !== null && inv.redeemed !== null && inv.registered >= inv.redeemed) {
      toRegister.push(inv.registered - inv.redeemed);
    }
    bump(inv.created, "created");
    bump(inv.redeemed, "redeemed");
    bump(inv.registered, "registered");
  }

  const total = report.invitations.length;
  const unusedEnded = counts.expired + counts.revoked;
  const guestEnded = counts.guest_expired + counts.guest_revoked;
  const endedTotal = unusedEnded + guestEnded;
  const totals28 = series.reduce(
    (acc, d) => ({
      created: acc.created + d.created,
      redeemed: acc.redeemed + d.redeemed,
      registered: acc.registered + d.registered,
    }),
    { created: 0, redeemed: 0, registered: 0 },
  );
  const maxDayValue = Math.max(1, ...series.flatMap((d) => [d.created, d.redeemed, d.registered]));

  return {
    total,
    counts,
    issued: total,
    redeemed,
    registered,
    activeGuests: counts.guest_active,
    unusedEnded,
    guestEnded,
    endedTotal,
    redeemRate: total ? redeemed / total : 0,
    registerOfRedeemedRate: redeemed ? registered / redeemed : 0,
    registerOfIssuedRate: total ? registered / total : 0,
    medianToRedeemMs: medianMs(toRedeem),
    medianToRegisterMs: medianMs(toRegister),
    series,
    maxDayValue,
    totals28,
  };
}

function matchesFilter(state: InvitationState, filter: InvitationFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "open":
      return state === "open";
    case "guest":
      return state === "guest_active";
    case "registered":
      return state === "registered";
    case "ended":
      return state === "expired" || state === "revoked" || state === "guest_expired" || state === "guest_revoked";
  }
}

function renderModeCard(report: InvitationReport, ui: InvitationsViewState): string {
  const closed = report.closed;
  const confirming = ui.confirm?.kind === "mode";
  const confirmHtml = confirming
    ? `<div class="invite-confirm" role="region" aria-label="${closed ? T.confirmOpenTitle : T.confirmClosedTitle}">
        <strong>${icon("warning")}${closed ? T.confirmOpenTitle : T.confirmClosedTitle}</strong>
        <p>${closed ? T.confirmOpenBody : T.confirmClosedBody}</p>
        <div class="invite-confirm-actions">
          <button type="button" class="btn btn-sm ${closed ? "btn-teal" : "btn-danger"}" data-invite-confirm="mode" ${ui.busy ? "disabled" : ""}>${icon("check")}${closed ? T.confirmOpenAction : T.confirmClosedAction}</button>
          <button type="button" class="btn btn-sm" data-invite-cancel ${ui.busy ? "disabled" : ""}>${T.cancel}</button>
        </div>
      </div>`
    : "";

  return `<article class="invite-card">
    <div class="invite-card-head">
      <h4>${T.modeTitle}</h4>
      <span class="invite-mode-badge ${closed ? "is-closed" : "is-open"}">${icon(closed ? "shield" : "people")}${closed ? T.modeClosed : T.modeOpen}</span>
    </div>
    <p class="invite-note">${closed ? T.modeClosedDesc : T.modeOpenDesc}</p>
    <div>
      <button type="button" class="btn" data-invite-mode aria-expanded="${confirming ? "true" : "false"}" ${ui.busy ? "disabled" : ""}>${icon(closed ? "people" : "shield")}${closed ? T.switchToOpen : T.switchToClosed}</button>
    </div>
    ${confirmHtml}
  </article>`;
}

function renderCreateCard(ui: InvitationsViewState): string {
  const trimmedLen = normalizeInviteLabel(ui.draftLabel).length;
  const dayOptions = ([1, 7, 30] as const)
    .map(
      (days) =>
        `<input type="radio" name="invite-days" id="invite-days-${days}" value="${days}" ${ui.draftDays === days ? "checked" : ""} ${ui.busy ? "disabled" : ""}><label for="invite-days-${days}">${T.days[days]}</label>`,
    )
    .join("");

  return `<article class="invite-card">
    <h4>${T.createTitle}</h4>
    <p class="invite-note">${T.createNote}</p>
    <form class="invite-form" data-invite-form novalidate>
      <div class="invite-field">
        <div class="invite-field-top">
          <label for="invite-label-input">${T.labelField}</label>
          <span class="invite-counter num" data-invite-count>${T.labelCount(trimmedLen, MAX_INVITE_LABEL)}</span>
        </div>
        <input id="invite-label-input" class="invite-input" type="text" maxlength="${MAX_INVITE_LABEL}" autocomplete="off" placeholder="${T.labelPlaceholder}" value="${escapeHtml(ui.draftLabel)}" data-invite-label ${ui.busy ? "disabled" : ""}>
      </div>
      <div class="invite-field">
        <span class="invite-field-label" id="invite-days-heading">${T.daysField}</span>
        <div class="invite-days" role="radiogroup" aria-labelledby="invite-days-heading">${dayOptions}</div>
      </div>
      <button type="submit" class="btn btn-teal" data-invite-create ${ui.busy ? "disabled" : ""}>${icon("plus")}${ui.busy ? T.creating : T.createAction}</button>
    </form>
  </article>`;
}

function renderSecretCard(secret: CreatedSecret, origin: string): string {
  const link = buildInviteLink(secret.code, origin);
  return `<section class="invite-secret" role="region" aria-label="${T.secretTitle}">
    <div class="invite-secret-head">
      <div>
        <h4>${icon("shield")}${T.secretTitle}</h4>
        ${secret.label ? `<p class="invite-note">${T.secretFor(escapeHtml(secret.label))}</p>` : ""}
      </div>
      <button type="button" class="btn btn-sm btn-ghost" data-invite-dismiss>${icon("close")}${T.dismissSecret}</button>
    </div>
    <p class="invite-secret-warn">${T.secretWarning}</p>
    <div class="invite-secret-row">
      <label for="invite-created-link">${T.linkLabel}</label>
      <div class="invite-copy-group">
        <input id="invite-created-link" class="invite-input invite-secret-input" type="text" readonly autocomplete="off" spellcheck="false" value="${escapeHtml(link)}" data-invite-link>
        <button type="button" class="btn btn-teal" data-invite-copy="link">${COPY_SVG}${T.copyLink}</button>
      </div>
    </div>
    <div class="invite-secret-row">
      <label for="invite-created-code">${T.codeLabel}</label>
      <div class="invite-copy-group">
        <input id="invite-created-code" class="invite-input invite-secret-input" type="text" readonly autocomplete="off" spellcheck="false" value="${escapeHtml(secret.code)}" data-invite-code>
        <button type="button" class="btn" data-invite-copy="code">${COPY_SVG}${T.copyCode}</button>
      </div>
    </div>
    <p class="invite-secret-feedback ${secret.feedbackKind === "fallback" ? "is-fallback" : ""}" role="status" data-invite-copy-feedback>${secret.feedback ? escapeHtml(secret.feedback) : ""}</p>
  </section>`;
}

function renderOverview(stats: InvitationStats): string {
  const tile = (name: string, value: string, note: string) =>
    `<div><dt>${name}</dt><dd><strong class="num">${value}</strong><small>${note}</small></dd></div>`;

  const tiles = `<dl class="admin-tiles">
    ${tile(T.tiles.issued, formatNumber(stats.issued), T.tiles.issuedNote(stats.counts.open, stats.unusedEnded))}
    ${tile(T.tiles.redeemed, T.of(stats.redeemed, stats.issued), stats.issued ? T.tiles.redeemedNote(pct(stats.redeemRate)) : T.tiles.redeemedEmpty)}
    ${tile(T.tiles.guests, formatNumber(stats.activeGuests), T.tiles.guestsNote)}
    ${tile(T.tiles.registered, T.of(stats.registered, stats.redeemed), stats.redeemed ? T.tiles.registeredNote(pct(stats.registerOfRedeemedRate), pct(stats.registerOfIssuedRate)) : T.tiles.registeredEmpty)}
  </dl>`;

  const funnelRows: { key: "issued" | "redeemed" | "registered"; value: number; text: string }[] = [
    {
      key: "issued",
      value: stats.issued,
      text: stats.issued ? `${formatNumber(stats.issued)} (${pct(1)})` : "0",
    },
    {
      key: "redeemed",
      value: stats.redeemed,
      text: stats.issued ? `${T.of(stats.redeemed, stats.issued)} · ${pct(stats.redeemRate)}` : "0",
    },
    {
      key: "registered",
      value: stats.registered,
      text: stats.redeemed ? `${T.of(stats.registered, stats.redeemed)} · ${pct(stats.registerOfRedeemedRate)}` : "0",
    },
  ];
  const funnelBars = `<ul class="admin-bars invite-funnel-bars">${funnelRows
    .map(
      (row) =>
        `<li><span>${T.funnelSteps[row.key]}</span><span class="num">${row.text}</span><i aria-hidden="true"><b class="is-${row.key}" style="width:${stats.issued ? Math.round((row.value / stats.issued) * 100) : 0}%"></b></i></li>`,
    )
    .join("")}</ul>`;

  let reading = T.funnelReading.none;
  if (stats.issued > 0) {
    if (stats.redeemed === 0) {
      reading = stats.counts.open > 0 ? T.funnelReading.waiting(stats.counts.open) : T.funnelReading.noRedeemed;
    } else if (stats.activeGuests > 0) {
      reading = T.funnelReading.activeGuests(stats.activeGuests, stats.registered);
    } else {
      reading = T.funnelReading.settled(stats.registered, stats.redeemed);
    }
  }

  const timings = [
    stats.medianToRedeemMs !== null ? T.timingRedeem(formatSpan(stats.medianToRedeemMs)) : "",
    stats.medianToRegisterMs !== null ? T.timingRegister(formatSpan(stats.medianToRegisterMs)) : "",
  ].filter(Boolean);

  const buckets = [
    { key: "registered" as const, count: stats.counts.registered },
    { key: "guest_active" as const, count: stats.counts.guest_active },
    { key: "open" as const, count: stats.counts.open },
    { key: "guest_ended" as const, count: stats.guestEnded },
    { key: "unused_ended" as const, count: stats.unusedEnded },
  ];
  const nonEmptyBuckets = buckets.filter((b) => b.count > 0);
  const stackSummary = nonEmptyBuckets.map((b) => `${T.breakdownLabels[b.key]}: ${b.count}`).join(", ");
  const breakdownBody = stats.issued
    ? `<div class="invite-stack" role="img" aria-label="${escapeHtml(T.breakdownAlt(stackSummary))}">${nonEmptyBuckets
        .map(
          (b) =>
            `<span class="invite-swatch-${b.key}" style="flex:${b.count} 1 0%" title="${escapeHtml(`${T.breakdownLabels[b.key]}: ${formatNumber(b.count)}`)}"></span>`,
        )
        .join("")}</div>
      <ul class="invite-legend">${buckets
        .map(
          (b) =>
            `<li><span class="invite-dot invite-swatch-${b.key}" aria-hidden="true"></span><span>${T.breakdownLabels[b.key]}</span><strong class="num">${formatNumber(b.count)}</strong></li>`,
        )
        .join("")}</ul>`
    : `<p class="admin-reading">${T.funnelReading.none}</p>`;

  const hasChartData = stats.totals28.created + stats.totals28.redeemed + stats.totals28.registered > 0;
  const firstDay = stats.series[0]!.day;
  const midDay = stats.series[Math.floor(WINDOW_DAYS / 2)]!.day;
  const chartBody = hasChartData
    ? `<div class="admin-chart">
        <span class="admin-chart-max num" aria-hidden="true">${formatNumber(stats.maxDayValue)}</span>
        <div class="invite-days-chart" role="img" aria-label="${escapeHtml(T.chartAlt(stats.maxDayValue, stats.totals28.created, stats.totals28.redeemed, stats.totals28.registered))}">
          ${stats.series
            .map((d) => {
              const total = d.created + d.redeemed + d.registered;
              const h = (n: number) => (n ? Math.round((n / stats.maxDayValue) * 100) : 0);
              const tip = T.chartDay(dayText(d.day), d.created, d.redeemed, d.registered);
              return `<div class="invite-day-col${total ? " has-data" : ""}" title="${escapeHtml(tip)}"><i class="is-created${d.created ? " is-nonzero" : ""}" style="height:${h(d.created)}%"></i><i class="is-redeemed${d.redeemed ? " is-nonzero" : ""}" style="height:${h(d.redeemed)}%"></i><i class="is-registered${d.registered ? " is-nonzero" : ""}" style="height:${h(d.registered)}%"></i></div>`;
            })
            .join("")}
        </div>
        <div class="admin-axis" aria-hidden="true"><span>${dayText(firstDay)}</span><span>${dayText(midDay)}</span><span>${T.today}</span></div>
      </div>
      <ul class="invite-legend">
        <li><span class="invite-dot invite-swatch-open" aria-hidden="true"></span><span>${T.series.created}</span><strong class="num">${formatNumber(stats.totals28.created)}</strong></li>
        <li><span class="invite-dot invite-swatch-guest_active" aria-hidden="true"></span><span>${T.series.redeemed}</span><strong class="num">${formatNumber(stats.totals28.redeemed)}</strong></li>
        <li><span class="invite-dot invite-swatch-registered" aria-hidden="true"></span><span>${T.series.registered}</span><strong class="num">${formatNumber(stats.totals28.registered)}</strong></li>
      </ul>`
    : `<p class="admin-reading">${T.chartEmpty}</p>`;

  return `<section aria-labelledby="invite-overview">
    <h3 id="invite-overview">${T.overview}</h3>
    <p class="admin-scope">${T.scope(stats.total)}</p>
    ${tiles}
    ${stats.total > 0 && stats.total < FEW_INVITES ? `<p class="admin-hint">${icon("info")}<span>${T.few}</span></p>` : ""}
    <div class="admin-charts">
      <section>
        <h4>${T.funnelTitle}</h4>
        <p>${T.funnelNote}</p>
        ${funnelBars}
        <p class="admin-reading">${reading}</p>
        ${timings.length ? `<div class="invite-timings">${timings.map((t) => `<span>${t}</span>`).join("")}</div>` : ""}
      </section>
      <section>
        <h4>${T.breakdownTitle}</h4>
        <p>${T.breakdownNote}</p>
        ${breakdownBody}
      </section>
      <section class="admin-wide">
        <h4>${T.chartTitle}</h4>
        <p>${T.chartNote}</p>
        ${chartBody}
      </section>
    </div>
  </section>`;
}

function renderInvitationItem(inv: Invitation, now: number, ui: InvitationsViewState): string {
  const state = classifyInvitation(inv, now);
  const revocable = state === "open" || state === "guest_active";
  const isConfirming = revocable && ui.confirm?.kind === "revoke" && ui.confirm.id === inv.id;

  const meta: string[] = [T.meta.created(longDate.format(inv.created))];
  if (state === "open") {
    meta.push(T.meta.expiresAt(longDate.format(inv.expires), formatRemaining(inv.expires, now)));
  } else if (state === "expired") {
    meta.push(T.meta.expiredAt(longDate.format(inv.expires)));
  } else if (state === "revoked") {
    meta.push(T.meta.revokedAt(longDate.format(inv.revoked!)));
  } else if (state === "guest_active") {
    const guestUntil = inv.redeemed! + GUEST_DURATION_MS;
    meta.push(T.meta.redeemedAt(longDate.format(inv.redeemed!)));
    meta.push(T.meta.guestUntil(longDate.format(guestUntil), formatRemaining(guestUntil, now)));
  } else if (state === "guest_expired") {
    const guestUntil = inv.redeemed! + GUEST_DURATION_MS;
    meta.push(T.meta.redeemedAt(longDate.format(inv.redeemed!)));
    meta.push(T.meta.guestExpiredAt(longDate.format(guestUntil)));
  } else if (state === "guest_revoked") {
    meta.push(T.meta.redeemedAt(longDate.format(inv.redeemed!)));
    meta.push(T.meta.revokedAt(longDate.format(inv.revoked!)));
  } else if (state === "registered") {
    if (inv.redeemed !== null) meta.push(T.meta.redeemedAt(longDate.format(inv.redeemed)));
    meta.push(T.meta.registeredAt(longDate.format(inv.registered!)));
  }

  const accountTag =
    state === "registered"
      ? `<span class="invite-item-account">${inv.name ? T.meta.accountName(escapeHtml(inv.name)) : T.meta.accountFallback}</span>`
      : "";

  const actionHtml = revocable
    ? `<div class="invite-item-actions">
        <button type="button" class="btn btn-sm btn-ghost btn-danger-text" data-invite-revoke="${escapeHtml(inv.id)}" aria-expanded="${isConfirming ? "true" : "false"}" ${ui.busy ? "disabled" : ""}>${icon("close")}${state === "guest_active" ? T.revokeGuest : T.revokeOpen}</button>
      </div>`
    : state === "registered"
      ? `<span class="invite-protected">${T.meta.registeredProtected}</span>`
      : "";

  const confirmHtml = isConfirming
    ? `<div class="invite-confirm" role="region" aria-label="${state === "guest_active" ? T.confirmRevokeGuestTitle : T.confirmRevokeOpenTitle}">
        <strong>${icon("warning")}${state === "guest_active" ? T.confirmRevokeGuestTitle : T.confirmRevokeOpenTitle}</strong>
        <p>${state === "guest_active" ? T.confirmRevokeGuestBody : T.confirmRevokeOpenBody}</p>
        <div class="invite-confirm-actions">
          <button type="button" class="btn btn-sm btn-danger" data-invite-confirm="revoke" ${ui.busy ? "disabled" : ""}>${icon("check")}${state === "guest_active" ? T.confirmRevokeGuestAction : T.confirmRevokeOpenAction}</button>
          <button type="button" class="btn btn-sm" data-invite-cancel ${ui.busy ? "disabled" : ""}>${T.cancel}</button>
        </div>
      </div>`
    : "";

  const displayLabel = inv.label.trim();
  return `<li class="invite-item">
    <div class="invite-item-top">
      <div class="invite-item-main">
        <div class="invite-item-title">
          <strong${displayLabel ? "" : ' class="is-untitled"'}>${displayLabel ? escapeHtml(displayLabel) : T.untitled}</strong>
          <span class="invite-status is-${state}">${icon(STATE_ICONS[state])}${T.states[state]}</span>
        </div>
        <div class="invite-item-meta">${accountTag}${meta.map((m) => `<span>${m}</span>`).join("")}</div>
      </div>
      ${actionHtml}
    </div>
    ${confirmHtml}
  </li>`;
}

function renderBatchedList(items: string[]): string {
  let html = "";
  for (
    let start = Math.floor(Math.max(0, items.length - 1) / BATCH_SIZE) * BATCH_SIZE;
    start >= 0;
    start -= BATCH_SIZE
  ) {
    const list = `<ul class="invite-list">${items.slice(start, start + BATCH_SIZE).join("")}</ul>`;
    const rest = items.length - start - BATCH_SIZE;
    html =
      list +
      (rest > 0
        ? `<details class="admin-more"><summary>${T.more(rest)}${icon("chevronDown")}</summary>${html}</details>`
        : "");
  }
  return html;
}

function renderListSection(report: InvitationReport, stats: InvitationStats, ui: InvitationsViewState): string {
  const filterCounts: Record<InvitationFilter, number> = {
    all: stats.total,
    open: stats.counts.open,
    guest: stats.activeGuests,
    registered: stats.counts.registered,
    ended: stats.endedTotal,
  };
  const filterButtons = (["all", "open", "guest", "registered", "ended"] as const)
    .map(
      (key) =>
        `<button type="button" class="invite-filter${ui.filter === key ? " is-active" : ""}" data-invite-filter="${key}" aria-pressed="${ui.filter === key ? "true" : "false"}">${T.filters[key]} <span class="num">(${formatNumber(filterCounts[key])})</span></button>`,
    )
    .join("");

  const sorted = [...report.invitations].sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
  const filtered = sorted.filter((inv) => matchesFilter(classifyInvitation(inv, report.now), ui.filter));

  const listHtml =
    stats.total === 0
      ? `<p class="admin-hint">${icon("info")}<span>${T.emptyAll}</span></p>`
      : filtered.length === 0
        ? `<p class="admin-hint">${icon("info")}<span>${T.emptyFilter}</span></p>`
        : renderBatchedList(filtered.map((inv) => renderInvitationItem(inv, report.now, ui)));

  return `<section aria-labelledby="invite-list-title">
    <h3 id="invite-list-title">${T.listTitle}</h3>
    <p class="admin-scope">${T.listNote}</p>
    <div class="invite-filters" role="group" aria-label="${T.listTitle}">${filterButtons}</div>
    ${listHtml}
  </section>`;
}

/** Pure HTML render of the full invitations dashboard. */
export function renderInvitationsView(report: InvitationReport, ui: InvitationsViewState): string {
  const stats = computeInvitationStats(report);
  const banner = ui.error
    ? `<p class="invite-banner is-error" role="alert">${icon("warning")}<span>${escapeHtml(ui.error)}</span></p>`
    : ui.status
      ? `<p class="invite-banner is-status" role="status">${icon("check")}<span>${escapeHtml(ui.status)}</span></p>`
      : "";

  return `<div class="invites" aria-busy="${ui.busy ? "true" : "false"}">
    <header class="invite-head">
      <h3>${T.title}</h3>
      <button type="button" class="btn" data-invite-refresh ${ui.busy ? "disabled" : ""}>${icon("rotateRight")}${ui.busy ? T.refreshing : T.refresh}</button>
    </header>
    ${banner}
    ${ui.secret ? renderSecretCard(ui.secret, ui.origin) : ""}
    <div class="invite-controls">
      ${renderModeCard(report, ui)}
      ${renderCreateCard(ui)}
    </div>
    ${renderOverview(stats)}
    ${renderListSection(report, stats, ui)}
  </div>`;
}

const activeCleanup = new WeakMap<HTMLElement, () => void>();

async function copyTextWithFallback(value: string, input: HTMLInputElement | null): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall back to selecting the readonly input and execCommand.
    }
  }
  if (input) {
    try {
      input.focus();
      input.select();
      input.setSelectionRange?.(0, value.length);
    } catch {
      // Ignore focus/selection errors in restricted environments.
    }
  }
  if (typeof document !== "undefined" && typeof document.execCommand === "function") {
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
  return false;
}

/** Mount and manage the invitations admin panel inside Hafenamt. Safe to call repeatedly on tab changes. */
export function mountInvitations(panel: HTMLElement, user: User, denied: (error: unknown) => boolean): () => void {
  activeCleanup.get(panel)?.();

  let disposed = false;
  let turn = 0;
  let report: InvitationReport | null = null;
  const ui: InvitationsViewState = {
    busy: false,
    error: null,
    status: null,
    filter: "all",
    draftLabel: "",
    draftDays: 7,
    confirm: null,
    secret: null,
    origin: typeof location !== "undefined" ? location.origin : "",
  };

  const isAlive = (requestTurn?: number) =>
    !disposed && panel.isConnected && (requestTurn === undefined || requestTurn === turn);

  const render = () => {
    if (!isAlive()) return;
    if (!report) return;
    ui.origin = typeof location !== "undefined" ? location.origin : "";
    panel.innerHTML = renderInvitationsView(report, ui);
  };

  const clearSecret = () => {
    if (!ui.secret) return;
    ui.secret = null;
    if (isAlive() && report) render();
  };

  const onVisibilityChange = () => {
    if (!panel.isConnected) {
      cleanup();
      return;
    }
    if (typeof document !== "undefined" && document.hidden) clearSecret();
  };
  const onPageHide = () => {
    if (!panel.isConnected) {
      cleanup();
      return;
    }
    clearSecret();
  };

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", onPageHide);
  }

  const cleanup = () => {
    disposed = true;
    turn++;
    ui.secret = null;
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("pagehide", onPageHide);
    }
  };
  activeCleanup.set(panel, cleanup);

  const load = async (initial: boolean) => {
    if (ui.busy && !initial) return;
    const reqTurn = ++turn;
    ui.busy = true;
    ui.error = null;
    if (!initial) {
      ui.secret = null;
      ui.confirm = null;
      ui.status = null;
      render();
    } else {
      panel.innerHTML = `<div class="invites"><p role="status">${T.loading}</p></div>`;
    }
    try {
      const data = await request<InvitationReport>("admin/invitations", "GET", undefined, user);
      if (!isAlive(reqTurn)) return;
      report = data;
      ui.busy = false;
      render();
    } catch (error) {
      if (!isAlive(reqTurn)) return;
      if (denied(error)) return;
      ui.busy = false;
      if (!report) {
        panel.innerHTML = `<div class="invites"><p class="invite-banner is-error" role="alert">${icon("warning")}<span>${T.errorLoad}</span></p><div><button type="button" class="btn" data-invite-retry>${icon("rotateRight")}${T.retry}</button></div></div>`;
      } else {
        ui.error = T.errorRefresh;
        render();
      }
    }
  };

  const syncDraftFromDom = () => {
    const labelInput = panel.querySelector<HTMLInputElement>("[data-invite-label]");
    if (labelInput) ui.draftLabel = labelInput.value;
    const checkedDays = panel.querySelector<HTMLInputElement>('input[name="invite-days"]:checked');
    if (checkedDays) {
      const parsed = Number(checkedDays.value) as InvitationDays;
      if (VALID_DAYS.has(parsed)) ui.draftDays = parsed;
    }
  };

  const handleCreate = async () => {
    if (ui.busy || !report) return;
    syncDraftFromDom();
    const label = normalizeInviteLabel(ui.draftLabel);
    const days = ui.draftDays;
    const previousIds = new Set(report.invitations.map((inv) => inv.id));
    const reqTurn = ++turn;
    ui.busy = true;
    ui.error = null;
    ui.status = null;
    ui.confirm = null;
    render();
    try {
      const next = await request<InvitationMutationResponse>(
        "admin/invitations",
        "POST",
        { op: "create", label, days },
        user,
      );
      if (!isAlive(reqTurn)) return;
      const createdInvite =
        next.invitations.find((inv) => !previousIds.has(inv.id)) ??
        [...next.invitations].sort((a, b) => b.created - a.created)[0] ??
        null;
      report = { closed: next.closed, now: next.now, invitations: next.invitations };
      ui.busy = false;
      ui.draftLabel = "";
      if (ui.filter !== "all" && ui.filter !== "open") ui.filter = "all";
      ui.status = T.createdStatus;
      ui.secret =
        typeof next.code === "string" && next.code.length > 0
          ? { code: next.code, label, id: createdInvite?.id ?? null, feedback: null, feedbackKind: "ok" }
          : null;
      render();
    } catch (error) {
      if (!isAlive(reqTurn)) return;
      if (denied(error)) return;
      ui.busy = false;
      ui.error = T.errorAction;
      render();
    }
  };

  const handleConfirm = async () => {
    if (ui.busy || !report || !ui.confirm) return;
    syncDraftFromDom();
    const action = ui.confirm;
    const targetInv = action.kind === "revoke" ? report.invitations.find((i) => i.id === action.id) : null;
    const wasGuest = targetInv ? classifyInvitation(targetInv, report.now) === "guest_active" : false;
    const payload =
      action.kind === "mode"
        ? { op: "mode" as const, closed: action.nextClosed }
        : { op: "revoke" as const, id: action.id };

    const reqTurn = ++turn;
    ui.busy = true;
    ui.error = null;
    ui.status = null;
    render();
    try {
      const next = await request<InvitationMutationResponse>("admin/invitations", "POST", payload, user);
      if (!isAlive(reqTurn)) return;
      report = next;
      ui.busy = false;
      ui.confirm = null;
      if (action.kind === "revoke" && ui.secret?.id === action.id) {
        ui.secret = null;
      }
      ui.status =
        action.kind === "mode"
          ? next.closed
            ? T.modeSavedClosed
            : T.modeSavedOpen
          : wasGuest
            ? T.revokedGuestStatus
            : T.revokedOpenStatus;
      render();
    } catch (error) {
      if (!isAlive(reqTurn)) return;
      if (denied(error)) return;
      ui.busy = false;
      ui.error = T.errorAction;
      render();
    }
  };

  const handleCopy = async (kind: "link" | "code") => {
    if (!ui.secret) return;
    const value = kind === "link" ? buildInviteLink(ui.secret.code, ui.origin) : ui.secret.code;
    const selector = kind === "link" ? "[data-invite-link]" : "[data-invite-code]";
    const input = panel.querySelector<HTMLInputElement>(selector);
    const copied = await copyTextWithFallback(value, input);
    if (!isAlive() || !ui.secret) return;
    ui.secret.feedback = copied ? (kind === "link" ? T.copiedLink : T.copiedCode) : T.copyFallback;
    ui.secret.feedbackKind = copied ? "ok" : "fallback";
    const feedbackEl = panel.querySelector<HTMLElement>("[data-invite-copy-feedback]");
    if (feedbackEl) {
      feedbackEl.textContent = ui.secret.feedback;
      feedbackEl.classList.toggle("is-fallback", !copied);
    }
    if (!copied && input) {
      try {
        input.focus();
        input.select();
        input.setSelectionRange?.(0, value.length);
      } catch {
        // Ignore in non-focusable environments.
      }
    }
  };

  panel.oninput = (event) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.hasAttribute("data-invite-label")) return;
    const input = target as HTMLInputElement;
    ui.draftLabel = input.value;
    const counter = panel.querySelector<HTMLElement>("[data-invite-count]");
    if (counter) counter.textContent = T.labelCount(normalizeInviteLabel(input.value).length, MAX_INVITE_LABEL);
  };

  panel.onchange = (event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target || target.name !== "invite-days") return;
    const parsed = Number(target.value) as InvitationDays;
    if (VALID_DAYS.has(parsed)) ui.draftDays = parsed;
  };

  panel.onsubmit = (event) => {
    const form = (event.target as Element | null)?.closest("[data-invite-form]");
    if (!form) return;
    event.preventDefault();
    void handleCreate();
  };

  panel.onclick = (event) => {
    const rawTarget = event.target as Element | null;
    if (!rawTarget) return;

    const secretInput = rawTarget.closest<HTMLInputElement>("[data-invite-link],[data-invite-code]");
    if (secretInput) {
      secretInput.select?.();
      return;
    }

    const btn = rawTarget.closest<HTMLButtonElement>("button");
    if (!btn || btn.disabled) return;

    if (btn.hasAttribute("data-invite-retry")) {
      void load(true);
      return;
    }
    if (btn.hasAttribute("data-invite-refresh")) {
      void load(false);
      return;
    }
    if (btn.hasAttribute("data-invite-dismiss")) {
      ui.secret = null;
      render();
      return;
    }
    const copyKind = btn.getAttribute("data-invite-copy");
    if (copyKind === "link" || copyKind === "code") {
      void handleCopy(copyKind);
      return;
    }
    const filterKey = btn.getAttribute("data-invite-filter") as InvitationFilter | null;
    if (filterKey && ["all", "open", "guest", "registered", "ended"].includes(filterKey)) {
      syncDraftFromDom();
      ui.filter = filterKey;
      render();
      return;
    }
    if (btn.hasAttribute("data-invite-mode")) {
      if (ui.busy || !report) return;
      syncDraftFromDom();
      ui.error = null;
      ui.status = null;
      ui.confirm = ui.confirm?.kind === "mode" ? null : { kind: "mode", nextClosed: !report.closed };
      render();
      if (ui.confirm) panel.querySelector<HTMLElement>("[data-invite-confirm]")?.focus?.();
      return;
    }
    const revokeId = btn.getAttribute("data-invite-revoke");
    if (revokeId !== null) {
      if (ui.busy || !report) return;
      const inv = report.invitations.find((item) => item.id === revokeId);
      if (!inv || !canRevokeInvitation(inv, report.now)) return;
      syncDraftFromDom();
      ui.error = null;
      ui.status = null;
      ui.confirm =
        ui.confirm?.kind === "revoke" && ui.confirm.id === revokeId ? null : { kind: "revoke", id: revokeId };
      render();
      if (ui.confirm) panel.querySelector<HTMLElement>("[data-invite-confirm]")?.focus?.();
      return;
    }
    if (btn.hasAttribute("data-invite-cancel")) {
      if (ui.busy) return;
      syncDraftFromDom();
      ui.confirm = null;
      render();
      return;
    }
    if (btn.hasAttribute("data-invite-confirm")) {
      void handleConfirm();
    }
  };

  void load(true);
  return () => {
    if (activeCleanup.get(panel) !== cleanup) return;
    cleanup();
    activeCleanup.delete(panel);
    panel.oninput = panel.onchange = panel.onsubmit = panel.onclick = null;
    panel.replaceChildren();
  };
}

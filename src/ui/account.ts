import { region } from "../i18n/locale.ts";
import { recordingLink } from "./recording.ts";
import { PLAY } from "../i18n/playtest.ts";
import { missionIndex } from "../engine/destinations.ts";
import { C } from "../i18n/campaign.ts";
import { frontierSettings } from "../engine/frontiers.ts";
import { FRONTIER_SHAPES } from "../i18n/frontier.ts";
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import type { AccountView } from "../account/profile.ts";
import { ISLANDS, rankFor, xpFor, type Progress } from "../engine/voyages.ts";
import { ACCOUNT as T } from "../i18n/account.ts";
import { islandName, rankName } from "../i18n/atlas.ts";
import { DE } from "../i18n/de.ts";
import { escapeHtml } from "./format.ts";
import { icon, type IconName } from "./icons.ts";

export type AccountAction = "recording" | "trial" | "playtest" | "admin" | "login" | "register" | "sync" | "logout" | "delete" | "cloud" | "device";
export type Confirmation = "delete" | "cloud" | "device";
export const home = "https://hafenkrone.heer.family";

export function renderCompass(seed: number, progress: Progress, account: AccountView, points = 0): string {
  const map = frontierSettings(seed);
  const id = missionIndex(seed);
  const title = id !== null ? C.name(id) : map ? FRONTIER_SHAPES[map.shape].name : ISLANDS.some((i) => i.seed === seed) ? islandName(seed) : T.extra;
  const name = account.user?.name ?? T.guest;
  const warn = ["conflict", "expired", "failed", "tooLarge", "offline"].includes(account.status);
  return `<nav class="voyage-bar bar" aria-label="${T.maps}">
    <button class="voyage-map" data-action="open-modal" data-modal="atlas" data-tab="maps" title="${T.maps}">
      ${icon("compass")}<span><small>${T.maps}</small><strong>${escapeHtml(title)}</strong></span>
    </button>
    <button data-action="open-modal" data-modal="atlas" data-tab="medals" aria-label="${T.medals}" title="${T.medals}">
      ${icon("star")}<span>${T.xp(xpFor(progress))}</span>
    </button>
    <button class="voyage-research ${points > 0 ? "can-discover" : ""}" data-action="open-modal" data-modal="discoveries" title="${DE.ui.discoveryHint(points)}" aria-label="${DE.ui.discoveryHint(points)}">
      ${icon("sparkle")}<span><small>${DE.ui.knowledge}</small>${points}</span>
    </button>
    ${account.trial ? `<button class="trial-button" data-action="account" data-command="trial">${PLAY.label}</button>` : `<button class="voyage-user ${warn ? "is-warning" : ""}" data-action="open-modal" data-modal="account" title="${T.title}" aria-label="${T.title}">
      ${icon(warn ? "warning" : "people")}<span>${escapeHtml(name)}</span>
    </button>`}
  </nav>`;
}

function button(action: string, label: string, symbol: IconName, style = "") {
  return `<button class="btn ${style}" data-action="account" data-command="${action}">${icon(symbol)}${label}</button>`;
}

export function renderAccount(view: AccountView, progress: Progress, confirm: Confirmation | null): string {
  const { user, status, busy, updatedAt } = view;
  let content = "";
  const login = button("login", T.login, "anchor", "btn-teal");
  if (busy) {
    content = `<p role="status">${T.waiting}</p>`;
  } else if (confirm) {
    content = `<p>${confirm === "delete" ? T.removeQuestion : T.choose}</p>
      <div class="row">${button("cancel", DE.ui.cancel, "close")}${button(confirm, confirm === "delete" ? T.remove : T.confirm, "check", "btn-danger")}</div>`;
  } else if (user) {
    const controls =
      status === "conflict"
        ? button("cloud", T.cloud, "download", "btn-teal") + button("device", T.device, "upload")
        : status === "expired"
          ? login
          : button("sync", T.save, "save", "btn-teal");
    content = `<div class="account-id">${icon("anchor")}<div><h3>${escapeHtml(user.name)}</h3>
      <span>${rankName(rankFor(progress))} · ${T.xp(xpFor(progress))}</span></div></div>
      <p class="account-status">${T.status[status]}${updatedAt ? `<br><small>${T.online(new Date(updatedAt).toLocaleString(region))}</small>` : ""}</p>
      ${status==="tooLarge" ? "" : `<p>${status === "conflict" ? T.conflict : status === "expired" ? T.expired : T.syncNote}</p>`}
      ${status==="expired" ? "" : (user.admin ? button("admin", PLAY.office, "compass", "btn-teal") : "") + button("playtest",PLAY.share,"book")}
      ${controls}${button("logout", T.logout, "ship")}
      ${status !== "expired" ? button("delete", T.remove, "trash", "btn-ghost btn-danger-text") : ""}`;
  } else if (location.origin !== home && location.origin !== "https://hafenkrone-next.heer.family" && location.hostname !== "localhost") {
    content = `<p>${T.canonical}</p><a class="btn btn-teal" href="${home}">hafenkrone.heer.family</a>`;
  } else if (!browserSupportsWebAuthn()) {
    content = `<p>${T.unsupported}</p>`;
  } else {
    content = `<p>${T.intro}</p>${login}
      <h3 class="section-title">${T.create}</h3>
      <label>${T.label}<input id="captain-name" maxlength="28" autocomplete="nickname" placeholder="${T.placeholder}"></label>
      <p class="small muted">${T.note}</p>${button("register", T.register, "star")}`;
  }
  return `<div class="modal-backdrop" data-action="close-modal-bg">
    <div class="modal account-modal" role="dialog" aria-modal="true" aria-labelledby="account-title">
      <header class="modal-head"><span class="modal-emblem">${icon("anchor")}</span><h2 id="account-title">${T.title}</h2>
      <button class="icon-btn icon-btn-light" data-action="open-modal" data-modal="" aria-label="${DE.ui.close}" ${busy ? "disabled" : ""}>${icon("close")}</button></header>
      <div class="modal-body" data-scroll-key="account">${content}${recordingLink()}<p class="account-note muted small">${T.privacy}</p></div>
    </div></div>`;
}

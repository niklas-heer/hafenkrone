import { browseRecordings } from "./recordingBrowser.ts";
import { recordingSettings } from "./recording.ts";
import { R } from "../i18n/recording.ts";
import type { Recorder } from "../recording/recorder.ts";
import { ApiError, request, type User } from "../account/profile.ts";
import { examples, type AdminReport, type SharingSettings } from "../account/insights.ts";
import type { GameState } from "../engine/types.ts";
import { ACCOUNT } from "../i18n/account.ts";
import { PLAY as T } from "../i18n/playtest.ts";
import { DE } from "../i18n/de.ts";
import { escapeHtml } from "./format.ts";
import { icon } from "./icons.ts";

export function panel(title: string, wide = false) {
  const box = document.createElement("dialog");
  box.className = "playtest-panel" + (wide ? " playtest-wide" : "");
  box.ariaLabel = title;
  box.innerHTML = `<header class="modal-head"><span class="modal-emblem">${icon("anchor")}</span><h2>${title}</h2>
    <button class="icon-btn icon-btn-light" aria-label="${DE.ui.close}" autofocus>${icon("close")}</button></header>
    <div class="playtest-scroll"><p role="status">${T.load}</p></div>`;
  document.body.append(box);
  box.querySelector("button")!.onclick = () => box.close();
  box.onclose = () => box.remove();
  // Discard private data even if the previous page enters the back-forward cache.
  const forget = () => box.close();
  window.addEventListener("pagehide", forget, { once: true });
  box.addEventListener("close", () => window.removeEventListener("pagehide", forget));
  box.showModal();
  return { box, body: box.querySelector<HTMLElement>(".playtest-scroll")! };
}

export function showRecording(recorder: Recorder, user: User | null, onDenied: Denied) {
  const { box, body } = panel(R.title);
  recordingSettings(recorder, user ? () => showPlaytest(user, onDenied) : null, box, body);
}

type Denied = (status: number) => void;

function denied(error: unknown, box: HTMLDialogElement, onDenied: Denied) {
  if (!box.open) return true;
  if (!(error instanceof ApiError) || ![401, 403, 428].includes(error.status)) return false;
  const finish = () => {
    box.close();
    onDenied(error.status);
  };
  if (error.status === 428) {
    const body = box.querySelector<HTMLElement>(".playtest-scroll")!;
    body.innerHTML = `<p>${T.renew}</p><button class="btn btn-teal">${ACCOUNT.login}</button>`;
    body.querySelector("button")!.onclick = finish;
  } else finish();
  return true;
}

export function showReport(user: User, onDenied: Denied) {
  const { box, body } = panel(T.office, true);
  const openSession = browseRecordings(body, user, (error) => denied(error, box, onDenied));
  let unmount: (() => void) | undefined;
  const clearInvitations = () => {
    unmount?.();
    unmount = undefined;
  };
  box.addEventListener("close", clearInvitations, { once: true });
  body.addEventListener("change", async (event) => {
    const tab = event.target as HTMLInputElement;
    if (tab.name !== "admin-view") return;
    clearInvitations();
    if (tab.id !== "admin-view-invites") return;
    const panel = body.querySelector<HTMLElement>("#invitation-report")!;
    panel.textContent = T.load;
    try {
      const { mountInvitations } = await import("./invitations.ts");
      if (box.open && panel.isConnected && tab.checked && !unmount)
        unmount = mountInvitations(panel, user, (error) => denied(error, box, onDenied));
    } catch {
      panel.textContent = T.error;
    }
  });
  async function load(offset: number) {
    body.innerHTML = `<p role="status">${T.load}</p>`;
    try {
      const [data, ui, { mountOverview }] = await Promise.all([
        request<AdminReport>("admin?offset=" + offset, "GET", undefined, user),
        import("./admin.ts"),
        import("./overview.ts"),
      ]);
      if (!box.open) return;
      body.innerHTML = ui.renderAdmin(data);
      body.scrollTop = 0;
      // Paging through accounts keeps that list in view.
      if (offset) body.querySelector<HTMLInputElement>("#admin-view-report")!.checked = true;
      void mountOverview(body.querySelector<HTMLElement>("#play-overview")!, user, data, openSession,
        (error) => denied(error, box, onDenied), T.error);
    } catch (error) {
      if (denied(error, box, onDenied)) return;
      body.innerHTML = `<p role="alert">${T.error}</p><button class="btn" data-admin-page="${offset}">${T.again}</button>`;
    }
  }
  body.onclick = (event) => {
    const target = (event.target as Element).closest<HTMLElement>("[data-admin-page],[data-example]");
    if (!target) return;
    const { adminPage, example } = target.dataset;
    if (adminPage !== undefined) void load(Number(adminPage));
    else if (example && examples.some((e) => e === example))
      window.open("/?spielprobe=" + encodeURIComponent(example), "_blank", "noopener");
  };
  document.addEventListener(
    "visibilitychange",
    function hide() {
      if (document.hidden) {
        body.replaceChildren();
        box.close();
      }
      if (!box.open) document.removeEventListener("visibilitychange", hide);
    },
    { signal: untilClosed(box) },
  );
  void load(0);
}

function untilClosed(box: HTMLDialogElement) {
  const controller = new AbortController();
  box.addEventListener("close", () => controller.abort(), { once: true });
  return controller.signal;
}

export function showPlaytest(user: User, onDenied: Denied) {
  const { box, body } = panel(T.share);
  let draft: string | undefined;
  async function update(change?: Partial<SharingSettings>) {
    body.querySelectorAll("button,textarea").forEach((el) => el.setAttribute("disabled", ""));
    try {
      const data = await request<SharingSettings>("playtest", change ? "PUT" : "GET", change, user);
      if (!box.open) return;
      const message = change?.feedback !== undefined ? (change.feedback ? T.sent : T.removed) : "";
      if (change?.feedback !== undefined) draft = undefined;
      body.innerHTML = `<h3>${T.privacy}</h3><strong role="status">${data.sharing ? T.sharing : T.private}</strong>
        <p>${T.details}</p><button class="btn" data-share>${data.sharing ? T.disable : T.enable}</button>
        <h3>${T.heading}</h3>
        <label>${T.question}<textarea rows="4" maxlength="1000"></textarea></label>
        <p class="muted small">${T.note}</p>
        <div class="row"><button class="btn btn-teal" data-send>${data.feedback ? T.update : T.send}</button>
        ${data.feedback ? `<button class="btn btn-ghost" data-clear>${T.remove}</button>` : ""}</div>
        <p role="status">${message}</p>`;
      const text = body.querySelector("textarea")!;
      const send = body.querySelector<HTMLButtonElement>("[data-send]")!;
      text.value = draft ?? data.feedback;
      const validate = () => {
        send.disabled = !text.value.trim() || text.value.trim() === data.feedback;
      };
      text.oninput = () => {
        draft = text.value;
        validate();
      };
      validate();
      send.onclick = () => void update({ feedback: text.value.trim() });
      const clear = body.querySelector<HTMLButtonElement>("[data-clear]");
      if (clear) clear.onclick = () => void update({ feedback: "" });
      body.querySelector<HTMLButtonElement>("[data-share]")!.onclick = () => void update({ sharing: !data.sharing });
    } catch (error) {
      if (denied(error, box, onDenied)) return;
      body.innerHTML = `<p role="alert">${T.error}</p><button class="btn">${T.again}</button>`;
      body.querySelector("button")!.onclick = () => void update(change);
    }
  }
  void update();
}

export function sampleControls(island: "harbour" | "town" | "rush", language: string) {
  const { body } = panel(T.controls);
  const webgl = new URLSearchParams(location.search).get("engine") === "webgl";
  const rust = document.documentElement.dataset.renderer === "Rust · WebGPU";
  const url = (name: string, classic: boolean) => {
    const query = new URLSearchParams({ lang: language, island: name });
    const perf = document.querySelector<HTMLElement>(".frame-meter")?.dataset.mode;
    if (perf === "fps" || perf === "bar" || perf === "details") query.set("perf", perf);
    if (classic) query.set("engine", "webgl");
    return "?" + escapeHtml(query.toString());
  };
  const islands = [
    ["harbour", "kontor", T.harbour],
    ["town", "windmill", T.town],
    ["rush", "market", T.rush],
  ] as const;
  body.innerHTML = `<h3>${T[island]} · ${rust ? "Rust · WebGPU" : "WebGL"}</h3>
    <p>${T.temp}</p>
    <a class="btn" data-measure href="${url("rush", webgl)}&amp;measure=1">${T.measure} · 72 s</a>
    <nav class="sample-islands">${islands.map(([name, art, label]) =>
      `<a class="btn ${name === island ? "btn-teal" : ""}" href="${url(name, webgl)}">
        <img alt="" width="44" height="44" src="/sprites/${art}.webp">
        <span>${label}${name === island ? " · " + T.reset : ""}</span></a>`).join("")}</nav>
    <div class="row">
      ${rust || (webgl && "gpu" in navigator && navigator.gpu) ? `<a class="btn" href="${url(island, rust)}">${T.compare(rust ? "WebGL" : "Rust · WebGPU")}</a>` : ""}
      <a class="btn" href="/?lang=${language}">${T.retry}</a>
    </div>`;
}

export function trialControls(state: GameState, apply: () => void) {
  const { box, body } = panel(T.controls);
  const keys = ["gold", "wood", "tools", "fish", "cloth", "bread", "cider"] as const;
  body.innerHTML = `<p>${T.temp}</p><p>${T.stock}</p><form><fieldset><legend>${T.adjust}</legend>
    ${keys
      .map(
        (key) => `<label>${escapeHtml(key === "gold" ? DE.ui.gold : DE.goods[key])}
      <input type="number" inputmode="numeric" name="${key}" min="0" max="${key === "gold" ? 9999999 : 9999}" required
        value="${Math.floor(key === "gold" ? state.gold : state.goods[key])}"></label>`,
      )
      .join("")}</fieldset>
    <button class="btn btn-teal">${T.apply}</button></form>
    <div class="row"><button class="btn" data-reset>${T.reset}</button><button class="btn" data-exit>${T.exit}</button></div>`;
  body.querySelector("form")!.onsubmit = (event) => {
    event.preventDefault();
    const values = new FormData(body.querySelector("form")!);
    if (
      keys.some((key) => {
        const n = Number(values.get(key));
        return !Number.isInteger(n) || n < 0 || n > (key === "gold" ? 9999999 : 9999);
      })
    )
      return;
    for (const key of keys) {
      const value = Number(values.get(key));
      if (key === "gold") state.gold = value;
      else state.goods[key] = value;
    }
    box.close();
    apply();
  };
  body.querySelector<HTMLButtonElement>("[data-reset]")!.onclick = () => location.reload();
  body.querySelector<HTMLButtonElement>("[data-exit]")!.onclick = () => {
    window.close();
    if (!window.closed) location.replace("/");
  };
}

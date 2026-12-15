import { R } from "../i18n/recording.ts";
import type { Recorder } from "../recording/recorder.ts";

export function recordingLink() {
  return `<button class="btn btn-ghost recording-link" data-action="account" data-command="recording">
    <span class="is-off">${R.invite}</span><span class="is-on">${R.active}</span></button>`;
}

export function recordingSettings(recorder: Recorder, openDaily: (() => void) | null, box: HTMLDialogElement, body: HTMLElement) {
  body.classList.add("recording-choice");
  const render = (notice = "") => {
    const active = recorder.enabled;
    body.innerHTML = `<div><h3>${active ? R.active : R.heading}</h3>
      <p data-session-status>${active ? R.session[recorder.sessionStatus] : R.intro}</p></div>
      <p>${openDaily ? R.captain : R.guest}</p><p>${R.events}</p>
      ${
        active
          ? `<strong>${recorder.worlds ? R.withWorld : R.withoutWorld}</strong>`
          : recorder.deleting
            ? ""
            : `<label class="recording-world"><input type="checkbox" data-worlds>${R.world}</label>`
      }
      ${!active || recorder.worlds ? `<p>${R.worldText}</p>` : ""}
      <p class="muted small">${R.duration}</p>
      <strong role="status">${recorder.deleting ? R.pending : notice}</strong>
      ${active && recorder.worlds && recorder.canSend ? `<button class="btn btn-teal" data-checkpoint>${R.checkpoint}</button>` : ""}
      ${active && openDaily ? `<button class="btn" data-daily>${R.daily}</button>` : ""}
      ${
        active || recorder.deleting
          ? `<button class="btn btn-ghost btn-danger-text" data-stop>${recorder.deleting ? R.retry : R.stop}</button>`
          : `<div class="row"><button class="btn" data-skip>${R.cancel}</button>
          <button class="btn btn-teal" data-join>${R.start}</button></div>`
      }`;
  };
  render();
  // Another tab can withdraw consent, and an offline deletion can finish
  // while this dialog is still open. Keep the controls in sync.
  const lifetime = new AbortController();
  box.addEventListener("close", () => lifetime.abort(), { once: true });
  const options = { signal: lifetime.signal };
  let deleting = recorder.deleting;
  recorder.addEventListener("change", () => {
    const deleted = deleting && !recorder.deleting && !recorder.enabled;
    deleting = recorder.deleting;
    if (box.open && !body.querySelector("button:disabled")) render(deleted ? R.deleted : "");
  }, options);
  recorder.addEventListener("ready", () => {
    if (box.open && recorder.enabled) body.querySelector("[data-session-status]")!.textContent = R.session[recorder.sessionStatus];
    if (box.open && recorder.worlds && recorder.canSend && !body.querySelector("[data-checkpoint],button:disabled"))
      render();
  }, options);
  body.onclick = async (e) => {
    const el = (e.target as Element).closest("button");
    if (!el || el.disabled) return;
    const d = el.dataset;
    if ("skip" in d) return box.close();
    if ("daily" in d && openDaily) {
      box.close();
      return openDaily();
    }
    body.querySelectorAll("button,input").forEach((b) => b.setAttribute("disabled", ""));
    body.querySelector("[role=status]")!.textContent = R.loading;
    let message = "";
    try {
      if ("join" in d) await recorder.join(!!body.querySelector<HTMLInputElement>("[data-worlds]")?.checked);
      if ("stop" in d) {
        await recorder.stop();
        message = R.deleted;
      }
      if ("checkpoint" in d) message = (await recorder.sendNow()) ? R.sent : R.failed;
    } catch {
      message = R.failed;
    }
    if (box.open) {
      render(message);
      body.scrollTop = "join" in d && recorder.enabled ? 0 : body.scrollHeight;
    }
  };
}

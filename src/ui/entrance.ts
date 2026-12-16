import { languagePicker, switchLanguage } from "./language.ts";
import "../styles/entrance.css";
import { ENTRANCE as T } from "../i18n/entrance.ts";
import { productionGame } from "../metrics.ts";

import { R } from "../i18n/recording.ts";
import { read, removeGrant, storageKey } from "../recording/grant.ts";

export interface EntranceOptions {
  open?: boolean;
  code: string;
  offline: boolean;
  login: () => Promise<void>;
  redeem: (code: string) => Promise<void>;
  retry: () => void;
}

/** Reads a code on its own or from an invitation link, even inside a pasted message. */
export function parseInvite(text: string): string | null {
  const value = text.trim();
  if (/^[\w-]{24}$/.test(value)) return value;
  return /[#?&]invite=([\w-]{24})(?![\w-])/.exec(value)?.[1] ?? null;
}

export function entranceError(error: unknown, action: "redeem" | "login", passkeys = true): string {
  const { status, name } = (typeof error === "object" && error !== null ? error : {}) as {
    status?: unknown;
    name?: unknown;
  };
  const E = T.errors;
  if (status === 429) return E.slow;
  if (typeof status === "number" && status >= 500) return E.failed;
  if (action === "redeem") {
    // The server cannot tell a mistyped code from a used or expired one.
    if (status === 400 || status === 404 || status === 410) return E.invalid;
    if (status === 409) return E.admitted;
  } else {
    if (!passkeys) return E.unsupported;
    if (name === "NotAllowedError" || name === "AbortError") return E.cancelled;
    if (status === 401 || status === 404) return E.account;
  }
  // fetch rejects with a TypeError when it gets no response.
  return name === "TypeError" || name === "TimeoutError" || status === 0 ? E.connection : E.failed;
}

const SEAL = `<svg class="entry-seal" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
  <path class="entry-wax" d="M33 3c6-1 9 4 14 6s9 4 10 10 4 9 3 15-5 8-7 13-7 8-12 9-8 5-14 4-8-5-13-8-8-7-8-13-4-9-2-15 6-8 9-13 8-7 20-8Z"/>
  <circle cx="32" cy="32" r="20"/>
  <path class="entry-crown" d="m21 38-2-14 7 6 6-9 6 9 7-6-2 14ZM21 41h22v3H21Z"/>
</svg>`;

function invitation(ready: boolean, open: boolean): string {
  return `<h2>${ready ? T.readyTitle : T.title}</h2>
    <p class="entry-intro">${open ? T.open : ready ? T.ready : T.intro}</p>
    <form novalidate>
      <label for="entry-code">${T.codeLabel}</label>
      <input id="entry-code" data-invite-code type="text" autocomplete="off" autocapitalize="none"
        autocorrect="off" spellcheck="false" enterkeyhint="go" aria-describedby="entry-hint entry-code-error">
      <p class="entry-hint" id="entry-hint">${T.codeHint}</p>
      <p class="entry-error" id="entry-code-error" role="alert"></p>
      <button class="entry-primary" type="submit" data-invite-redeem>${T.redeem}</button>
    </form>
    ${open ? `<button class="entry-secondary" type="button" data-entry-skip>${T.skip}</button>` : ""}
    <ul><li>${T.once}</li><li>${T.guest}</li></ul>
    <section aria-labelledby="entry-account">
      <div><h3 id="entry-account">${T.accountTitle}</h3><p>${T.accountHint}</p></div>
      <button class="entry-secondary" type="button" data-entry-login aria-describedby="entry-login-error">${T.login}</button>
      <p class="entry-error" id="entry-login-error" role="alert"></p>
    </section>`;
}

const OFFLINE = `<h2>${T.offlineTitle}</h2>
  <p class="entry-intro" role="status">${T.offline}</p>
  <button class="entry-primary" type="button" data-entry-retry>${T.retry}</button>
  <p class="entry-hint">${T.offlineSaves}</p>`;

/** Replaces the loading screen. The caller navigates once login or redeem succeeds. */
export function showEntrance(root: HTMLElement, options: EntranceOptions): void {
  root.innerHTML = `<main class="entry" data-entry>
    <div class="entry-layout">
      <header>
        <div class="entry-scene" aria-hidden="true">
          <img class="entry-kontor" src="/sprites/kontor.webp" alt="" width="320" height="320">
          <img class="entry-ship" src="/sprites/trader_ship.webp" alt="" width="320" height="320">
        </div>
        <div class="entry-name"><h1>${T.game}</h1><p>${T.tagline}</p></div>
        ${languagePicker()}
      </header>
      <div class="entry-card">${SEAL}${options.offline ? OFFLINE : invitation(parseInvite(options.code) !== null, !!options.open)}
        ${productionGame() ? `<p class="entry-hint">${T.totals}</p>` : ""}
      </div>
    </div>
  </main>`;

  const picker = root.querySelector<HTMLSelectElement>("[data-language]")!;
  picker.onchange = () => {
    const input = root.querySelector<HTMLInputElement>("[data-invite-code]");
    switchLanguage(picker.value, parseInvite(input?.value ?? options.code));
  };

  // Revoking admission must not strand a guest who wants to erase a playtest.
  const key = storageKey(null);
  const grant = read(key);
  if (grant) {
    const section = document.createElement("section");
    section.innerHTML = `<h3>${T.guestTest}</h3>
      <button class="entry-secondary" type="button" data-entry-stop>${grant.deleting ? R.retry : R.stop}</button>
      <p role="status"></p>`;
    root.querySelector(".entry-card")!.append(section);
    const button = section.querySelector("button")!;
    button.onclick = async () => {
      button.disabled = true;
      const status = section.querySelector("p")!;
      try {
        if (read(key)?.token === grant.token) localStorage.setItem(key, JSON.stringify({ ...grant, deleting: true }));
        if (await removeGrant(key, grant)) {
          status.textContent = R.deleted;
          button.remove();
          return;
        }
      } catch {
        /* Retry without needing an invitation. */
      }
      status.textContent = R.pending;
      button.textContent = R.retry;
      button.disabled = false;
    };
  }
  root.querySelector("[data-entry-skip]")?.addEventListener("click", () => location.reload());
  if (options.offline) {
    root.querySelector("[data-entry-retry]")!.addEventListener("click", () => options.retry());
    return;
  }

  const form = root.querySelector("form")!;
  const input = root.querySelector<HTMLInputElement>("[data-invite-code]")!;
  const redeem = root.querySelector<HTMLButtonElement>("[data-invite-redeem]")!;
  const login = root.querySelector<HTMLButtonElement>("[data-entry-login]")!;
  const codeError = root.querySelector<HTMLElement>("#entry-code-error")!;
  const loginError = root.querySelector<HTMLElement>("#entry-login-error")!;
  let busy = false;
  // The code is untrusted URL input, so it never goes through innerHTML.
  input.value = options.code;

  const clearErrors = () => {
    codeError.textContent = loginError.textContent = "";
    input.removeAttribute("aria-invalid");
  };
  // aria-disabled keeps keyboard focus on the pressed button while the request runs.
  const setBusy = (value: boolean) => {
    busy = value;
    picker.disabled = value;
    input.readOnly = value;
    for (const button of [redeem, login]) button.setAttribute("aria-disabled", String(value));
  };
  const rejectCode = (message: string) => {
    codeError.textContent = message;
    input.setAttribute("aria-invalid", "true");
    input.focus();
  };
  // Runs the callback synchronously: Safari only opens the passkey sheet inside the tap.
  const run = async (
    button: HTMLButtonElement,
    label: string,
    action: () => Promise<void>,
    fail: (error: unknown) => void,
  ) => {
    const idle = button.textContent;
    clearErrors();
    setBusy(true);
    button.textContent = label;
    try {
      await action();
    } catch (error) {
      button.textContent = idle;
      setBusy(false);
      fail(error);
    }
  };

  input.addEventListener("input", clearErrors);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;
    clearErrors();
    const code = parseInvite(input.value);
    if (!code) return rejectCode(input.value.trim() ? T.errors.format : T.errors.empty);
    input.value = code;
    void run(
      redeem,
      T.redeeming,
      () => options.redeem(code),
      (error) => {
        const message = entranceError(error, "redeem");
        if (message === T.errors.invalid) rejectCode(message);
        else codeError.textContent = message;
      },
    );
  });
  login.addEventListener("click", () => {
    if (busy) return;
    void run(login, T.loggingIn, options.login, (error) => {
      loginError.textContent = entranceError(error, "login", "PublicKeyCredential" in window);
    });
  });
}

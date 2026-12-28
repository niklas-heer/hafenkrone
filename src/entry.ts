import "./styles/language.css";
import { isLanguage, language, languageKey, manifestPath, pagePath, pathLanguage } from "./i18n/locale.ts";
import { LANGUAGE } from "./i18n/language.ts";
import { ENTRANCE } from "./i18n/entrance.ts";
import { startAuthentication } from "@simplewebauthn/browser";
import { checkAccess, offlineAccess } from "./account/admission.ts";
import { countVisiblePage } from "./metrics.ts";
import { gameOrigin } from "./site-events.ts";
import { launchProgress, restHarbour, wakeHarbour } from "./ui/launch.ts";

countVisiblePage();
document.title = LANGUAGE.title;
// A saved language or the offline copy can put another language on this page.
// Browsers share the canonical address and install from the manifest.
if (document.documentElement.lang !== language) {
  document.documentElement.lang = language;
  document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href = manifestPath(language);
  document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href = gameOrigin + pagePath(language);
}
document.getElementById("game-canvas")!.setAttribute("aria-label", LANGUAGE.canvas);
document.querySelector("#launch .launch-name span")!.textContent = ENTRANCE.loading;
try {
  // A new browser keeps the language of the address it first opened. Someone who
  // already plays here only changes it with ?lang= or the menu.
  const newcomer = !Object.keys(localStorage).some((key) => key.startsWith("hafenkrone."));
  if (isLanguage(new URLSearchParams(location.search).get("lang")) || (newcomer && pathLanguage(location.pathname)))
    localStorage.setItem(languageKey, language);
} catch { /* The link still selects a language. */ }

// On a cold connection the small ship can arrive before the sea beneath it.
const harbor = document.querySelector<HTMLImageElement>("#launch picture img")!;
const showHarbor = () => {
  harbor.closest(".launch-scene")!.classList.add("ready");
  void wakeHarbour(harbor).catch(() => { /* The still painting remains. */ });
};
if (harbor.naturalWidth) showHarbor();
else harbor.addEventListener("load", showHarbor, { once: true });

async function post<T>(path: string, data: unknown): Promise<T> {
  const res = await fetch("/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Object.assign(Error("Admission failed"), { status: res.status });
  return res.json();
}

async function start(pendingCode = "") {
  const launch = document.getElementById("launch")!;
  launch.hidden = false;
  if (import.meta.env.DEV) return import("./main.ts");
  // Fragments stay out of request URLs. Opening a link alone never spends it.
  const hash = new URLSearchParams(location.hash.slice(1));
  const code = hash.get("invite") ?? pendingCode;
  if (hash.has("invite")) history.replaceState(null, "", location.pathname + location.search);
  const trial = new URLSearchParams(location.search).has("spielprobe");
  let access;
  try {
    access = await checkAccess(!trial);
  } catch {
    // A server error or a denied online check must never turn into guest play.
    if (!trial && !navigator.onLine && offlineAccess(Date.now())) return play();
  }
  if (access?.allowed && (!code || access.account || access.guest)) return play();
  const { showEntrance } = await import("./ui/entrance.ts");
  const root = document.getElementById("hud-root")!;
  launch.hidden = true;
  restHarbour();
  document.getElementById("game-canvas")!.hidden = true;
  showEntrance(root, {
    code,
    open: access?.allowed,
    offline: !access,
    retry() {
      void start(code).catch(() => location.reload());
    },
    async login() {
      const credential = await startAuthentication({ optionsJSON: await post("login/options", {}) });
      await post("login/verify", credential);
      location.reload();
    },
    async redeem(value) {
      await post("invitation", { code: value });
      location.reload();
    },
  });
}

async function play() {
  // Register only after admission. The production Worker protects the main
  // module separately even if someone skips this page.
  document.getElementById("game-canvas")!.hidden = false;
  launchProgress(0.08);
  await import("./main.ts");
}

// An invitation opened in the current tab may be a fragment-only navigation.
window.addEventListener("hashchange", () => {
  if (new URLSearchParams(location.hash.slice(1)).has("invite")) location.reload();
});

void start().catch(() => {
  // A rollout can remove a chunk while this page is loading.
  document.getElementById("launch")?.remove();
  const root = document.getElementById("hud-root")!;
  const retry = document.createElement("button");
  retry.textContent = ENTRANCE.retry;
  retry.onclick = () => location.reload();
  const notice = document.createElement("div");
  notice.className = "voyage-loading";
  notice.append(ENTRANCE.offlineTitle, retry);
  root.replaceChildren(notice);
});

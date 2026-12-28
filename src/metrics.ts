import { gameOrigin, type Audience, type GameEvent } from "./site-events.ts";

// Keep website totals independent of accounts, saves and voluntary playtests.
const attempted = new Set<GameEvent>();

export function productionGame(): boolean {
  return typeof location !== "undefined" && location.origin === gameOrigin &&
    !new URLSearchParams(location.search).has("spielprobe");
}

/** Sends the action and whether a guest, a captain or the owner played. Nothing else leaves the browser. */
export async function count(action: GameEvent, who?: Audience): Promise<void> {
  try {
    if (!productionGame() || attempted.has(action) || !navigator.onLine || navigator.webdriver ||
      navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl)
      return;
    attempted.add(action);
    await fetch("/_events/" + action + (who ? "/" + who : ""), {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { "X-Site-Event": "1" },
      redirect: "error",
      keepalive: true,
    });
  } catch {
    // Nothing to save or retry when counting is unavailable.
  }
}

export function countVisiblePage() {
  function visible() {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", visible);
    void count("view");
  }
  document.addEventListener("visibilitychange", visible);
  visible();
}

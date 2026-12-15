import type { Admission } from "./invitations.ts";

const lease = "hafenkrone.access.v1";
const week = 7 * 86400000;

// This only controls offline continuity on a previously admitted browser.
// Online play, invitations and registration always use server-side checks.
export function forgetAccess() {
  try {
    localStorage.removeItem(lease);
  } catch {
    /* Storage is optional. */
  }
}

export function offlineAccess(now: number): boolean {
  try {
    const until = Number(localStorage.getItem(lease));
    return Number.isSafeInteger(until) && now < until && until - now <= week;
  } catch {
    return false;
  }
}

export async function checkAccess(remember = true): Promise<Admission> {
  const response = await fetch("/api/access", { cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw Error("Access check failed");
  const access: Admission = await response.json();
  if (typeof access.allowed !== "boolean" || !Number.isSafeInteger(access.until))
    throw Error("Invalid access response");
  if (!remember) return access;
  if (!access.allowed) forgetAccess();
  else {
    try {
      localStorage.setItem(lease, String(access.until));
    } catch {
      /* Online only. */
    }
  }
  return access;
}

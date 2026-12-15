import type { User } from "../account/profile.ts";

export interface Grant {
  token: string;
  worlds: boolean;
  deleting?: boolean;
}
export const prefix = "hafenkrone.recording.v1.";
export const storageKey = (user: User | null) => prefix + (user?.id ?? "guest");
export function read(key: string): Grant | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return typeof value?.token === "string" && /^[0-9a-f]{64}$/.test(value.token) && typeof value.worlds === "boolean"
      ? value
      : null;
  } catch {
    return null;
  }
}
export async function post(token: string, user: User | null, body: unknown, world = false, keepalive = false) {
  const res = await fetch(world ? "/api/recording/world" : "/api/recording", {
    method: "POST",
    cache: "no-store",
    keepalive,
    headers: {
      "Content-Type": "application/json",
      "X-Hafenkrone-Recorder": token,
      ...(user ? { "X-Hafenkrone-User": user.id } : {}),
    },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify(body),
  });
  return res.ok && res.headers.get("content-type")?.includes("application/json") ? 200 : res.ok ? 503 : res.status;
}

export async function removeGrant(key: string, grant: Grant) {
  if ((await post(grant.token, null, { op: "stop" })) !== 200) return false;
  if (read(key)?.token === grant.token) localStorage.removeItem(key);
  return true;
}

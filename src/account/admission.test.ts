import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkAccess, forgetAccess, offlineAccess } from "./admission.ts";

const now = Date.UTC(2026, 11, 15);
const week = 7 * 86400000;
const fetchPolicy = (allowed: boolean, until: number) =>
  vi.stubGlobal("fetch", async () => Response.json({ allowed, until }));

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it("allows offline play only after admission and strictly before expiry", async () => {
  expect(offlineAccess(now)).toBe(false);
  fetchPolicy(true, now + week);
  await checkAccess();
  expect(offlineAccess(now)).toBe(true);
  expect(offlineAccess(now + week - 1)).toBe(true);
  expect(offlineAccess(now + week)).toBe(false);
  expect(offlineAccess(now - 1)).toBe(false);
  forgetAccess();
  expect(offlineAccess(now)).toBe(false);
});

it("keeps trials separate and clears guest access after online revocation", async () => {
  fetchPolicy(true, now + 100);
  await checkAccess(false);
  expect(offlineAccess(now)).toBe(false);
  await checkAccess();
  expect(offlineAccess(now)).toBe(true);
  expect(offlineAccess(now + 100)).toBe(false);
  fetchPolicy(false, 0);
  await checkAccess(false);
  expect(offlineAccess(now)).toBe(true);
  await checkAccess();
  expect(offlineAccess(now)).toBe(false);
});

it("never grants access from a failed response or through missing storage", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ allowed: true, until: now + week }, { status: 503 }));
  await expect(checkAccess()).rejects.toThrow();
  expect(offlineAccess(now)).toBe(false);
  vi.stubGlobal("localStorage", undefined);
  fetchPolicy(true, now + week);
  expect((await checkAccess()).allowed).toBe(true);
  expect(offlineAccess(now)).toBe(false);
});

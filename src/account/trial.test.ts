import { afterEach, expect, it, vi } from "vitest";
import { startArchive, encodeArchive, activeTown } from "./archive.ts";
import { createInitialState } from "../engine/simulation.ts";
import { openTrial } from "./trial.ts";

afterEach(() => vi.unstubAllGlobals());
it("never loads or writes a real profile, even on an explicit save", async () => {
  const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ archive: encodeArchive(startArchive(createInitialState(1492))) }));
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("fetch", fetch);
  const admin = { id: "test-1", name: "N", admin: true };
  await expect(openTrial(null, "town")).rejects.toThrow();
  await expect(openTrial({ ...admin, admin: false }, "town")).rejects.toThrow();
  await expect(openTrial(admin, "unknown")).rejects.toThrow();
  const trial = await openTrial(admin, "town");
  const town = activeTown(trial.archive);
  expect(town.speed).toBe(0);
  town.gold = 1337;
  trial.save();
  await trial.sync();
  expect(trial.replaceArchive()).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]![0]).toBe("/api/admin/example?id=town");
  for (const method of Object.values(storage)) expect(method).not.toHaveBeenCalled();
});

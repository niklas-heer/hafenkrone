import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAVE_STORAGE_KEY, serializeGameState } from "../engine/save.ts";
import { createInitialState } from "../engine/simulation.ts";
import { activeTown, encodeArchive, startArchive } from "./archive.ts";
import { lastPlayer, guestArchive, Profile, resumeUser } from "./profile.ts";

const user = { id: "test-player", name: "Emma" };
const cloud = (revision: number, seed: number) =>
  Response.json({
    revision,
    updatedAt: 123,
    archive: encodeArchive(startArchive(createInitialState(seed))),
  });

describe("device and cloud saves", () => {
  const request = vi.fn<typeof fetch>();
  beforeEach(() => {
    const db = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => db.get(key) ?? null,
      setItem: (key: string, value: string) => db.set(key, value),
      removeItem: (key: string) => db.delete(key),
    });
    vi.stubGlobal("fetch", request.mockReset());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("never caches privileges or signs another tab out", async () => {
    const owner = { ...user, admin:true };
    const profile = await Profile.open(owner, true);
    expect(JSON.parse(localStorage.getItem(lastPlayer)!)).toEqual(user);
    const next = { id:"other", name:"Emma" };
    localStorage.setItem(lastPlayer, JSON.stringify(next));
    profile.expire();
    await profile.signOut(false);
    expect(JSON.parse(localStorage.getItem(lastPlayer)!)).toEqual(next);
    request.mockResolvedValueOnce(Response.json({user:owner}));
    await resumeUser(false);
    expect(JSON.parse(localStorage.getItem(lastPlayer)!)).toEqual(next);
  });

  it("brings an existing v3 guest island forward without mixing in cloud data", async () => {
    localStorage.setItem(SAVE_STORAGE_KEY, serializeGameState(createInitialState(73)));
    const guest = new Profile(null, guestArchive());
    expect(guest.save()).toBe(true);
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(cloud(4, 1492));
    const account = await Profile.open(user);
    expect(account.archive.active).toBe(1492);
    expect(guestArchive().active).toBe(73);
    request.mockRejectedValue(new TypeError("offline"));
    expect(await resumeUser()).toEqual({ user, offline: true });
    const cached = await Profile.open(user, true);
    expect(cached.archive).toEqual(account.archive);
    expect(cached.status).toBe("offline");
    request.mockResolvedValueOnce(cloud(4, 1492));
    await cached.sync();
    expect(cached.status).toBe("ready");
    expect(request.mock.calls.at(-1)?.[1]?.method).toBe("GET");
  });

  it("dates a guest save only when someone played", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const guest = Profile.guest();
      expect(guest.lastPlayed).toBe(0);
      guest.save();
      expect(Profile.guest().lastPlayed).toBe(0);
      vi.setSystemTime(2_000_000);
      guest.save(true);
      vi.setSystemTime(9_000_000);
      // Hiding the start screen saves again without playing.
      const next = Profile.guest();
      next.save();
      expect(Profile.guest().lastPlayed).toBe(2_000_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("dates a captain's play by the server and unsent play by the end of its day", async () => {
    const DAY = 86_400_000;
    vi.useFakeTimers({ now: 20_000 * DAY + 5000 });
    try {
      request.mockResolvedValueOnce(cloud(4, 1492));
      const captain = await Profile.open(user);
      expect(captain.lastPlayed).toBe(123);
      request.mockRejectedValue(new TypeError("offline"));
      // Looking at a paused town changes nothing the server would store. A reload still must not count twice.
      captain.save(true);
      expect((await Profile.open(user, true)).lastPlayed).toBe(20_001 * DAY);
      activeTown(captain.archive).gold += 5;
      captain.save(true);
      expect((await Profile.open(user, true)).lastPlayed).toBe(20_001 * DAY);
      // The day stays in this browser.
      for (const [, init] of request.mock.calls) expect(String(init?.body ?? "")).not.toContain("played");
      await captain.signOut(true).catch(() => {});
    } finally {
      vi.useRealTimers();
    }
  });

  it("claims a return once across two tabs and never writes the older town over the newer one", async () => {
    const DAY = 86_400_000;
    vi.useFakeTimers({ now: 20_000 * DAY });
    try {
      Profile.guest().save(true);
      const [first, second] = [Profile.guest(), Profile.guest()];
      vi.setSystemTime(20_002 * DAY);
      expect(first.claimReturn(Date.now())).toBe(true);
      activeTown(first.archive).gold = 7654;
      first.save(true);
      expect(second.claimReturn(Date.now())).toBe(false);
      expect(activeTown(Profile.guest().archive).gold).toBe(7654);
      expect(Profile.guest().lastPlayed).toBe(20_002 * DAY);

      request.mockResolvedValueOnce(cloud(4, 1492));
      const captain = await Profile.open(user);
      const other = await Profile.open(user, true);
      expect(captain.claimReturn(Date.now())).toBe(true);
      expect(other.claimReturn(Date.now())).toBe(false);
      expect((await Profile.open(user, true)).lastPlayed).toBe(20_003 * DAY);
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves legacy guests and offline accounts into the latest slots", async () => {
    const snapshot = (seed: number) => {
      const data = JSON.parse(encodeArchive(startArchive(createInitialState(seed))));
      data.version = 1;
      delete data.towns[0].goods.bread;
      return JSON.stringify({revision:3, archive:JSON.stringify(data), updatedAt:123,dirty:false});
    };
    localStorage.setItem("hafenkrone.voyage.v1.guest",snapshot(7));
    const guest = new Profile(null, guestArchive());
    expect(guest.archive.active).toBe(7);
    expect(localStorage.getItem("hafenkrone.voyage.v1.guest")).toBeNull();
    expect(localStorage.getItem("hafenkrone.voyage.v11.guest")).toBe(snapshot(7));
    expect(activeTown(guest.archive).goods.bread).toBe(0);
    expect(guest.save()).toBe(true);
    localStorage.setItem("hafenkrone.voyage.v1.guest",snapshot(9));
    expect(guestArchive().active).toBe(7);
    const latest = JSON.parse(localStorage.getItem("hafenkrone.voyage.v11.guest")!);
    expect(JSON.parse(latest.archive).version).toBe(11);

    localStorage.setItem("hafenkrone.voyage.v1."+user.id,snapshot(8));
    const account = await Profile.open(user, true);
    expect(account.archive.active).toBe(8);
    expect(account.save()).toBe(true);
    expect(JSON.parse(localStorage.getItem("hafenkrone.voyage.v11."+user.id)!).revision).toBe(3);
  });

  it("retains the old slot when there is no space to write the migration",()=>{
    const key="hafenkrone.voyage.v4.guest";
    const snap=JSON.stringify({revision:0,archive:encodeArchive(startArchive(createInitialState(17)))});
    localStorage.setItem(key,snap);
    localStorage.setItem=()=>{throw new Error("quota");};
    expect(guestArchive().active).toBe(17);
    expect(localStorage.getItem(key)).toBe(snap);
  });

  it("keeps oversized towns on the device and reports the cloud limit before sending", async()=>{
    const s=createInitialState(8);
    const profile=new Profile(user,startArchive(s));
    s.notices[0]!.params={text:"ä".repeat(900000)};
    expect(profile.save()).toBe(true);
    await profile.sync();
    expect(profile.status).toBe("tooLarge");
    expect(request).not.toHaveBeenCalled();
    expect(localStorage.getItem("hafenkrone.voyage.v11."+user.id)).toBeTruthy();
  });

  it("preserves a turned Kontor when a legacy tab writes to the older slot", () => {
    const data = JSON.parse(encodeArchive(startArchive(createInitialState(42))));
    data.version = 3;
    const legacy = JSON.stringify({ revision: 0, archive: JSON.stringify(data) });
    localStorage.setItem("hafenkrone.voyage.v3.guest", legacy);
    const guest = new Profile(null, guestArchive());
    expect(guest.archive.active).toBe(42);
    activeTown(guest.archive).buildings.find(b => b.type === "kontor")!.facing = 2;
    expect(guest.save()).toBe(true);
    localStorage.setItem("hafenkrone.voyage.v3.guest", legacy);
    expect(activeTown(guestArchive()).buildings.find(b => b.type === "kontor")?.facing).toBe(2);
  });

  it("prefers an existing workshop town over an older guest snapshot", () => {
    const data = JSON.parse(encodeArchive(startArchive(createInitialState(42))));
    data.version = 2;
    localStorage.setItem("hafenkrone.voyage.v2.guest",JSON.stringify({revision:2, archive:JSON.stringify(data)}));
    localStorage.setItem(SAVE_STORAGE_KEY, serializeGameState(createInitialState(17)));
    expect(guestArchive().active).toBe(42);
  });

  it("never overwrites a newer remote revision without an explicit decision", async () => {
    request.mockResolvedValueOnce(cloud(1, 1492)).mockResolvedValueOnce(Response.json({}, { status: 409 }));
    const account = await Profile.open(user);
    activeTown(account.archive).gold = 79;
    account.save();
    await account.sync();
    expect(account.status).toBe("conflict");
    expect(request.mock.calls[1]?.[1]?.headers).toMatchObject({ "X-Hafenkrone-User": user.id });
    await account.sync();
    expect(request).toHaveBeenCalledTimes(2);
    request.mockResolvedValueOnce(cloud(2, 104729));
    const reopened = await Profile.open(user);
    expect(reopened.status).toBe("conflict");
    expect(activeTown(reopened.archive).gold).toBe(79);
    request.mockResolvedValueOnce(cloud(2, 104729));
    await reopened.resolve(true);
    expect(reopened.status).toBe("ready");
    expect(reopened.archive.active).toBe(104729);
  });

  it("carries changes made during a sync into the following revision", async () => {
    request
      .mockResolvedValueOnce(cloud(6, 1492))
      .mockResolvedValueOnce(cloud(7, 1492))
      .mockResolvedValueOnce(cloud(8, 1492));
    const profile = await Profile.open(user);
    const home = activeTown(profile.archive);
    home.gold = 71;
    profile.save();
    home.gold = 72;
    profile.save();
    await profile.sync();
    const update = JSON.parse(String(request.mock.calls[2]?.[1]?.body));
    expect(update.revision).toBe(7);
    expect(JSON.parse(update.archive).towns[0].gold).toBe(72);
    expect(profile.status).toBe("ready");
  });
});

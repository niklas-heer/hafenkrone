import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState, stepSimulation } from "../engine/simulation.ts";
import { activeTown, encodeArchive, selectTown, startArchive } from "./archive.ts";
import { Profile, guestArchive } from "./profile.ts";
import { changeGame } from "./playthrough.ts";
import { SaveLibrary, type SaveFailure } from "./saves.ts";

type Key = string | Key[];
type Range = { lower: Key; upper: Key };
type Rows = Map<string, unknown>;

/** IndexedDB key order for the only types used here: strings sort before arrays. */
function compare(a: Key, b: Key): number {
  if (typeof a === "string" || typeof b === "string") {
    if (typeof a !== typeof b) return typeof a === "string" ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const order = compare(a[i]!, b[i]!);
    if (order) return order;
  }
  return a.length - b.length;
}

/**
 * Node has no IndexedDB. This covers the parts the library relies on: structured
 * clones, ordered keys, `add` conflicts, asynchronous results and atomic commits.
 */
class MemoryIndexedDB {
  stores = new Map<string, Rows>();
  openConnections = 0;
  touched: string[] = [];
  /** Fails the nth write of the next transaction, or its commit for "commit". */
  failAt: number | "commit" | null = null;

  open() {
    const request: Record<string, any> = {};
    queueMicrotask(() => {
      this.openConnections++;
      request.result = {
        createObjectStore: (name: string) => this.stores.set(name, new Map()),
        transaction: (_names: string[], mode: string) => this.transaction(mode),
        close: () => this.openConnections--,
      };
      if (!this.stores.size) request.onupgradeneeded();
      request.onsuccess();
    });
    return request;
  }

  private transaction(mode: string) {
    const staged = new Map([...this.stores].map(([name, rows]) => [name, new Map(rows)]));
    const tx: Record<string, any> = { error: null };
    let writes = 0;
    let done = false;
    const run = (store: string, write: boolean, work: (rows: Rows) => unknown) => {
      if (write && mode !== "readwrite") throw new DOMException("read only", "ReadOnlyError");
      this.touched.push(store);
      const request: Record<string, any> = {};
      queueMicrotask(() => {
        if (done) return;
        try {
          if (write && ++writes === this.failAt) throw new DOMException("quota", "QuotaExceededError");
          request.result = work(staged.get(store)!);
        } catch (error) {
          done = true;
          tx.error = error;
          queueMicrotask(() => tx.onabort());
        }
      });
      return request;
    };
    const matches = (key: string, query: Key | Range) =>
      typeof query === "object" && "lower" in query
        ? compare(JSON.parse(key), query.lower) >= 0 && compare(JSON.parse(key), query.upper) <= 0
        : compare(JSON.parse(key), query as Key) === 0;
    const put = (store: string, value: unknown, key: Key, unique: boolean) => {
      const copy = structuredClone(value);
      return run(store, true, (rows) => {
        if (unique && rows.has(JSON.stringify(key))) throw new DOMException("exists", "ConstraintError");
        rows.set(JSON.stringify(key), copy);
      });
    };
    tx.abort = () => (done = true);
    tx.objectStore = (name: string) => ({
      add: (value: unknown, key: Key) => put(name, value, key, true),
      put: (value: unknown, key: Key) => put(name, value, key, false),
      get: (key: Key) => run(name, false, (rows) => structuredClone(rows.get(JSON.stringify(key)))),
      getAll: (query: Range) =>
        run(name, false, (rows) =>
          [...rows]
            .filter(([key]) => matches(key, query))
            .sort(([a], [b]) => compare(JSON.parse(a), JSON.parse(b)))
            .map(([, value]) => structuredClone(value)),
        ),
      delete: (query: Key | Range) =>
        run(name, true, (rows) => {
          for (const key of [...rows.keys()]) if (matches(key, query)) rows.delete(key);
        }),
    });
    setTimeout(() => {
      if (done) return;
      done = true;
      if (this.failAt === "commit" && mode === "readwrite") {
        tx.error = new DOMException("quota", "QuotaExceededError");
        return tx.onabort();
      }
      if (mode === "readwrite") this.stores = staged;
      tx.oncomplete();
    });
    return tx;
  }
}

const failure = (reason: SaveFailure) => expect.objectContaining({ name: "SaveError", reason });
const voyage = (seed: number) => startArchive(createInitialState(seed));

describe("saved games on the device", () => {
  let db: MemoryIndexedDB;
  let now = 0;
  beforeEach(() => {
    db = new MemoryIndexedDB();
    now = 1_765_000_000_000;
    vi.stubGlobal("indexedDB", db);
    vi.stubGlobal("IDBKeyRange", { bound: (lower: Key, upper: Key) => ({ lower, upper }) });
    vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
  });
  afterEach(() => {
    expect(db.openConnections).toBe(0);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("restarts one island and loads a recovery copy without losing other towns or medals", async () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    const library = new SaveLibrary(null);
    const current = selectTown(voyage(1492), createInitialState(111));
    const profile = new Profile(null, current);
    current.seals = [20];
    current.progress.earned = ["fish"];
    stepSimulation(activeTown(current));
    const entry = await library.save("Alt", current);
    expect(await changeGame(profile, library, { action: "restart" })).toBe(true);
    expect(profile.archive.towns.map((t) => [t.seed, t.tick])).toEqual([
      [111, 0],
      [1492, 0],
    ]);
    const backup = (await library.list()).find((e) => e.backup)!;
    expect(await changeGame(profile, library, { action: "load", entry: backup })).toBe(true);
    expect(activeTown(guestArchive()).tick).toBe(1);
    expect(activeTown(await library.load(backup.id)).tick).toBe(1);
    expect(await changeGame(profile, library, { action: "begin", seed: 1492 })).toBe(true);
    expect(profile.archive.towns).toHaveLength(1);
    profile.archive.seals!.push(40);
    profile.archive.progress.earned.push("timber");
    expect(await changeGame(profile, library, { action: "restartCopy", entry })).toBe(true);
    expect(profile.archive.towns).toHaveLength(2);
    expect(activeTown(profile.archive).tick).toBe(0);
    expect(profile.archive.seals).toEqual([20, 40]);
    expect(profile.archive.progress.earned).toEqual(expect.arrayContaining(["fish", "timber"]));
    expect(activeTown(await library.load(entry.id)).tick).toBe(1);
  });

  it("keeps the active game and recovery copy if a write fails or a conflict is pending", async () => {
    const library = new SaveLibrary(null);
    const profile = new Profile(null, voyage(23));
    await library.backup(voyage(10));
    const [entry] = await library.list();
    const restore = () => changeGame(profile, library, { action: "load", entry: entry! });
    vi.stubGlobal("localStorage", {
      setItem() {
        throw Error("full");
      },
    });
    expect(await restore()).toBe(false);
    expect((await library.load(entry!.id)).active).toBe(10);
    db.failAt = "commit";
    await expect(restore()).rejects.toEqual(failure("full"));
    profile.status = "conflict";
    expect(await restore()).toBe(false);
    expect(profile.archive.active).toBe(23);
  });

  it("brings back a whole voyage and describes its active town", async () => {
    const town = createInitialState(104729);
    for (let i = 0; i < 40; i++) stepSimulation(town);
    const house = {
      ...town.buildings[0]!,
      id: town.nextBuildingId++,
      type: "house" as const,
      buildProgress: 100,
      residents: 7,
    };
    const spot = town.tiles.find(
      (t) => t.buildingId === null && t.x > 0 && t.y > 0 && t.x < town.mapWidth - 4 && t.y < town.mapHeight - 4,
    )!;
    town.buildings.push({ ...house, x: spot.x, y: spot.y });
    const archive = selectTown(voyage(1492), town);
    const library = new SaveLibrary(null);

    const entry = await library.save("Erster Hafen", archive);
    expect(entry).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{32}$/),
      name: "Erster Hafen",
      savedAt: now,
      seed: 104729,
      population: 7,
      tick: 40,
      towns: 2,
      backup: false,
    });
    expect(await library.list()).toEqual([entry]);
    expect(encodeArchive(await library.load(entry.id))).toBe(encodeArchive(archive));
  });

  it("freezes the moment of saving and hands out independent copies", async () => {
    const archive = voyage(17);
    const gold = activeTown(archive).gold;
    const library = new SaveLibrary(null);
    const saving = library.save("Ruhe", archive);
    activeTown(archive).gold = 1;
    const { id } = await saving;
    const first = await library.load(id);
    expect(activeTown(first).gold).toBe(gold);
    activeTown(first).gold = 2;
    expect(activeTown(await library.load(id)).gold).toBe(gold);
  });

  it("keeps every game of the same name, newest first and the safety copy last", async () => {
    const library = new SaveLibrary(null);
    const a = await library.save("Insel", voyage(1));
    const b = await library.save("Insel", voyage(2));
    await library.backup(voyage(3));
    const c = await library.save("Andere", voyage(4));
    expect((await library.list()).map((e) => e.seed)).toEqual([4, 2, 1, 3]);
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
    expect((await library.load(a.id)).active).toBe(1);
    expect((await library.load(b.id)).active).toBe(2);
  });

  it("refuses to reuse an id instead of overwriting the older game", async () => {
    vi.stubGlobal("crypto", { getRandomValues: (bytes: Uint8Array) => bytes.fill(7) });
    const library = new SaveLibrary(null);
    const { id } = await library.save("Alt", voyage(1));
    await expect(library.save("Neu", voyage(2))).rejects.toEqual(failure("storage"));
    expect((await library.list()).map((e) => e.name)).toEqual(["Alt"]);
    expect((await library.load(id)).active).toBe(1);
  });

  it("keeps the developed town through two changes of mind and a failed fourth change", async () => {
    const library = new SaveLibrary(null);
    const profile = new Profile(null, voyage(2));
    activeTown(profile.archive).tick = 3500;
    vi.stubGlobal("localStorage", { setItem: vi.fn() });
    const begin = (seed: number) => changeGame(profile, library, { action: "begin", seed });
    for (const seed of [3, 4, 5]) expect(await begin(seed)).toBe(true);
    const previous = await library.list();
    expect(previous.map((e) => e.seed)).toEqual([4, 3, 2]);
    expect(activeTown(await library.load(previous[2]!.id)).tick).toBe(3500);
    vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
      throw Error("full");
    });
    expect(await begin(6)).toBe(false);
    expect(await library.list()).toEqual(previous);
    expect(await begin(6)).toBe(true);
    expect((await library.list()).map((e) => e.seed)).toEqual([5, 4, 3]);
  });

  it("handles blocked storage and closes a late connection without saving", async () => {
    const close = vi.fn();
    const req = { result: { close }, onblocked: vi.fn(), onsuccess: vi.fn() };
    vi.stubGlobal("indexedDB", { open: () => req });
    const waiting = new SaveLibrary(null).list();
    req.onblocked();
    await expect(waiting).rejects.toEqual(failure("storage"));
    req.onsuccess();
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps recovery copies separate from named games", async () => {
    const library = new SaveLibrary(null);
    const named = await library.save("Meine Stadt", voyage(1));
    await library.backup(voyage(2));
    await library.backup(voyage(3));
    const entries = await library.list();
    expect(entries).toHaveLength(3);
    expect(entries[0]).toEqual(named);
    expect(entries[1]).toMatchObject({ backup: true, name: "", seed: 3 });
    expect((await library.load(entries[1]!.id)).active).toBe(3);
    expect((await library.load(named.id)).active).toBe(1);
  });

  it("separates guests and accounts, even for ids that look alike", async () => {
    const owners = [null, "guest", "user", "user:a", "a", "ab"];
    const ids: string[] = [];
    for (const [i, owner] of owners.entries()) {
      const library = new SaveLibrary(owner);
      ids.push((await library.save("Spiel", voyage(i + 1))).id);
      await library.backup(voyage(i + 101));
    }
    for (const [i, owner] of owners.entries()) {
      const library = new SaveLibrary(owner);
      expect((await library.list()).map((e) => e.seed)).toEqual([i + 1, i + 101]);
      const foreign = ids[(i + 1) % ids.length]!;
      await expect(library.load(foreign)).rejects.toEqual(failure("missing"));
      await library.remove(foreign);
    }

    await new SaveLibrary("a").clear();
    for (const [i, owner] of owners.entries()) {
      expect(await new SaveLibrary(owner).list()).toHaveLength(owner === "a" ? 0 : 2);
      if (owner !== "a") expect((await new SaveLibrary(owner).load(ids[i]!)).active).toBe(i + 1);
    }
    expect([...db.stores.values()].map((rows) => rows.size)).toEqual([10, 10]);
  });

  it("removes exactly one game together with its data", async () => {
    const library = new SaveLibrary("a");
    const gone = await library.save("Weg", voyage(1));
    const kept = await library.save("Bleibt", voyage(2));
    await library.remove(gone.id);
    await library.remove(gone.id);
    expect(await library.list()).toEqual([kept]);
    await expect(library.load(gone.id)).rejects.toEqual(failure("missing"));
    expect([...db.stores.values()].map((rows) => rows.size)).toEqual([1, 1]);
  });

  it("tidies names and rejects blank, oversized or deceptive ones", async () => {
    const library = new SaveLibrary(null);
    const archive = voyage(1);
    for (const [typed, stored] of [
      ["  Lübeck \n  bei   Nacht ", "Lübeck bei Nacht"],
      ["7", "7"],
      ["Insel #2 (alt)", "Insel #2 (alt)"],
      ["👩‍🌾 Hof", "👩‍🌾 Hof"],
      ["⚓".repeat(32), "⚓".repeat(32)],
    ] as const) {
      expect((await library.save(typed, archive)).name).toBe(stored);
    }
    for (const bad of ["", " \n\t ", "‍", "ㅤ", "x".repeat(33), "a\u0000b", "a‮b", "\ud800"]) {
      await expect(library.save(bad, archive)).rejects.toEqual(failure("name"));
    }
    expect(await library.list()).toHaveLength(5);
  });

  it.each([1, 2, "commit"] as const)("keeps the previous state when the device is full (%s)", async (failAt) => {
    const library = new SaveLibrary(null);
    const named = await library.save("Sicher", voyage(1));
    await library.backup(voyage(2));
    const before = await library.list();

    db.failAt = failAt;
    await expect(library.save("Zu viel", voyage(3))).rejects.toEqual(failure("full"));
    await expect(library.backup(voyage(4))).rejects.toEqual(failure("full"));
    await expect(library.clear()).rejects.toEqual(failure("full"));
    db.failAt = null;

    expect(await library.list()).toEqual(before);
    expect((await library.load(named.id)).active).toBe(1);
    expect((await library.load(before[1]!.id)).active).toBe(2);
  });

  it("never replaces the safety copy with a voyage that cannot be loaded", async () => {
    const library = new SaveLibrary(null);
    await library.backup(voyage(1));
    const broken = voyage(2);
    activeTown(broken).buildings = [];
    await expect(library.backup(broken)).rejects.toEqual(failure("damaged"));
    await expect(library.save("Kaputt", broken)).rejects.toEqual(failure("damaged"));
    const [backup, ...rest] = await library.list();
    expect(rest).toEqual([]);
    expect((await library.load(backup!.id)).active).toBe(1);
  });

  it("checks stored data on loading and keeps a damaged game for later", async () => {
    const library = new SaveLibrary(null);
    const { id } = await library.save("Alt", voyage(1));
    const archives = db.stores.get("archives")!;
    const [key] = archives.keys();
    for (const raw of ["{", JSON.stringify({ version: 999 }), 5]) {
      archives.set(key!, raw);
      await expect(library.load(id)).rejects.toEqual(failure("damaged"));
    }
    expect(await library.list()).toHaveLength(1);
  });

  it("lists games without reading their archives", async () => {
    const library = new SaveLibrary(null);
    await library.save("Groß", voyage(1));
    db.touched = [];
    const [entry] = await library.list();
    expect(db.touched).toEqual(["entries"]);
    expect(Object.keys(entry!).sort()).toEqual([
      "backup",
      "id",
      "name",
      "population",
      "savedAt",
      "seed",
      "tick",
      "towns",
    ]);
  });

  it("reports blocked or missing browser storage", async () => {
    const library = new SaveLibrary(null);
    vi.stubGlobal("indexedDB", {
      open() {
        throw new DOMException("denied", "SecurityError");
      },
    });
    await expect(library.list()).rejects.toEqual(failure("storage"));
    vi.stubGlobal("indexedDB", undefined);
    await expect(library.save("Spiel", voyage(1))).rejects.toEqual(failure("storage"));
  });
});

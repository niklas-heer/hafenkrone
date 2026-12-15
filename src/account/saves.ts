import { computeEconomySummary } from "../engine/simulation.ts";
import { activeTown, decodeArchive, encodeArchive, type Archive } from "./archive.ts";

export interface SaveEntry {
  id: string;
  /** Plain text: escape it before rendering. Empty for the safety copy, which the UI labels itself. */
  name: string;
  /** Unix time in milliseconds. */
  savedAt: number;
  /** Seed, population and tick describe the town that was active when saving. */
  seed: number;
  population: number;
  tick: number;
  towns: number;
  /** An automatic recovery copy, as opposed to a game the player named. */
  backup: boolean;
}

export type SaveFailure =
  /** The name is blank, too long or contains invisible control characters. */
  | "name"
  /** This owner has no such snapshot. */
  | "missing"
  /** The snapshot cannot be read by this version of the game. */
  | "damaged"
  /** The device has no room left. */
  | "full"
  /** The browser refused or lost access to its storage. */
  | "storage";

export class SaveError extends Error {
  constructor(
    readonly reason: SaveFailure,
    options?: ErrorOptions,
  ) {
    super(`Save failed: ${reason}`, options);
    this.name = "SaveError";
  }
}

const DATABASE = import.meta.env?.DEV && import.meta.env.MODE === "lab" ? "hafenkrone.lab.saves" : "hafenkrone.saves";
// Listing must not read whole archives, so descriptions live in their own store.
// Both stores use the key [owner, id].
const ENTRIES = "entries";
const ARCHIVES = "archives";
const STORAGE_TIMEOUT = 8000;
const MAX_NAME_LENGTH = 32;

// Control, formatting (including text direction overrides), surrogate and private
// characters. The two joiners stay: emoji and several scripts need them.
const unsafeCharacter = /(?![‌‍])[\p{Cc}\p{Cf}\p{Cs}\p{Co}]/u;
const visibleCharacter = /(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}\p{P}\p{S}]/u;

function normalizeName(value: string): string {
  const name = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (Array.from(name).length > MAX_NAME_LENGTH || unsafeCharacter.test(name) || !visibleCharacter.test(name)) {
    throw new SaveError("name");
  }
  return name;
}

// crypto.randomUUID is missing on plain http, which LAN testing on the iPad uses.
function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
}

/** Encode right away, then prove that the copy can be loaded before it is stored. */
function snapshot(archive: Archive, id: string, name: string, backup: boolean): { entry: SaveEntry; raw: string } {
  const raw = encodeArchive(archive);
  const copy = decodeArchive(raw);
  if (!copy) throw new SaveError("damaged");
  const town = activeTown(copy);
  return {
    raw,
    entry: {
      id,
      name,
      savedAt: Date.now(),
      seed: town.seed,
      population: computeEconomySummary(town).totalPopulation,
      tick: town.tick,
      towns: copy.towns.length,
      backup,
    },
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    let cancelled = false;
    const fail = () => {
      cancelled = true;
      clearTimeout(timeout);
      reject(new SaveError("storage"));
    };
    const timeout = setTimeout(fail, STORAGE_TIMEOUT);
    request.onblocked = fail;
    request.onupgradeneeded = () => {
      request.result.createObjectStore(ENTRIES);
      request.result.createObjectStore(ARCHIVES);
    };
    request.onsuccess = () => {
      clearTimeout(timeout);
      if (cancelled) request.result.close();
      else resolve(request.result);
    };
    request.onerror = fail;
  });
}

/**
 * Runs one all-or-nothing transaction and resolves only once it is committed.
 * Each call opens its own connection, because iPad Safari can drop idle ones
 * while the game is in the background.
 */
async function transact<T>(
  mode: IDBTransactionMode,
  work: (entries: IDBObjectStore, archives: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  try {
    const db = await openDatabase();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction([ENTRIES, ARCHIVES], mode, { durability: "strict" });
        try {
          const request = work(tx.objectStore(ENTRIES), tx.objectStore(ARCHIVES));
          const timeout = setTimeout(() => {
            try {
              tx.abort();
            } catch {
              /* The browser may already have closed the transaction. */
            }
            reject(new SaveError("storage"));
          }, STORAGE_TIMEOUT);
          tx.oncomplete = () => {
            clearTimeout(timeout);
            resolve(request.result);
          };
          tx.onabort = () => {
            clearTimeout(timeout);
            reject(tx.error);
          };
        } catch (error) {
          // Never commit the first half of a change.
          tx.abort();
          reject(error);
        }
      });
    } finally {
      db.close();
    }
  } catch (cause) {
    const full = (cause as { name?: unknown } | null)?.name === "QuotaExceededError";
    throw new SaveError(full ? "full" : "storage", { cause });
  }
}

/**
 * Games kept on this device, separate from the running voyage in `Profile`.
 * Each guest or account sees only its own. Every method throws a `SaveError`
 * on failure and leaves the existing snapshots as they were.
 */
export class SaveLibrary {
  private readonly owner: string;

  constructor(owner: string | null) {
    // The prefix keeps an account apart from the guest, whatever its id is.
    this.owner = owner === null ? "guest" : "user:" + owner;
  }

  private key(id: string): IDBValidKey {
    return [this.owner, id];
  }

  /** Every key of this owner: arrays sort after all strings. */
  private everything(): IDBKeyRange {
    return IDBKeyRange.bound([this.owner], [this.owner, []]);
  }

  /** Named games, newest first, followed by the latest recovery copies. */
  async list(): Promise<SaveEntry[]> {
    const entries = await transact<SaveEntry[]>("readonly", (store) => store.getAll(this.everything()));
    return entries.sort((a, b) => Number(a.backup) - Number(b.backup) || b.savedAt - a.savedAt);
  }

  /** Always adds a new snapshot, even when the name is already in use. */
  async save(name: string, archive: Archive): Promise<SaveEntry> {
    return this.append(archive, normalizeName(name), false);
  }

  async backup(archive: Archive): Promise<SaveEntry> {
    return this.append(archive, "", true);
  }

  private async append(archive: Archive, name: string, backup: boolean): Promise<SaveEntry> {
    const { entry, raw } = snapshot(archive, newId(), name, backup);
    // `add` fails on an existing key, so a named game can never be overwritten.
    await transact("readwrite", (entries, archives) => {
      entries.add(entry, this.key(entry.id));
      return archives.add(raw, this.key(entry.id));
    });
    return entry;
  }

  /** Returns an independent copy. Playing on never changes the snapshot. */
  async load(id: string): Promise<Archive> {
    const raw = await transact<unknown>("readonly", (_, archives) => archives.get(this.key(id)));
    if (raw === undefined) throw new SaveError("missing");
    const archive = typeof raw === "string" ? decodeArchive(raw) : null;
    if (!archive) throw new SaveError("damaged");
    return archive;
  }

  /** Removing a snapshot that is already gone succeeds. */
  async remove(id: string): Promise<void> {
    await transact("readwrite", (entries, archives) => {
      entries.delete(this.key(id));
      return archives.delete(this.key(id));
    });
  }

  /** Deletes all games and recovery copies of this owner only. */
  async clear(): Promise<void> {
    await transact("readwrite", (entries, archives) => {
      entries.delete(this.everything());
      return archives.delete(this.everything());
    });
  }
}

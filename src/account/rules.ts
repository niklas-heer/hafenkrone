/** 1.65 MiB of UTF-8 archive text; D1 caps a single value at 2 MB. */
export const MAX_ARCHIVE_BYTES = Math.floor(1.65 * 1024 * 1024);

// Clients before v4 remove manually chosen facings from non-house buildings.
export const ARCHIVE_VERSION = 4;
export function isArchiveVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= ARCHIVE_VERSION;
}

export function parseName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  const length = Array.from(name).length;
  if (length < 1 || length > 28) return null;
  return /^[\p{L}\p{M}\p{N} '’._-]+$/u.test(name) && /\p{L}/u.test(name) ? name : null;
}

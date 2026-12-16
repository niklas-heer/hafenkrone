import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { releases } from "../src/i18n/releases.ts";

// Keep version order explicit, including the transition from a preview to
// its final release. Two versions may ship on the same calendar day.
function parts(version) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:next|rust)\.([1-9]\d*))?$/.exec(version);
  assert.ok(match, "Expected X.Y.Z or X.Y.Z-next.N or X.Y.Z-rust.N, got " + version);
  return match.slice(1).map(n => n === undefined ? Infinity : Number(n));
}

function newer(version, previous) {
  const a = parts(version), b = parts(previous);
  const i = a.findIndex((n, idx) => n !== b[idx]);
  return i !== -1 && a[i] > b[i];
}

for (const [i, entry] of releases.entries()) {
  const { version, art, date, title, changes } = entry;
  parts(version);
  const previous = releases[i + 1];
  if (previous) assert.ok(newer(version, previous.version), "Place newer versions first. Check " + version);
  if (version !== "0.1.0" || date) {
    assert.match(date ?? "", /^\d{4}-\d{2}-\d{2}$/, "Missing date for " + version);
    assert.equal(new Date(date).toISOString().slice(0, 10), date, "Invalid date for " + version);
    if (previous?.date) assert.ok(date >= previous.date, "Dates out of order at " + version);
  }
  assert.ok(title.trim() && changes.length && changes.every(row => row.every(s => s.trim())), "Incomplete notes for " + version);
  assert.ok(/^[a-z0-9_]+$/.test(art) && existsSync("public/sprites/" + art + ".webp"), "Missing artwork for " + version);
}

const file = "package.json";
const pkg = JSON.parse(readFileSync(file, "utf8"));
const current = releases[0].version;
if (process.argv.includes("--write") && pkg.version !== current) {
  assert.ok(releases.some(entry => entry.version === pkg.version), "Keep the previous version in the history");
  pkg.version = current;
  writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
}
assert.equal(pkg.version, current, "Run mise run release-prepare to sync package.json with the release notes");
console.log("Hafenkrone " + current + " · " + releases.length + " versions");

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { play, loadGame, MAPS, PROFILES } from "./first-hour.mjs";
import { json, runFolder } from "./runs.mjs";
import { renderReport } from "./balance-report.mjs";

const { values: v } = parseArgs({
  options: Object.fromEntries(
    ["base", "before", "after", "minutes", "profiles", "maps", "replay", "load"].map((key) => [
      key,
      { type: "string" },
    ]),
  ),
});
const start = performance.now();
const dir = runFolder("balance");
const prior = v.replay ? JSON.parse(readFileSync(v.replay, "utf8")) : null;
const settings = prior?.settings ?? {
  minutes: Number(v.minutes ?? 15),
  profiles: (v.profiles ?? "beginner,study,trade").split(","),
  maps: (v.maps ?? "kapland").split(","),
  before: JSON.parse(v.before ?? "{}"),
  after: JSON.parse(v.after ?? "{}"),
  raw: v.load ? readFileSync(v.load, "utf8") : null,
};
assert.ok(
  Number.isInteger(settings.minutes) && settings.minutes >= 3 && settings.minutes <= 1440,
  "Use 3–1440 minutes",
);
for (const profile of settings.profiles)
  assert.ok(Object.hasOwn(PROFILES, profile), "Unknown profile " + profile);
for (const config of [settings.before, settings.after]) {
  assert.ok(config && typeof config === "object" && !Array.isArray(config));
  for (const [key, value] of Object.entries(config)) {
    assert.ok(
      key === "mode" ? !settings.raw && ["cozy","classic","challenge"].includes(value) : key === "tax"
        ? ["low", "normal", "high"].includes(value)
        : ["wood", "tools", "fish", "gold", "cloth"].includes(key) &&
            Number.isSafeInteger(value) &&
            value >= 0,
      "Invalid starting value for " + key,
    );
  }
}
function revision(root) {
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  try {
    if (git(["rev-parse", "--show-prefix"])) return { commit: null };
    return { commit: git(["rev-parse", "HEAD"]), dirty: !!git(["status", "--porcelain"]) };
  } catch {
    return { commit: null };
  }
}
// Use the same driver for both engines. Only an explicit CLI argument selects executable code.
const root = resolve(".");
let base = resolve(v.base ?? root);
let commit;
if (v.base && !existsSync(base)) {
  commit = execFileSync("git", ["rev-parse", "--verify", "--end-of-options", v.base + "^{commit}"], {
    encoding: "utf8",
  }).trim();
  base = resolve(dir, "baseline");
  mkdirSync(base);
  const input = execFileSync("git", ["archive", commit, "src", "package.json"], { maxBuffer: 64 * 1024 ** 2 });
  execFileSync("tar", ["-x", "-C", base], { input });
}
const current = await loadGame(root),
  previous = base === root ? current : await loadGame(base);
const output = {
  settings,
  revisions: { before: commit ? { commit, dirty: false } : revision(base), after: revision(root) },
  runs: [],
};
let maps = settings.maps;
if (settings.raw) {
  const a = current.decodeArchive(settings.raw);
  assert.ok(a, "Unreadable input");
  assert.ok(!["city", "district"].includes(JSON.parse(settings.raw).lab?.scenario), "Stress towns are unsuitable for balance");
  maps = [String(current.activeTown(a).seed)];
}
for (const map of maps)
  for (const profile of settings.profiles) {
    const seed = Object.hasOwn(MAPS, map) ? MAPS[map].seed : Number(map);
    assert.ok(Number.isSafeInteger(seed) && seed > 0 && seed <= 2147483647, "Unknown map " + map);
    const row = { map, profile, seed };
    for (const side of ["before", "after"]) {
      const history = [];
      try {
        row[side] = play(side === "before" ? previous : current, {
          profile,
          seed,
          map,
          minutes: settings.minutes,
          config: settings[side],
          raw: settings.raw,
          history,
          trace: true,
        });
      } catch (error) {
        row[side] = { error: String(error), trace: history };
        process.exitCode = 1;
      }
      const old = prior?.runs[output.runs.length]?.[side],
        now = row[side];
      if (
        prior &&
        (!old ||
          old.digest !== now.digest ||
          old.error !== now.error ||
          JSON.stringify(old.trace) !== JSON.stringify(now.trace))
      ) {
        console.error(
          "Replay divergence",
          map,
          profile,
          side,
          now.trace.findIndex((line, i) => line !== old?.trace[i]),
        );
        process.exitCode = 1;
      }
    }
    output.runs.push(row);
    console.log(
      map,
      profile,
      ...[row.before, row.after].map(
        (r) =>
          r.error ?? [
            r.lighthouseSeconds,
            r.firstFestivalSeconds,
            r.final.gold,
            r.final.projects,
            r.final.honors,
          ],
      ),
    );
    json(dir + "/pair-" + output.runs.length + ".json", row);
  }
json(dir + "/results.json", output);
writeFileSync(dir + "/report.html", renderReport(output), { flag: "wx" });
console.log("Wrote report.html and results.json in", Math.round(performance.now() - start), "ms");

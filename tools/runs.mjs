import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
export function runFolder(task) {
  const dir = join(".lab", task, new Date().toISOString().replaceAll(":", "-") + "-" + process.pid);
  mkdirSync(dir, { recursive: true });
  console.log(dir);
  return dir;
}
export function json(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
}

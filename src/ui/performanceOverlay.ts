import { DE } from "../i18n/de.ts";
import { region } from "../i18n/locale.ts";

export const performanceModes = ["off", "fps", "details"] as const;
export type PerformanceMode = typeof performanceModes[number];
const key = "hafenkrone.ui.performance";
const capacity = 120;
const ms = new Intl.NumberFormat(region, { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function valid(value: unknown): value is PerformanceMode {
  return value === "fps" || value === "details" || value === "off";
}

// Keep the actual time between draws, including hitches beyond the simulation's
// 100 ms cap. Idle camera time and time spent in other apps aren't slow frames.
export class FrameWindow {
  private intervals = new Float64Array(capacity);
  private loops = new Float64Array(capacity);
  private cursor = 0;
  private size = 0;
  private last?: number;
  pauses = 0;

  suspend() {
    this.last = undefined;
    this.size = this.cursor = 0;
  }

  draw(now: number, loopMs: number) {
    const previous = this.last;
    this.last = now;
    if (previous === undefined || now <= previous) return;
    const dt = now - previous;
    if (dt > 100) this.pauses++;
    this.intervals[this.cursor] = dt;
    this.loops[this.cursor] = loopMs;
    this.cursor = (this.cursor + 1) % capacity;
    this.size = Math.min(capacity, this.size + 1);
  }

  // Called at most four times a second. Only the graph needs a sorted copy.
  report(details: boolean) {
    if (!this.size) return null;
    const history: number[] = [];
    let elapsed = 0, count = 0, work = 0;
    for (let i = 1; i <= this.size; i++) {
      const index = (this.cursor + capacity - i) % capacity;
      const dt = this.intervals[index]!;
      if (details) history.push(dt);
      if (elapsed < 500) {
        count++;
        elapsed += dt;
        work += this.loops[index]!;
      } else if (!details) break;
    }
    const p95 = details ? history.slice().sort((a,b) => a-b)[Math.ceil(this.size * .95)-1]! : 0;
    return { fps: Math.round(1000 * count / elapsed), frame: elapsed / count, loop: work / count,
      p95, pauses: this.pauses, history: history.reverse() };
  }
}

export class PerformanceOverlay {
  mode: PerformanceMode = "off";
  private readonly root: HTMLElement;
  private readonly trial: boolean;
  private readonly panel = document.createElement("aside");
  private samples = new FrameWindow();
  private lastPaint = -Infinity;
  private idle = false;

  constructor(root: HTMLElement, trial: boolean) {
    this.root = root;
    this.trial = trial;
    this.panel.className = "frame-meter";
    this.panel.setAttribute("aria-label", DE.menu.performance);
    this.panel.setAttribute("aria-live", "off");
    const override = new URLSearchParams(location.search).get("perf");
    if (valid(override)) this.select(override, false);
    else {
      try { this.select((trial ? sessionStorage : localStorage).getItem(key), false); }
      catch { /* Storage can be blocked. */ }
    }
  }

  cycle() {
    this.select(performanceModes[(performanceModes.indexOf(this.mode) + 1) % performanceModes.length]);
  }

  select(mode: unknown, persist = true) {
    if (!valid(mode) || mode === this.mode) return;
    this.mode = mode;
    if (persist) {
      try { (this.trial ? sessionStorage : localStorage).setItem(key, mode); }
      catch { /* Keep the choice in memory. */ }
    }
    this.samples = new FrameWindow();
    this.lastPaint = -Infinity;
    this.idle = false;
    if (mode === "off") return this.panel.remove();
    this.panel.dataset.mode = mode;
    this.panel.innerHTML = `<strong>…</strong>${mode === "details" ? `
      <span class="meter-device"></span>
      <svg viewBox="0 0 240 36" preserveAspectRatio="none" aria-hidden="true">
        <path class="meter-guide" d="M0 24H240 M0 30H240"/>
        <path class="meter-line"/><path class="meter-slow"/>
      </svg>
      <span class="meter-times"></span><span class="meter-pauses"></span>` : ""}`;
    this.root.append(this.panel);
  }

  suspend() {
    this.samples.suspend();
    this.lastPaint = -Infinity;
  }

  frame(now: number, drawn: boolean, stopped: boolean, started: number) {
    if (this.mode === "off") return;
    if (stopped || !drawn) {
      if (this.idle) return;
      this.suspend();
      this.idle = true;
    } else {
      this.idle = false;
      this.samples.draw(now, this.mode === "details" ? performance.now() - started : 0);
      if (now - this.lastPaint < 250) return;
    }
    const data = this.samples.report(this.mode === "details");
    if (data) this.lastPaint = now;
    this.panel.querySelector("strong")!.textContent = this.idle ? DE.hud.paused : data ? data.fps + " FPS" : "…";
    if (this.mode !== "details") return;
    const canvas = document.querySelector<HTMLCanvasElement>("#wgpu-view") ?? document.querySelector<HTMLCanvasElement>("#game-canvas");
    const renderer = document.documentElement.dataset.renderer ?? "WebGL";
    this.panel.querySelector(".meter-device")!.textContent =
      renderer.replace("Rust · ", "") + (canvas ? "  " + canvas.width + "×" + canvas.height : "");
    this.panel.querySelector(".meter-pauses")!.textContent = ">100 ms  " + this.samples.pauses;
    if (!data) return;
    this.panel.querySelector(".meter-times")!.textContent =
      `${DE.menu.frame} ${ms.format(data.frame)} ms   P95 ${Math.round(data.p95)} ms   ${DE.menu.loop} ${ms.format(data.loop)} ms`;
    let line = "", slow = "";
    data.history.forEach((value, i) => {
      const x = (capacity - data.history.length + i) * 2 + 1;
      const bar = "M" + x + " 36v-" + Math.min(36, Math.max(1, Math.round(value * .36)));
      if (value > 100) slow += bar;
      else line += bar;
    });
    this.panel.querySelector(".meter-line")!.setAttribute("d", line);
    this.panel.querySelector(".meter-slow")!.setAttribute("d", slow);
  }
}

import { DE } from "../i18n/de.ts";
import { region } from "../i18n/locale.ts";
import type { RenderTelemetry } from "../render/threeRenderer.ts";

export const performanceModes = ["off", "fps", "bar", "details"] as const;
export type PerformanceMode = typeof performanceModes[number];
const key = "hafenkrone.ui.performance";
const capacity = 120;
const ms = new Intl.NumberFormat(region, { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function valid(value: unknown): value is PerformanceMode {
  return value === "fps" || value === "bar" || value === "details" || value === "off";
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

function fpsTone(fps: number): "good" | "warn" | "low" {
  if (fps >= 54) return "good";
  if (fps >= 35) return "warn";
  return "low";
}

function heapMb(): number | null {
  const perf = performance as Performance & { memory?: { usedJSHeapSize?: number } };
  const used = perf.memory?.usedJSHeapSize;
  return typeof used === "number" && used > 0 ? Math.round(used / 1_048_576) : null;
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
    const p95 = details ? history.slice().sort((a, b) => a - b)[Math.ceil(this.size * .95) - 1]! : 0;
    return {
      fps: Math.round(1000 * count / elapsed),
      frame: elapsed / count,
      loop: work / count,
      p95,
      pauses: this.pauses,
      history: history.reverse(),
    };
  }
}

export class PerformanceOverlay {
  mode: PerformanceMode = "off";
  private readonly root: HTMLElement;
  private readonly trial: boolean;
  private readonly onChange?: () => void;
  private readonly panel = document.createElement("aside");
  private samples = new FrameWindow();
  private lastPaint = -Infinity;
  private idle = false;

  constructor(root: HTMLElement, trial: boolean, onChange?: () => void) {
    this.root = root;
    this.trial = trial;
    this.onChange = onChange;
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
    if (mode === "off") {
      this.panel.remove();
      this.onChange?.();
      return;
    }
    this.panel.dataset.mode = mode;
    this.panel.dataset.tone = "good";
    if (mode === "fps") {
      this.panel.innerHTML = `<span class="meter-dot" aria-hidden="true"></span><strong>…</strong>`;
    } else if (mode === "bar") {
      this.panel.innerHTML = `
        <span class="meter-dot" aria-hidden="true"></span>
        <strong>…</strong>
        <span class="meter-bar-ms"></span>
        <svg class="meter-spark" viewBox="0 0 120 20" preserveAspectRatio="none" aria-hidden="true">
          <path class="meter-guide" d="M0 10H120 M0 15H120"/>
          <path class="meter-area"/>
          <path class="meter-line"/>
          <path class="meter-slow"/>
        </svg>
        <span class="meter-scene"></span>
        <span class="meter-device"></span>`;
    } else {
      this.panel.innerHTML = `
        <div class="meter-head">
          <span class="meter-dot" aria-hidden="true"></span>
          <strong>…</strong>
          <span class="meter-low"></span>
          <span class="meter-device"></span>
        </div>
        <div class="meter-graph">
          <svg viewBox="0 0 240 42" preserveAspectRatio="none" aria-hidden="true">
            <path class="meter-guide" d="M0 14H240 M0 28H240"/>
            <path class="meter-area"/>
            <path class="meter-line"/>
            <path class="meter-slow"/>
          </svg>
          <span class="meter-scale" aria-hidden="true"><i>33ms</i><i>17ms</i></span>
        </div>
        <div class="meter-grid">
          <span class="meter-times"></span>
          <span class="meter-pauses"></span>
          <span class="meter-scene"></span>
          <span class="meter-extra"></span>
        </div>`;
    }
    this.root.append(this.panel);
    this.onChange?.();
  }

  suspend() {
    this.samples.suspend();
    this.lastPaint = -Infinity;
  }

  frame(
    now: number,
    drawn: boolean,
    stopped: boolean,
    started: number,
    telemetry?: RenderTelemetry | null,
  ) {
    if (this.mode === "off") return;
    const detailed = this.mode === "bar" || this.mode === "details";
    if (stopped || !drawn) {
      if (this.idle) return;
      this.suspend();
      this.idle = true;
    } else {
      this.idle = false;
      this.samples.draw(now, detailed ? performance.now() - started : 0);
      if (now - this.lastPaint < 250) return;
    }
    const data = this.samples.report(detailed);
    if (data) this.lastPaint = now;
    this.panel.dataset.tone = this.idle || !data ? "idle" : fpsTone(data.fps);
    this.panel.querySelector("strong")!.textContent = this.idle ? DE.hud.paused : data ? data.fps + " FPS" : "…";
    if (!detailed) return;

    const canvas = document.querySelector<HTMLCanvasElement>("#wgpu-view") ?? document.querySelector<HTMLCanvasElement>("#game-canvas");
    const renderer = (document.documentElement.dataset.renderer ?? "WebGL").replace("Rust · ", "");
    const dpr = Math.round((window.devicePixelRatio || 1) * 10) / 10;
    const deviceEl = this.panel.querySelector(".meter-device");
    if (deviceEl) {
      deviceEl.textContent =
        renderer + (canvas ? `  ${canvas.width}×${canvas.height}` + (this.mode === "details" && dpr > 1 ? ` @${dpr}x` : "") : "");
    }

    const sceneEl = this.panel.querySelector(".meter-scene");
    if (sceneEl) {
      if (telemetry) {
        const crowd = telemetry.walkers + telemetry.carts;
        sceneEl.textContent = this.mode === "bar"
          ? `${DE.menu.draws} ${telemetry.draws} · ${DE.menu.tris} ${formatCompact(telemetry.triangles)}`
          : `${DE.menu.draws} ${telemetry.draws}  ${DE.menu.tris} ${formatCompact(telemetry.triangles)}  ${DE.menu.crowd} ${crowd}`;
      } else {
        sceneEl.textContent = "";
      }
    }

    const pausesEl = this.panel.querySelector(".meter-pauses");
    if (pausesEl) {
      pausesEl.textContent = `>100 ms  ${this.samples.pauses}`;
      pausesEl.classList.toggle("has-pauses", this.samples.pauses > 0);
    }

    if (!data) {
      if (this.idle) {
        const barMs = this.panel.querySelector(".meter-bar-ms");
        if (barMs) barMs.textContent = "—";
        const lowEl = this.panel.querySelector(".meter-low");
        if (lowEl) lowEl.textContent = "";
        const timesEl = this.panel.querySelector(".meter-times");
        if (timesEl) timesEl.textContent = "—";
        const extraEl = this.panel.querySelector(".meter-extra");
        if (extraEl) extraEl.textContent = "";
        this.panel.querySelector(".meter-line")?.setAttribute("d", "");
        this.panel.querySelector(".meter-area")?.setAttribute("d", "");
        this.panel.querySelector(".meter-slow")?.setAttribute("d", "");
      }
      return;
    }

    const sorted = data.history.slice().sort((a, b) => a - b);
    const maxFrame = sorted[sorted.length - 1] ?? data.frame;
    const low1Ms = sorted[Math.max(0, Math.ceil(sorted.length * 0.99) - 1)] ?? data.p95;
    const low1Fps = low1Ms > 0 ? Math.round(1000 / low1Ms) : data.fps;

    if (this.mode === "bar") {
      const barMs = this.panel.querySelector(".meter-bar-ms");
      if (barMs) {
        barMs.textContent = `${ms.format(data.frame)} ms · ${DE.menu.loop} ${ms.format(data.loop)} ms`;
      }
      this.paintGraph(data.history.slice(-60), 120, 20, 60);
      return;
    }

    const lowEl = this.panel.querySelector(".meter-low");
    if (lowEl) lowEl.textContent = `1% ${low1Fps}`;

    const timesEl = this.panel.querySelector(".meter-times");
    if (timesEl) {
      timesEl.textContent =
        `${DE.menu.frame} ${ms.format(data.frame)} ms  P95 ${Math.round(data.p95)}  Max ${Math.round(maxFrame)}`;
    }

    const extraEl = this.panel.querySelector(".meter-extra");
    if (extraEl) {
      const parts = [`${DE.menu.loop} ${ms.format(data.loop)} ms`];
      if (telemetry && telemetry.submitMs > 0) parts.push(`${DE.menu.submit} ${ms.format(telemetry.submitMs)} ms`);
      const mem = heapMb();
      if (mem !== null) parts.push(`RAM ${mem} MB`);
      extraEl.textContent = parts.join("  ");
    }

    this.paintGraph(data.history, 240, 42, capacity);
  }

  private paintGraph(history: number[], width: number, height: number, maxPoints: number) {
    if (!history.length) return;
    // Scale 0..50 ms linearly across the graph height (16.7ms sits cleanly at 1/3 height, 33.3ms at 2/3)
    const step = width / maxPoints;
    const startIdx = maxPoints - history.length;
    let line = "";
    let slow = "";
    let firstX = 0;
    let lastX = 0;
    for (let i = 0; i < history.length; i++) {
      const value = history[i]!;
      const x = Math.round(((startIdx + i) * step + step * 0.5) * 10) / 10;
      const y = Math.round((height - Math.min(height - 1, Math.max(1.5, (value / 50) * height))) * 10) / 10;
      if (i === 0) {
        firstX = x;
        line = `M${x} ${y}`;
      } else {
        line += `L${x} ${y}`;
      }
      lastX = x;
      if (value > 100) {
        slow += `M${x} ${height}V1`;
      }
    }
    const area = line ? `${line}L${lastX} ${height}L${firstX} ${height}Z` : "";
    this.panel.querySelector(".meter-line")?.setAttribute("d", line);
    this.panel.querySelector(".meter-area")?.setAttribute("d", area);
    this.panel.querySelector(".meter-slow")?.setAttribute("d", slow);
  }
}

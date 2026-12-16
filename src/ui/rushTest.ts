import { PLAY as T } from "../i18n/playtest.ts";
import { language, region } from "../i18n/locale.ts";
import { panel } from "./playtest.ts";

export function frameReport(intervals: number[]) {
  const sorted = intervals.filter(n => n > 0 && Number.isFinite(n)).sort((a,b) => a-b);
  if (!sorted.length) return null;
  return {
    p95: Math.round(sorted[Math.ceil(sorted.length * .95)-1]!),
    worst: Math.round(sorted.at(-1)!),
    pauses: sorted.filter(n => n > 100).length,
  };
}

const duration = 72_000;
const webgl = "WebGL";
const rust = "Rust · WebGPU";

// Only the isolated rush archive can run the camera test. No network reporting.
export function measureRush(camera: {yaw:number; distance:number}, speed: (s:0|1) => void) {
  const engine = document.documentElement.dataset.renderer === rust ? rust : webgl;
  const app = document.getElementById("app")!;
  const stop = document.createElement("button");
  stop.className = "btn btn-teal rush-timer";
  document.body.append(stop);
  app.inert = true;
  const startYaw = camera.yaw, startDistance = camera.distance;
  const times: number[] = [];
  let started = 0, last = 0, remaining = -1, closed = false;
  const size = () => innerWidth + "×" + innerHeight;
  const viewport = size();
  // Only an explicit comparison carries a result to the next page. Keep it
  // local to this tab, and drop it if the viewport or actual renderer differs.
  const key = "hafenkrone.rush." + viewport;
  const other = engine === rust ? webgl : rust;
  let previous: ReturnType<typeof frameReport> = null;
  try {
    const prior = JSON.parse(sessionStorage.getItem(key) ?? "null");
    sessionStorage.removeItem(key);
    if (prior?.engine === other && Date.now() - prior.time < 60_000 &&
        [prior.p95, prior.worst, prior.pauses].every(n => Number.isSafeInteger(n) && n >= 0)) {
      previous = prior;
    }
  } catch { /* Storage is optional for a single run. */ }
  function finish(complete: boolean) {
    if (closed) return;
    closed = true;
    document.removeEventListener("visibilitychange", hide);
    stop.remove();
    app.inert = false;
    speed(0);
    const report = complete && frameReport(times);
    const {body} = panel(T.measure);
    const query = new URLSearchParams({island:"rush",lang:language,measure:"1"});
    const perf = document.querySelector<HTMLElement>(".frame-meter")?.dataset.mode;
    if (perf === "fps" || perf === "bar" || perf === "details") query.set("perf", perf);
    if (engine === rust) query.set("engine","webgl");
    const result = report ? `<table class="rush-results">
      <thead><tr><th></th><th scope="col">${engine}</th>${previous ? `<th scope="col">${other}</th>` : ""}</tr></thead>
      <tbody>${(["p95","worst","pauses"] as const).map(metric => {
        const cell = (n: number) => `<td>${n.toLocaleString(region)}${metric === "pauses" ? "" : " ms"}</td>`;
        return `<tr><th scope="row">${metric === "p95" ? T.typical : T[metric]}</th>${cell(report[metric])}${previous ? cell(previous[metric]) : ""}</tr>`;
      }).join("")}</tbody>
      </table>` : `<p>${T.interrupted}</p>`;
    body.innerHTML = `<h3>${engine} · ${viewport}</h3>${result}
      <p>${T.measureNote}</p>
      <div class="row"><a class="btn btn-teal" href="">${T.rerun}</a>
      ${engine === rust || ("gpu" in navigator && navigator.gpu && new URLSearchParams(location.search).get("engine") === "webgl") ?
        '<a class="btn" data-compare>' + T.compare(engine === rust ? webgl : rust) + '</a>' : ""}</div>`;
    body.querySelector("a")!.href = location.href;
    const link = body.querySelector<HTMLAnchorElement>("[data-compare]");
    if (link) {
      link.href = "?" + query;
      if (report) link.onclick = () => {
        try { sessionStorage.setItem(key, JSON.stringify({ ...report, engine, time: Date.now() })); }
        catch { /* Safari can disable storage. */ }
      };
    }
  }
  function hide() { if (document.hidden) finish(false); }
  function frame(now: number) {
    if (closed) return;
    if (document.hidden || size() !== viewport || document.documentElement.dataset.renderer !== engine) {
      finish(false);
      return;
    }
    if (!started) {
      started = now;
      speed(1);
    } else times.push(now-last);
    last = now;
    const elapsed = now-started;
    if (elapsed >= duration) return finish(true);
    const section = Math.floor(elapsed/6000) % 4;
    camera.yaw = startYaw + (section < 2 ? Math.PI/4 : 0);
    camera.distance = startDistance * (section === 1 || section === 2 ? Math.exp(-.248) : 1);
    const seconds = Math.ceil((duration-elapsed)/1000);
    if (seconds !== remaining) {
      remaining = seconds;
      stop.textContent = engine + " · " + seconds + " s · " + T.stop;
    }
    requestAnimationFrame(frame);
  }
  stop.onclick = () => finish(false);
  document.addEventListener("visibilitychange", hide);
  requestAnimationFrame(frame);
}

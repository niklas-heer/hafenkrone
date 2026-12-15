import type { Lab } from "./lab.ts";
import { scenarios, type Scenario } from "./scenarios.ts";
import {
  encodeFrontierSeed,
  FRONTIER_SHAPES,
  FRONTIER_SIZES,
  type FrontierSettings,
} from "../engine/frontiers.ts";
import { DAYS_PER_SEASON, TICKS_PER_DAY } from "../engine/calendar.ts";
import { TICK_MS } from "../engine/buildings.ts";
import type { GoodType } from "../engine/types.ts";

export function mount(api: Lab) {
  const host = document.createElement("aside");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  const options = (xs: readonly (string | number)[]) => xs.map((x) => `<option>${x}</option>`).join("");
  root.innerHTML = `<style>
 :host{font:14px/1.45 system-ui;color:#f5f4e3;font-variant-numeric:tabular-nums}
 details{position:fixed;left:8px;top:15vh;max-height:80dvh;width:min(380px,96vw);overflow:auto;background:#082e35fb;border:1px solid #c09856;border-radius:12px;z-index:3000;box-sizing:border-box;touch-action:pan-y;box-shadow:0 6px 25px #00262f44}
 details:not([open]){width:auto}summary{cursor:pointer;font-weight:bold;padding:12px;color:#ffdd93;background:#103e43;position:sticky;top:0}
 section{padding:9px 12px;display:grid;gap:6px;border-top:1px solid #386063}
 output,small{color:#aedcd5}output{display:block;font-size:12px;margin:6px 12px}
 .row{display:flex;align-items:center;gap:6px}
 input,button,select{font:inherit;min-width:0;width:100%;min-height:44px;padding:4px 8px;border-radius:6px;border:1px solid #447174;box-sizing:border-box;background:#16464b;color:white;flex:1}
 input::placeholder{color:#c3dad5}
 button{background:#ffdf9a;color:#142f34;cursor:pointer;font-weight:600;flex:0 0 auto;width:auto}button:hover{background:#fff1c6}
 button[aria-pressed=true]{background:#76e0c2}
 #scene{flex:2}#size{max-width:70px}#n{max-width:57px}
 #file{font-size:12px;padding:10px 6px}
 canvas{position:fixed;inset:0;pointer-events:none;z-index:15}
 pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;user-select:text;margin:0;color:#cdf8e2}
 [role=alert]{color:#ffb99b}
 </style><canvas hidden></canvas><details open><summary>Hafenkrone lab · isolated</summary>
 <output></output>
 <section>
 <div class="row"><select aria-label="Scenario" id="scene">${Object.entries(scenarios)
   .map(([id, label]) => `<option value="${id}">${label}</option>`)
   .join("")}</select><button id="load">Load</button></div>
 <div class="row"><input aria-label="Optional seed" id="seed" placeholder="Seed override" type="number"><button id="map">Use map below</button></div>
 <div class="row"><select aria-label="Island shape" id="shape">${options(FRONTIER_SHAPES)}</select>
 <select aria-label="Width" id="size">${options(FRONTIER_SIZES)}</select> #<input aria-label="Map number" id="num" type="number" min="1" max="999999" value="1492"></div>
 <div role="alert"></div>
 </section><section>
 <div class="row"><button id="pause">Pause / play</button> <input aria-label="Amount" id="n" type="number" min="1" value="1">
 <select aria-label="Time unit" id="unit">${options(["tick", "second", "minute", "day", "season"])}</select> <button id="step">Step</button></div>
 <div class="row"><select aria-label="Event" id="event">${options(["merchant", "festival", "crisis", "drought", "fire"])}</select> <button id="inject">Trigger</button>
 <select aria-label="Camera" id="camera">${options(["town", "harbor", "close", "overview"])}</select> <button id="view">Frame</button></div>
 </section><section>
 <div class="row"><button id="export">Snapshot ↓</button><input id="file" aria-label="Import snapshot" type="file" accept=".json"></div>
 <div class="row"><input id="building" aria-label="Building ID" type="number" placeholder="Building ID"> <button id="focus">Inspect</button>
 <button id="routes" aria-pressed="false">Routes</button></div>
 <small hidden>Gold carries cargo. Blue carts travel empty. Red marks stalled production.</small>
 <div class="row"><select aria-label="Inspect" id="inspect">${options(["inventory", "workshops", "buildings", "residents", "deliveries", "performance"])}</select>
 <select aria-label="Goods flow" id="good">${options(Object.keys(api.state().goods))}</select></div>
 <pre></pre></section></details>`;
  const el = (id: string) => root.querySelector<HTMLInputElement>("#" + id)!;
  const msg = root.querySelector("[role=alert]")!;
  const run = (id: string, fn: () => unknown, event = "click") =>
    el(id).addEventListener(event, async () => {
      msg.textContent = "";
      try {
        await fn();
      } catch (err) {
        msg.textContent = String(err);
      }
    });
  for (const evt of ["keydown", "keyup", "wheel", "pointerdown"])
    host.addEventListener(evt, (e) => e.stopPropagation());
  el("scene").value = new URLSearchParams(location.search).get("scenario") ?? "fresh";
  el("seed").value = new URLSearchParams(location.search).get("seed") ?? "";
  el("shape").value = "cape";
  el("size").value = "128";
  const load = () =>
    api.load(el("scene").value as Scenario, el("seed").value ? +el("seed").value : undefined);
  run("load", load);
  run("map", () => {
    el("seed").value = String(
      encodeFrontierSeed({
        size: +el("size").value,
        shape: el("shape").value,
        number: +el("num").value,
      } as FrontierSettings),
    );
    return load();
  });
  run("pause", () => api.speed(api.state().speed ? 0 : 1));
  run("step", () =>
    api.step(
      +el("n").value *
        [1, 1000 / TICK_MS, 60000 / TICK_MS, TICKS_PER_DAY, TICKS_PER_DAY * DAYS_PER_SEASON][
          root.querySelector<HTMLSelectElement>("#unit")!.selectedIndex
        ]!,
    ),
  );
  run("inject", () => api.event(el("event").value));
  run("view", () => api.preset(el("camera").value));
  run("focus", () => api.focus(+el("building").value));
  run("export", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([api.export()], { type: "application/json" }));
    a.download = "island-" + api.state().seed + "-" + api.state().tick + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  run(
    "file",
    async () => {
      const f = el("file").files?.[0];
      if (f) api.import(await f.text());
      el("file").value = "";
    },
    "change",
  );
  const canvas = root.querySelector("canvas")!;
  run("routes", () => {
    canvas.hidden = !canvas.hidden;
    el("routes").setAttribute("aria-pressed", String(!canvas.hidden));
    root.querySelector("small")!.hidden = canvas.hidden;
  });
  setInterval(() => {
    const s = api.state();
    if (!canvas.hidden) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
      const c = canvas.getContext("2d")!;
      c.lineWidth = 3;
      for (const cart of s.carts) {
        c.beginPath();
        c.strokeStyle = cart.amount ? "#ffe160" : "#4ef5ff";
        const pos = api.point(cart.x, cart.y);
        c.moveTo(pos.x, pos.y);
        for (const tile of cart.path.slice(cart.pathIndex)) {
          const p = api.point(tile.x, tile.y);
          c.lineTo(p.x, p.y);
        }
        c.stroke();
      }
      for (const b of api.buildings())
        if (b.produces && !["incoming_input", "working", "constructing"].includes(b.status)) {
          const p = api.point(b.x, b.y);
          c.fillStyle = "#a13123";
          c.fillRect(p.x, p.y, 110, 18);
          c.fillStyle = "white";
          c.fillText(b.id + " " + b.status, p.x + 2, p.y + 13);
        }
    }
    if (!root.querySelector("details")!.open) return;
    root.querySelector("output")!.textContent =
      api.error ||
      (!api.ready
        ? "Generating…"
        : s.seed + " · tick " + s.tick + " · " + s.speed + "× · " + s.buildings.length + " buildings");
    const kind = el("inspect").value;
    const frames = api.samples.slice(-60);
    el("good").hidden = kind !== "inventory";
    if (api.selected() !== null && root.activeElement !== el("building"))
      el("building").placeholder = "Selected " + api.selected();
    const data =
      kind === "inventory"
        ? { gold: s.gold, ...s.goods, flow: api.flow(el("good").value as GoodType) }
        : kind === "residents"
          ? api.residents()
          : kind === "deliveries"
            ? s.carts
            : kind === "performance"
              ? {
                  ...api.graphics(),
                  renderedFps:
                    (1000 * frames.filter((f) => f.drawn).length) / frames.reduce((n, f) => n + f.dt, 0),
                  last: frames.at(-1),
                }
              : api
                  .buildings()
                  .filter((b) => kind === "buildings" || b.produces)
                  .map((b) => [
                    b.id,
                    b.type,
                    b.status,
                    b.consumes ?? "",
                    b.inputBuffer,
                    "→",
                    b.produces ?? "",
                    b.outputBuffer,
                  ]);
    root.querySelector("pre")!.textContent = Array.isArray(data)
      ? data.map((x) => JSON.stringify(x)).join("\n")
      : JSON.stringify(data, null, 2);
  }, 200);
}

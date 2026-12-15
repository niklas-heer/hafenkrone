import { DE } from "../../../src/i18n/de.ts";
import { DISTRICT as copy } from "../../../src/i18n/district.ts";
import { buildingCenter } from "../../../src/engine/pathfinding.ts";
import { START_HOUR, TICKS_PER_DAY } from "../../../src/engine/calendar.ts";
import { clock, inspect, rate, totals } from "./day.mjs";
import { districtInput } from "./plan.mjs";

const hhmm = t => [Math.floor(t/(60*rate)),Math.floor(t/rate)%60]
  .map(n => String(n).padStart(2,"0")).join(":");

export function districtView(host) {
  const box = document.createElement("details");
  box.id = "district";
  box.hidden = true;
  box.style.cssText = `position:fixed;right:max(12px,env(safe-area-inset-right));top:26%;z-index:16;
    background:#103e43fa;color:#fff4d8;border:1px solid #c09856;border-radius:12px;
    padding:0 14px;font:14px/1.5 system-ui;max-width:80vw;max-height:55dvh;overflow:auto;
    font-variant-numeric:tabular-nums;box-shadow:0 5px 16px #04272e44`;
  box.innerHTML = `<summary style="cursor:pointer;padding:12px 0;color:#ffdf9a;font-weight:700">${copy.title}</summary>
    <output style="white-space:pre-line;display:block;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid #386063"></output>
    <label>${copy.person} <input min="1" value="1" type="number" style="width:74px;min-height:44px;font:inherit;border:1px solid #649490;border-radius:7px;background:#082e35;color:white;text-align:center"></label>
    <button style="min-height:44px;padding:8px 12px;cursor:pointer;border:none;background:#ffdf9a;color:#142f34;font-weight:bold;border-radius:7px">${copy.focus}</button>
    <p style="white-space:pre-line;color:#cee7db"></p>`;
  document.body.append(box);
  const input = box.querySelector("input"), info = box.querySelector("p"), output = box.querySelector("output");
  let day, slot, buildings, worker, state, signature, latest, error;
  const selected = () => day && inspect(day,input.valueAsNumber-1,slot);
  function show() {
    output.textContent = error ? copy.unavailable : copy.planning;
    info.textContent = "";
    if (!day || !latest) return;
    const s = latest;
    output.textContent = copy.count(s.atHome,s.working,s.walking,s.shopping) + "\n" +
      copy.shopping(s.purchases,s.delivered,s.unserved);
    const p = selected();
    if (!p) return;
    const place = id => DE.buildings[buildings.get(id).type].short + " #" + id;
    const goods = p.bought === "soldOut" ? copy.soldOut : p.bought ?
      (p.delivered ? copy.arrived : copy.paid)+" · "+DE.goods[p.bought] : "";
    info.textContent = [copy.route[p.phase], place(p.home),
      hhmm(p.times[1])+" · "+place(p.job),hhmm(p.times[3])+" · "+place(p.market),
      hhmm(p.times[5])+" · "+copy.route[6],goods,p.token ? copy.token : ""].filter(Boolean).join("\n");
  }
  input.oninput = show;
  box.ontoggle = show;
  box.querySelector("button").onclick = () => {
    const p = selected();
    if (!p) return;
    const frame = day.frames[slot];
    const b = buildings.get(p.phase===2 ? p.job : p.phase===4 ? p.market : p.home);
    let {x,y} = buildingCenter(b);
    for (let j=0; j<frame.length; j+=5) {
      if (frame[j]===p.id) { x=frame[j+1]; y=frame[j+2]; break; }
    }
    __hk.camera({targetX:x,targetZ:y,distance:9});
  };
  window.districtLab = {inspect:id => day && inspect(day,id,slot), totals:() => latest};

  function plan(s) {
    worker?.terminate();
    day = latest = error = null;
    buildings = new Map(s.buildings.map(b => [b.id,b]));
    show();
    const task = worker = new Worker(new URL("./worker.mjs", import.meta.url), {type:"module"});
    task.onerror = event => {
      task.terminate();
      if (worker !== task) return;
      error = event.message || copy.unavailable;
      show();
    };
    task.onmessage = ({data}) => {
      task.terminate();
      if (task !== worker) return;
      if (data.error) {
        error = data.error;
        console.warn("District plan",error);
        show();
        return;
      }
      day = data;
      slot = undefined;
      input.max = String(day.size);
      host.invalidateScene();
    };
    task.postMessage(districtInput(s));
  }

  return (r,s,time,items,stats) => {
    box.hidden = __hk.scenario() !== "district";
    if (box.hidden) {
      stats.district = null;
      if (state) {
        worker?.terminate();
        worker = state = day = latest = null;
      }
      return false;
    }
    // Replan on population changes, building edits, closures and the new day.
    // Ordinary stock consumption does not retroactively reroute travelers.
    let key = r.lastBuildingLayoutHash;
    for (const b of s.buildings) {
      if (b.type === "house") key = Math.imul(key ^ b.residents,16777619);
      if (b.paused || b.onFire) key = Math.imul(key ^ b.id,16777619);
    }
    const version = key + "/" + Math.floor((s.tick+START_HOUR*60)/TICKS_PER_DAY);
    if (state !== s || signature !== version) {
      state = s;
      signature = version;
      stats.district = null;
      stats.plans = (stats.plans ?? 0)+1;
      plan(s);
    }
    if (!day) return true;
    const now = clock(time);
    if (slot !== Math.floor(now)) {
      slot = Math.floor(now);
      latest = totals(day,slot);
      stats.district = {...latest, planMs:day.planMs};
      if (box.open) show();
    }
    const frame = day.frames[slot], f = now-slot;
    for (let i=0; i<frame.length; i+=5) {
      const x = frame[i+1]+(frame[i+3]-frame[i+1])*f;
      const z = frame[i+2]+(frame[i+4]-frame[i+2])*f;
      items.push(x,r.walkingHeight(x,z),z,5+(frame[i]%256)/256);
    }
    return true;
  };
}

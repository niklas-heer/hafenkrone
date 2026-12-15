import { DE } from "../../../src/i18n/de.ts";
import { DISTRICT as copy } from "../../../src/i18n/district.ts";
import { buildingCenter } from "../../../src/engine/pathfinding.ts";
import init, { District } from "../../../.lab/engine-lab/pkg/harbor_crowd.js";
import { DistrictEconomy } from "./economy.mjs";
import { clock, makeDay, rate } from "./day.mjs";
import { districtInput, planKey } from "./plan.mjs";

const hhmm = t => [Math.floor(t/(60*rate)),Math.floor(t/rate)%60]
  .map(n => String(n).padStart(2,"0")).join(":");

export async function districtView(host) {
  await init();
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
    <button id="find-cart" style="display:block;width:100%;margin-top:8px;min-height:44px;background:#1a5557;color:#ffdf9a;border:1px solid #649490;border-radius:7px;cursor:pointer;font-weight:bold">${copy.findCart}</button>
    <p style="white-space:pre-line;color:#cee7db"></p>`;
  document.body.append(box);
  const input = box.querySelector("input"), info = box.querySelector("p"), output = box.querySelector("output");
  const findCart = box.querySelector("#find-cart");
  let cartId = 0;
  findCart.onclick = () => {
    const carts = economy.traffic.moving.filter(c=>!c.arrived && !c.stationary);
    const cart = carts.find(c=>c.id>cartId) ?? carts[0];
    if (!cart) return;
    cartId = cart.id;
    __hk.camera({targetX:cart.nx,targetZ:cart.nz,distance:12,yaw:.38,pitchOffset:.73});
  };
  let day, slot, buildings, worker, economy, signature, latest, error, plans=0;
  const selected = () => day && economy.inspect(input.valueAsNumber-1,slot);
  function show() {
    output.textContent = error ? copy.unavailable : copy.planning;
    info.textContent = "";
    findCart.disabled = !day || !economy.traffic.moving.some(c=>!c.arrived && !c.stationary);
    findCart.style.opacity = findCart.disabled ? ".55" : "1";
    if (!day || !latest) return;
    const s = latest;
    output.textContent = copy.count(s.atHome,s.working,s.walking,s.shopping) + "\n" +
      copy.shopping(s.purchases,s.delivered,s.unserved)+"\n"+
      copy.pantry(s.pantry,s.soldOut)+"\n"+copy.carts(s.carts,s.waiting)+"\n"+copy.detours(s.detours);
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
  window.districtLab = {
    inspect:id => day && economy.inspect(id,slot),
    totals:() => latest,
    carts:() => economy?.traffic?.moving,
  };

  function reset(s,saved) {
    worker?.terminate();
    cartId = 0;
    worker = day = latest = error = signature = slot = null;
    economy = s ? new DistrictEconomy(s,saved) : null;
    box.hidden = !s;
    show();
  }

  function accept(data) {
    worker?.terminate();
    worker = null;
    if (data.error) {
      error = data.error;
      console.warn("District plan",error);
      show();
      return;
    }
    day = data;
    economy.plan(day);
    slot = undefined;
    input.max = String(day.size);
    host.invalidateScene();
  }

  function prepare(sync) {
    if (!economy) return;
    const s = economy.state;
    const version = planKey(s);
    if (signature===version) {
      if (day) return economy;
      if (!sync) return;
    }
    worker?.terminate();
    signature = version;
    plans++;
    day = latest = error = null;
    buildings = new Map(s.buildings.map(b => [b.id,b]));
    const data = districtInput(s);
    // __hk.step is synchronous and can cross several building changes
    // without yielding. Use the same Wasm planner on that path.
    if (sync) {
      const start = performance.now();
      const city = new District(data.roads,data.places);
      try {
        const plan = makeDay(city);
        plan.planMs = performance.now()-start;
        accept(plan);
      } finally {
        city.free();
      }
      return economy;
    }
    show();
    const task = worker = new Worker(new URL("./worker.mjs", import.meta.url), {type:"module"});
    task.onerror = event => {
      if (worker===task) accept({error:event.message || copy.unavailable});
    };
    task.onmessage = ({data}) => {
      if (worker===task) accept(data);
    };
    task.postMessage(data);
  }

  function draw(r,s,time,items,stats) {
    if (!economy) {
      stats.district = null;
      return false;
    }
    prepare(false);
    stats.plans = plans;
    if (!day) {
      stats.district = null;
      return true;
    }
    // Interpolate both groups over the same completed simulation interval.
    const fraction = s.speed && s.tick>0 ? time-s.tick : 1;
    const now = clock(s.tick-1+fraction);
    if (slot !== clock(s.tick)) {
      slot = clock(s.tick);
      latest = economy.totals(slot);
      stats.district = {...latest, planMs:day.planMs};
      if (box.open) show();
    }
    const frame = day.frames[Math.floor(now)], f = now-Math.floor(now);
    for (let i=0; i<frame.length; i+=5) {
      const x = frame[i+1]+(frame[i+3]-frame[i+1])*f;
      const z = frame[i+2]+(frame[i+4]-frame[i+2])*f;
      items.push(x,r.walkingHeight(x,z),z,5+(frame[i]%256)/256);
    }
    for (const c of economy.traffic.moving) {
      if (c.arrived && fraction===1) continue;
      const x = c.x+(c.nx-c.x)*fraction, z = c.z+(c.nz-c.z)*fraction;
      const y = r.walkingHeight(x,z);
      // The cart body, two pairs of wheels and canvas straps share one draw.
      const body = c.horizontal ? 6 : 7;
      items.push(x,y,z,body,x,y,z,body+2,x,y,z,body+2.25,x,y,z,body+2.5);
    }
    return true;
  }
  return {draw,reset,prepare,save:() => economy?.save()};
}

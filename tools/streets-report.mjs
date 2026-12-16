// Bundle only synthetic screenshots and aggregate counters, never a saved game.
import { readFileSync,writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { launch,watch } from "./browser-kit.mjs";
import assert from "node:assert/strict";

const root = ".lab/streets/";
const file = root+"Hafenkrone.html";
const image = name => "data:image/png;base64,"+readFileSync(root+name+".png").toString("base64");
const day = JSON.parse(readFileSync(root+"day.json","utf8")).find(r=>r.scenario==="district");
const {stats} = JSON.parse(readFileSync(root+"report.json","utf8"));
const fmt = n=>n.toLocaleString("en-US");
const gallery = [
  ["walk","On foot","Follow a resident from home to work, then to the market and back. The clock under each building marks a stop on that trip."],
  ["freight","By cart","Carts use the middle of the street. A driver waits for a gap or takes another route. The load stays on board until it arrives."],
  ["home-1180","At home","A shopper takes a loaf or a fish from the island stock. The household counts the meal once it arrives. Tap Mitgehen to follow someone from that home."],
];
const html = `<!doctype html>
<html lang="en" data-ha-style="default">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hafenkrone · An afternoon at the market</title>
<style>
:root{--bg:#fff8f6;--ink:#221a17;--muted:#594138;--accent:#a03b00;--paper:#fff;--line:#e1bfb2;--radius:16px;--mono:'SF Mono',Menlo,monospace;--display:'Space Grotesk',system-ui,sans-serif;--body:'Plus Jakarta Sans',system-ui,sans-serif}
@media(prefers-color-scheme:dark){:root{--bg:#181412;--paper:#251d19;--ink:#fff8f6;--accent:#ffb597;--muted:#e1bfb2;--line:#614336}}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--bg);font:16px/1.55 var(--body)}
main{max-width:1070px;margin:auto;padding:clamp(16px,4vw,48px)}
.brief-header{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
b,.useful-chip,summary{font:600 12px var(--mono);letter-spacing:.04em}
b{color:var(--accent);text-transform:uppercase}.answer-strip{display:flex;gap:8px;flex-wrap:wrap}
.useful-chip{border-radius:100px;border:1px solid var(--line);padding:7px 12px}
h1,h2{font:700 clamp(34px,5vw,62px)/1.07 var(--display);letter-spacing:-.05em;margin:24px 0 14px;text-wrap:balance}
h2{font-size:clamp(26px,3vw,34px);margin-top:0}
p{margin:0 0 18px;max-width:70ch;color:var(--muted)}
figure{margin:0}img{width:100%;display:block;border-radius:var(--radius)}
.primary-insight{position:relative;--split:38%;overflow:hidden;border-radius:var(--radius);background:var(--paper);aspect-ratio:1.6}
.primary-insight img{position:absolute;inset:0}.older{clip-path:inset(0 calc(100% - var(--split)) 0 0)}
.line{position:absolute;top:0;bottom:0;left:var(--split);background:white;width:2px;box-shadow:0 0 8px #0005}
.line::before{content:'↔';font-size:24px;text-align:center;line-height:44px;position:absolute;top:50%;left:0;transform:translate(-50%,-50%);background:white;color:#221a17;border-radius:50%;width:44px;box-shadow:0 1px 5px #0005}
input{display:block;position:absolute;inset:0;cursor:ew-resize;width:100%;height:100%;margin:0;opacity:0}
input::-webkit-slider-thumb{height:44px;width:44px}
.primary-insight:focus-within,button:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.label{position:absolute;top:12px;left:12px;font:600 12px var(--mono);padding:6px 10px;background:#14120fdb;color:white;border-radius:8px}
.label.right{left:auto;right:12px}
figcaption{font-size:14px;color:var(--muted);padding:12px 0 0}
section{padding:32px 0;border-bottom:1px solid var(--line)}
nav{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}
button{color:var(--ink);font:600 14px var(--body);background:var(--paper);border:1px solid var(--line);min-height:44px;padding:8px 16px;cursor:pointer;border-radius:32px}
button[aria-pressed=true]{color:var(--bg);background:var(--accent);border-color:transparent}
summary{cursor:pointer;min-height:44px;padding:16px 0}
[hidden]{display:none}
@media(max-width:520px){button{padding:6px 10px}nav{gap:4px}section{padding:24px 0}}
</style>
<main class="insight-shell">
<header class="brief-header"><b>Hafenkrone / Field notes</b>
<div class="answer-strip"><span class="useful-chip">Island ${day.seed}</span><span class="useful-chip">${fmt(stats.assigned)} residents</span></div></header>
<div class="answer-panel">
<h1>An afternoon at the market</h1>
<p>Look at the street beside the striped stalls. Each person walking there has a destination. Each cart has to find a way through.</p>
<figure><div class="primary-insight"><img alt="The market crossing with people on both sides of the street" src="${image('crossing')}">
<img class="older" alt="The same crossing using the original street view" src="${image('classic')}">
<div class="line"></div><span class="label">Original</span><span class="label right">Inselwege</span>
<input aria-label="Amount of the original street view visible" type="range" min="0" max="100" value="38"></div>
<figcaption>Drag the divider or use the arrow keys. Both views use the same saved afternoon, camera and sunlight.</figcaption></figure>
</div>
<div class="evidence-stack"><section>
<h2>Where does the food go?</h2>
<nav aria-label="Choose a view">${gallery.map(([,label],i)=>'<button aria-pressed="'+(i===0)+'">'+label+'</button>').join("")}</nav>
${gallery.map(([key,label,copy],i)=>'<figure class="scene" '+(i?'hidden':'')+'><img alt="Hafenkrone · '+label+'" src="'+image(key)+'"><figcaption>'+copy+'</figcaption></figure>').join("")}
</section>
<section><h2>The evening count</h2>
<p>By midafternoon, residents had made ${fmt(stats.purchases)} purchases. Only ${fmt(stats.delivered)} had reached a home. People were still carrying the other ${fmt(stats.purchases-stats.delivered)} meals.</p>
<p>By midnight, all ${fmt(day.evening.delivered)} purchases had reached home. During the full day the busiest queue held ${day.peakQueue} carts. Drivers took ${fmt(day.detours)} detours.</p></section>
<details class="detail-drawer"><summary>How we checked the streets</summary>
<p>We built a dense test island with 418 homes. A Rust planner running as WebAssembly schedules each walk. The game checks real stock at checkout and reserves space for the carts. Three.js draws the result.</p>
<p>We replayed 1,440 island minutes, including a save and reload at the afternoon rush. A separate check found no collisions across ${fmt(day.moves)} cart movements. We checked the food total every minute, including food still in workshops, carts and baskets.</p>
<p>This is a simulation test on one purpose-built island. The divider compares two ways of drawing a single save. It does not measure frame rate or predict how fast a different island will grow.</p>
</details></div>
</main>
<script>
const slider=document.querySelector('input');
slider.oninput=()=>slider.parentElement.style.setProperty('--split',slider.value+'%');
const tabs=[...document.querySelectorAll('nav button')], views=document.querySelectorAll('.scene');
tabs.forEach((button,id)=>button.onclick=()=>tabs.forEach((tab,i)=>{tab.setAttribute('aria-pressed',String(i===id));views[i].hidden=i!==id}));
</script>
</html>`;
writeFileSync(file,html);
const browser=await launch();
try {
  const page=await browser.newPage();
  const check=watch(page);
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(resolve(file)).href);
  for (const width of [390,1180]) {
    await page.setViewportSize({width,height:820});
    await page.locator("input").focus();
    await page.keyboard.press("ArrowRight");
    assert.ok(await page.evaluate(()=>document.querySelector(".primary-insight").style.getPropertyValue("--split")===document.querySelector("input").value+"%"));
    for (const name of ["By cart","At home","On foot"]) {
      await page.getByRole("button",{name}).click();
      assert.equal(await page.locator(".scene:visible img").getAttribute("alt"),"Hafenkrone · "+name);
      assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth && [...document.images].every(i=>i.naturalWidth)));
    }
  }
  check();
} finally { await browser.close(); }
console.log(file);

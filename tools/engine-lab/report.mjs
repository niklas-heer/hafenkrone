import { writeFileSync } from "node:fs";

// Keep the captures next to the report. Opening it from disk needs no server.
export function report(out, { browser, count, viewport, results }) {
  const names = {three:"Three.js · WebGL", "three-gpu":"Three.js · WebGPU", wgpu:"Rust · wgpu (legacy)",
    "wgpu-streets":"Rust · wgpu (streets)", ocean:"Sea & atmosphere", grove:"Crowds & trees"};
  const scenes = {merchant:"Harbour", city:"City", district:"Shopping rush"};
  const scenesPresent = Object.keys(scenes).filter(scene => results.some(r => r.scene===scene));
  const options = scenesPresent.flatMap(scene => {
    const labels = scene === "merchant" ? [["","Day"],["-18.5","Sunset"],["-22","Night"]] : [["",""]];
    return labels.map(([suffix,label]) => `<option value="${scene}${suffix}">${scenes[scene]}${label && " · "+label}</option>`);
  });
  const html = `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Hafenkrone · Island renderer comparison</title>
  <style>
  body{background:#092126;color:#fcf1d4;font:15px/1.5 system-ui;margin:auto;max-width:1180px;padding:clamp(10px,2vw,20px)}
  header,.labels{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
  h1{font:600 clamp(24px,4vw,36px) Georgia;margin:0}p{color:#c0d4ce}
  select{font:inherit;border:1px solid #649490;background:#14383b;color:inherit;padding:10px;border-radius:10px}
  #photo{margin-top:16px;position:relative;aspect-ratio:${viewport.width}/${viewport.height};overflow:hidden;border-radius:14px;cursor:ew-resize;touch-action:pan-y}
  img{width:100%;position:absolute;inset:0;pointer-events:none;user-select:none}
  #cut{position:absolute;height:100%;width:2px;background:#ffe5a0;box-shadow:0 0 5px #1c2324}
  #split{width:100%;height:44px;margin:0;accent-color:#e8c77d;cursor:ew-resize}
  .row{display:grid;grid-template-columns: minmax(124px,1fr) minmax(60px,2fr) 64px 64px;gap:10px;align-items:center;margin-top:8px;font-variant-numeric:tabular-nums}
  b{font-weight:600}i{height:13px;border-radius:4px;background:#77c7bc}i.picked{background:#e8c77d}
  .labels{color:#e8c77d}small{color:#c0d4ce}
  @media(max-width:480px){.row{grid-template-columns:116px 1fr 40px 48px;gap:4px;font-size:12px}
    .labels span{display:none}select{font-size:14px;padding:10px 6px}}
  </style>
  <header><h1>Hafenkrone</h1><div><select aria-label="View" id="scene">${options.join("")}</select>
  <select id="mode" aria-label="Compare with"></select></div></header>
  <div id="photo"><img alt="" id="original"><img alt="" id="experiment"><div id="cut"></div></div>
  <input id="split" type="range" min="0" max="100" value="50" aria-label="Move comparison divider">
  <div class="labels"><b id="a"></b><span>Drag across the island to compare</span><b id="b"></b></div>
  <h2>Camera orbit</h2>
  <div class="row"><b>Renderer</b><span>Mean CPU time</span><b>ms</b><b>p95 ms</b></div><div id="chart"></div>
  <p>${count} frames per scene at ${viewport.width} × ${viewport.height} in Chrome ${browser}.
  The bars show main loop CPU time per frame. The last column shows the 95th percentile frame interval.
  Lower values are better. Sunset and night use the daytime timings.</p>
  <small id="limits"></small> <a style="color:#e8c77d" href="results.json">Run data</a>
  <script>
  const results=${JSON.stringify(results)}, names=${JSON.stringify(names)};
  const get=id=>document.getElementById(id);
  const scene=get("scene"), mode=get("mode"), slider=get("split");
  function cut(){get("experiment").style.clipPath="inset(0 0 0 "+slider.value+"%)";get("cut").style.left=slider.value+"%"}
  function refresh(){
    const left=scene.value.split("-")[0], rows=results.filter(r=>r.scene===left);
    const base=rows.find(r=>r.mode==="three")||rows[0], saved=mode.value||"ocean";
    mode.replaceChildren(...rows.filter(r=>r!==base||rows.length===1).map(r=>new Option(names[r.mode],r.mode)));
    if([...mode.options].some(o=>o.value===saved)) mode.value=saved;
    get("original").src=base.mode+"-"+scene.value+".png";
    get("experiment").src=mode.value+"-"+scene.value+".png";
    get("a").textContent=names[base.mode];get("b").textContent=names[mode.value];
    const max=Math.max(...rows.map(r=>r.cpuMs),.001);
    get("chart").replaceChildren(...rows.map(r=>{
      const row=document.createElement("div");row.className="row";
      row.innerHTML='<span>'+names[r.mode]+'</span><i class="'+(r.mode===mode.value?'picked':'')+'" style="width:'+100*r.cpuMs/max+'%"></i><span>'+r.cpuMs.toFixed(2)+'</span><span>'+r.p95Ms.toFixed(2)+'</span>';
      return row;
    }));
    get("limits").textContent=left==="district"?"Rust · wgpu (streets) shares the production street planner and economy; the legacy Rust district experiment stays in its dedicated runner.":"Each renderer uses the same camera and buildings. Rust · wgpu (streets) shares the production street planner; legacy wgpu keeps the older traffic simulation. Effects and lighting vary. These samples exclude loading.";
    cut();
  }
  const photo=get("photo");
  function drag(e){
    const bounds=photo.getBoundingClientRect();
    slider.value=100*(e.clientX-bounds.left)/bounds.width;
    cut();
  }
  photo.onpointerdown=e=>{photo.setPointerCapture(e.pointerId);drag(e)};
  photo.onpointermove=e=>{if(photo.hasPointerCapture(e.pointerId)) drag(e)};
  slider.oninput=cut;scene.onchange=mode.onchange=refresh;refresh();
  </script></html>`;
  writeFileSync(out+"/index.html",html,{flag:"wx"});
}

const esc = (v) => String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const metrics = [
  ["Lighthouse · s", (r) => r.lighthouseSeconds, 1],
  ["First festival · s", (r) => r.firstFestivalSeconds, 1],
  ["Residents", (r) => r.final.population],
  ["Gold", (r) => r.final.gold],
  ["House budgets · gold only", (r) => r.final.houseBudgets],
  ["Late gold / min", (r) => r.lateGold.perMinute],
  ["Losing minutes · late", (r) => r.lateGold.losingMinutes, 1],
  ["No fish · s", (r) => r.food.fish.seconds, 1],
  ["No wood · s", (r) => r.stock.wood.seconds, 1],
  ["No tools · s", (r) => r.stock.tools.seconds, 1],
  ["Idle workshops · %", (r) => +(r.workshops.idleShare * 100).toFixed(1), 1],
  ["Loaded leg · median s", (r) => r.deliveries.medianSeconds, 1],
  ["Longest decision gap · s", (r) => r.decisions.longestSeconds, 1],
  ["Longest shortage · s", (r) => r.recovery.longestSeconds, 1],
  ["Failed builds", (r) => r.builds.failed, 1],
  ["Voyages", (r) => r.final.voyages],
  ["Research", (r) => r.final.discoveries],
  ["Resident projects", (r) => r.final.projects],
  ["Honors", (r) => r.final.honors.length],
  ["Commission stage", (r) => r.final.commissionStage],
];
function chart(a, b, col, label) {
  const series = [a, b].map((r) => r.timeline.rows.map((row) => row[col]));
  const high = Math.max(1, ...series.flat()),
    low = Math.min(0, ...series.flat());
  return `<figure><figcaption>${label} · ${low} to ${high}</figcaption><svg viewBox="0 0 420 110" role="img" aria-label="${label} by minute">${series.map((values, i) => `<polyline stroke="${i ? "#076357" : "#b56818"}" stroke-width="${i ? 2 : 4}" fill="none" points="${values.map((y, x) => [10 + (400 * x) / (values.length - 1), 100 - (90 * (y - low)) / (high - low)]).join(" ")}"/>`).join("")}</svg></figure>`;
}
function compare({ profile, map, seed, before: a, after: b }) {
  const head = `<h2>${esc(profile)} · ${esc(map)} · ${seed}</h2>`;
  if (a.error || b.error) return head + "<p class=warn>" + esc(a.error ?? b.error) + "</p>";
  const rows = metrics.map(([label, read, worse]) => {
    const x = read(a),
      y = read(b);
    const regression = worse && x !== null && (y === null || y > x);
    return `<tr class="${regression ? "warn" : ""}"><td>${label}</td><td>${x ?? "–"}</td><td>${y ?? "–"}</td><td>${x === null || y === null ? "–" : +(y - x).toFixed(2)}</td></tr>`;
  });
  return (
    head +
    `<div>${chart(a, b, 1, "Treasury")}${chart(a, b, 3, "Population")}${chart(a, b, 6, "Fish")}</div>
 <table><tr><th>Measure</th><th>Before</th><th>After</th><th>Change</th></tr>${rows.join("")}</table>
 <details><summary>Goods, mistakes and decisions</summary><table><tr><th>Goods</th><th>Made before</th><th>Used before</th><th>Made after</th><th>Used after</th></tr>
 ${Object.keys(a.goods)
   .map(
     (k) =>
       `<tr><td>${esc(k)}</td><td>${a.goods[k].made}</td><td>${a.goods[k].used}</td><td>${b.goods[k].made}</td><td>${b.goods[k].used}</td></tr>`,
   )
   .join("")}</table>
 ${[a, b].map((r) => `<pre>${esc(JSON.stringify(r.mistakes))}\n${esc(r.trace.join("\n"))}</pre>`).join("")}</details>`
  );
}
export function renderReport({ settings, revisions, runs }) {
  const { raw, ...params } = settings;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Hafenkrone · Balance</title>
 <style>body{margin:3vw auto;padding:0 16px;max-width:980px;background:#faf6ea;color:#143d3b;font:16px/1.5 system-ui;font-variant-numeric:tabular-nums}h2{border-top:2px solid #caaa69;padding-top:1em}div{display:flex;flex-wrap:wrap}figure{margin:4px;flex:1 1 220px}table{width:100%;border-collapse:collapse}td,th{padding:5px;text-align:right;border-bottom:1px solid #cad6ce}td:first-child,th:first-child{text-align:left}.warn{background:#ffdfcd;color:#8c310c}details{margin:1em auto;overflow:auto}summary{cursor:pointer}pre{overflow:auto}code{overflow-wrap:anywhere}</style>
 <h1>Hafenkrone · Balance</h1><p><b style="color:#a25400">Before</b> and <b style="color:#076357">after</b> over ${settings.minutes} minutes. Each point covers one minute. Shaded rows flag longer waits, new failures or missed milestones for review. A dash means no observation.</p>
 <code>${esc(JSON.stringify({ params, revisions, fromSnapshot: !!raw }))}</code>
 <h2>Strategies after the change</h2><table><tr><th>Player and map</th><th>Gold</th><th>Residents</th><th>Active turns</th><th>Honors</th></tr>
 ${runs
   .filter((r) => !r.after.error)
   .map(
     ({ profile, map, after: r }) =>
       `<tr><td>${esc(profile)} · ${esc(map)}</td><td>${r.final.gold}</td><td>${r.final.population}</td><td>${r.decisions.beats}</td><td>${esc(r.final.honors.join(", ") || "–")}</td></tr>`,
   )
   .join("")}</table>
 ${runs.map(compare).join("")}</html>`;
}

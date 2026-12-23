/**
 * Takes the pictures for the build menu, the notices and the title screen from the game
 * itself: every building alone on a meadow, cut out of its surroundings.
 *
 *   HK_BROWSER=<Chrome with WebGPU> node tools/sprites.mjs [name…]
 *
 * Each view is drawn twice: as in the game, and with the building in white on black.
 * The second drawing becomes the picture's transparency.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { frames, muteTestPage, withLab } from "./browser-kit.mjs";

const SIZE = 320;
const MARGIN = 6;
const LIFT = 0.78;
const only = process.argv.slice(2);
/** Everything the menu shows, with the size of its plot and how far away the camera stands. */
const LAND = {
  market: [3, 13], woodcutter: [2, 9], sheep_farm: [3, 12], weaver: [2, 10], grain_farm: [3, 12], windmill: [2, 12],
  bakery: [2, 10], iron_mine: [2, 10], smithy: [2, 10], orchard: [3, 12], cider_press: [2, 10], chapel: [3, 14],
  fire_station: [2, 11], healer: [2, 10], rose_garden: [2, 8], linden: [1, 9], fountain: [2, 8], tavern: [2, 10],
  guildhall: [3, 15], school: [2, 12], library: [3, 16], observatory: [3, 16],
  house_1: [2, 9], house_2: [2, 10], house_3: [2, 11],
};
const names = [...Object.keys(LAND), "tree_0", "tree_1", "kontor", "fishery", "trader_ship", "cart"].filter((name) => !only.length || only.includes(name));

const ROUND = (site) => `(distance(i.world_pos.xz, vec2f(${site.x.toFixed(3)}, ${site.y.toFixed(3)})) < ${site.reach.toFixed(3)})`;
/** Shader edits, as [function, first statement]. The meadow's grass would hide the walls' feet. */
const bare = (sites) => [
  // Only the carter is a picture of a person. On a doorstep people are too small to read.
  ["shade_world\\(", `if rich && ((i.packed >> 16u) & 0xffu) >= 230u && !${ROUND(sites.cart)} { discard; }`],
  // The shore covers half of the quay wall.
  ["fs_terrain\\(", `if ${ROUND(sites.kontor)} { discard; }`], ["fs_ocean\\(", `if ${ROUND(sites.kontor)} { discard; }`],
  ["fs_figure\\(", `if !${ROUND(sites.cart)} { discard; }`],
  ["fs_grass\\(i: BladeOut", "discard;"], ["fs_flower\\(i: PetalOut", "discard;"], ["fs_flower_soft\\(i: PetalOut", "discard;"], ["fs_actor\\(", "discard;"],
];
const BLACK = "if true { return vec4f(0., 0., 0., 1.); }";
/** White for what belongs to one of the sites, black for the rest: boulders, neighbours, the ground. */
const mask = (sites) => {
  const mine = `if true { return vec4f(vec3f(select(0., 1., ${Object.values(sites).map(ROUND).join(" || ")})), 1.); }`;
  return [
    ["shade_world\\(", mine], ["fs_figure\\(", mine], ["shade_leaf\\(", mine],
    ["fs_terrain\\(", BLACK], ["fs_ocean\\(", BLACK], ["fs_water\\(", BLACK], ["fs_foam\\(i: FoamOut", BLACK], ["fs_sky\\(", BLACK],
    ["fs_effect\\(", "discard;"], ["fs_point\\(", "discard;"],
    ["fs_bright\\(", "if true { return vec4f(0.); }"], ["fs_occlusion\\(", "if true { return vec4f(1.); }"],
    // Each edit goes in front of the ones before it, so what is left out stays left out.
    ...bare(sites),
  ];
};

/** Runs in the page before the game: rewrites the shaders as they are compiled. */
function rewrite(edits) {
  const create = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (d) {
    let code = d.code;
    for (const [head, body] of edits) code = code.replace(new RegExp(`(fn ${head}[^{]*\\{)`), `$1 ${body}\n`);
    return create.call(this, { label: d.label, code });
  };
}

/** Clears the woods and sets every building on its own meadow, far from the others. */
async function arrange(land) {
  const { restore, snapshot } = await import("/src/dev/scenarios.ts");
  const { archive, meta } = restore(__hk.export());
  const town = Object.values(archive.towns)[0];
  const at = (x, y) => town.tiles[y * town.mapWidth + x];
  const model = town.buildings.find((b) => b.type === "kontor");
  const sites = {};
  const taken = town.buildings.map((b) => [b.x, b.y]);
  const free = (x, y, gap = 10, rim = 4) => {
    for (let dy = -rim; dy < rim + 3; dy++) for (let dx = -rim; dx < rim + 3; dx++) if (!["grass", "forest"].includes(at(x + dx, y + dy)?.terrain)) return false;
    return taken.every(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) >= gap);
  };
  const spots = [];
  for (let y = 5; y < town.mapHeight - 8; y++) for (let x = 5; x < town.mapWidth - 8; x++) if (free(x, y)) { spots.push([x, y]); taken.push([x, y]); }
  for (const name of ["tree_0", "tree_1"]) {
    const [x, y] = spots.shift();
    sites[name] = { x: x + 0.5, y: y + 0.5, reach: 1.6, tree: [x, y] };
  }
  for (const [name, [size]] of Object.entries(land)) {
    const spot = spots.shift();
    if (!spot) throw Error("No room for " + name);
    const [x, y] = spot, [, house, tier] = name.match(/^(house)_(\d)$/) ?? [];
    const id = town.nextBuildingId++;
    town.buildings.push({ ...model, id, type: house ?? name, x, y, tier: Number(tier ?? 1), residents: 0, facing: 0 });
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) at(x + dx, y + dy).buildingId = id;
    sites[name] = { x: x + size / 2, y: y + size / 2, reach: size * 0.72 + 0.4 };
  }
  // The cart is small and fits between two meadows.
  yard: for (let y = 5; y < town.mapHeight - 8; y++) for (let x = 5; x < town.mapWidth - 8; x++) {
    if (!free(x, y, 6, 1)) continue;
    town.carts = [{
      id: town.nextCartId++, role: "collect", homeBuildingId: model.id, targetBuildingId: model.id, good: "wood", amount: 2,
      state: "to_home", path: [{ x, y }, { x: x + 1, y }], pathIndex: 0, stepProgress: 0.5, x: x + 0.5, y,
    }];
    sites.cart = { x: x + 1, y: y + 0.5, reach: 1.6 };
    break yard;
  }
  // The trader's ship sails far out, where no pier or cliff stands behind it.
  sea: for (let y = 8; y < town.mapHeight - 8; y++) for (let x = 8; x < town.mapWidth - 8; x++) {
    let open = true;
    for (let dy = -6; dy <= 6 && open; dy++) for (let dx = -6; dx <= 6 && open; dx++) open = /water/.test(at(x + dx, y + dy).terrain);
    if (!open) continue;
    Object.assign(town.trader, { phase: "approaching", x, y });
    sites.trader_ship = { x, y, reach: 5 };
    break sea;
  }
  // A fishing hut wants a beach with open water in front.
  search: for (let y = town.mapHeight - 6; y > 4; y--) for (let x = 6; x < town.mapWidth - 6; x++) {
    if (Math.abs(x - model.x) < 12) continue;
    const own = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => at(x + dx, y + dy).terrain);
    if (!own.every((t) => t === "sand") || ![2, 3, 4].every((d) => /water/.test(at(x, y + d).terrain) && /water/.test(at(x + 1, y + d).terrain))) continue;
    const id = town.nextBuildingId++;
    town.buildings.push({ ...model, id, type: "fishery", x, y });
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) at(x + dx, y + dy).buildingId = id;
    sites.fishery = { x: x + 1, y: y + 1.4, reach: 3 };
    break search;
  }
  // Without the first street the quay ends where its wall ends.
  const streets = new Set(town.buildings.filter((b) => b.type === "road").map((b) => b.id));
  town.buildings = town.buildings.filter((b) => !streets.has(b.id));
  for (const tile of town.tiles) if (streets.has(tile.buildingId)) tile.buildingId = null;
  sites.kontor = { x: model.x + 1.5, y: model.y + 1.8, reach: 5 };
  for (const tile of town.tiles) if (tile.terrain === "forest") tile.terrain = "grass";
  for (const name of ["tree_0", "tree_1"]) Object.assign(at(...sites[name].tree), { terrain: "forest", variant: name === "tree_0" ? 0 : 1 });
  town.discoveries = ["school", "library", "observatory"];
  delete meta.camera;
  __hk.import(snapshot(archive, meta));
  __hk.hold = true;
  __hk.lightHour = 14.5;
  __hk.parade([]);
  document.getElementById("hud-root").style.visibility = "hidden";
  return sites;
}

/** Joins colour and mask, cuts the picture to its outline and fits it into a square. */
async function compose([colour, mask, size, margin, lift]) {
  const load = async (data) => createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob());
  const [a, m] = await Promise.all([load(colour), load(mask)]);
  const canvas = new OffscreenCanvas(a.width, a.height), g = canvas.getContext("2d", { willReadFrequently: true });
  g.drawImage(m, 0, 0);
  const alpha = g.getImageData(0, 0, a.width, a.height).data;
  g.drawImage(a, 0, 0);
  const image = g.getImageData(0, 0, a.width, a.height), px = image.data;
  let top = 0;
  for (let i = 0; i < alpha.length; i += 4) top = Math.max(top, alpha[i]);
  const w = a.width, h = a.height, solid = (i) => alpha[i * 4] > top * 0.5;
  // Keep what hangs together with the middle of the picture.
  const keep = new Uint8Array(w * h), queue = [];
  for (let r = 0; r < w / 3 && !queue.length; r += 4) for (let t = 0; t < 32 && !queue.length; t++) {
    const i = Math.round(h / 2 + Math.sin(t / 5) * r) * w + Math.round(w / 2 + Math.cos(t / 5) * r);
    if (solid(i)) { queue.push(i); keep[i] = 1; }
  }
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  while (queue.length) {
    const i = queue.pop(), x = i % w, y = (i / w) | 0;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    // Small gaps, such as a rope against the sky, still belong to the same thing.
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const j = (y + dy) * w + x + dx;
      if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && !keep[j] && solid(j)) { keep[j] = 1; queue.push(j); }
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let near = keep[i];
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) near = keep[i + dy * w + dx] || 0;
    // Small pictures need open shadows: lift the dark tones, keep the light ones.
    for (let c = i * 4; c < i * 4 + 3; c++) px[c] = 255 * (px[c] / 255) ** lift;
    px[i * 4 + 3] = near ? Math.min(255, (alpha[i * 4] / top) * 255 * 1.02) : 0;
  }
  g.putImageData(image, 0, 0);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, scale = (size - 2 * margin) / Math.max(cw, ch);
  let from = canvas, box = [x0, y0, cw, ch];
  // Halve large pictures step by step: a single jump would skip pixels.
  while (box[2] > 2 * cw * scale) {
    const half = new OffscreenCanvas(Math.ceil(box[2] / 2), Math.ceil(box[3] / 2)), c = half.getContext("2d");
    c.imageSmoothingQuality = "high";
    c.drawImage(from, ...box, 0, 0, half.width, half.height);
    from = half; box = [0, 0, half.width, half.height];
  }
  const out = new OffscreenCanvas(size, size), c = out.getContext("2d");
  c.imageSmoothingQuality = "high";
  c.drawImage(from, ...box, (size - cw * scale) / 2, size - margin - ch * scale, cw * scale, ch * scale);
  const bytes = new Uint8Array(await (await out.convertToBlob({ type: "image/webp", quality: 0.9 })).arrayBuffer());
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return { data: btoa(text), cut: x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1, wide: cw };
}

const VIEW = { yaw: Math.PI / 4, pitchOffset: 0.1 };
const TRIPS = {
  tree_0: { distance: 9 }, tree_1: { distance: 9 }, kontor: { distance: 15 }, fishery: { distance: 12 },
  trader_ship: { distance: 13 }, cart: { distance: 6 },
};

await withLab(async (browser, url) => {
  const open = async (edits) => {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
    page.on("pageerror", (error) => console.error(error.stack));
    page.on("console", (m) => { if (m.type() === "error") console.error(m.text().slice(0, 600)); });
    await muteTestPage(page);
    await page.addInitScript(rewrite, edits);
    await page.goto(url + "?panel=0&scenario=fresh&engine=wgpu-streets&lang=en");
    await page.waitForFunction(() => window.__hk?.ready || window.__hk?.error, null, { timeout: 90000 });
    page.sites = await page.evaluate(arrange, LAND);
    await page.waitForFunction(() => !window.__hk.planning, null, { timeout: 90000 });
    await frames(page, 20);
    return page;
  };
  // The first page only tells where everything stands.
  const scout = await open([]), { sites } = scout;
  await scout.close();
  const colour = await open(bare(sites)), white = await open(mask(sites));
  mkdirSync("public/sprites", { recursive: true });
  for (const name of names) {
    const site = colour.sites[name];
    if (!site) { console.log("no site", name); continue; }
    const camera = { ...VIEW, targetX: site.x, targetZ: site.y, distance: LAND[name]?.[1] ?? TRIPS[name].distance };
    const shots = [];
    for (const page of [colour, white]) {
      await page.evaluate((c) => window.__hk.camera(c), camera);
      await frames(page, 16);
      shots.push((await page.screenshot()).toString("base64"));
    }
    if (process.env.RAW) { writeFileSync(`${process.env.RAW}/${name}-c.png`, Buffer.from(shots[0], "base64")); writeFileSync(`${process.env.RAW}/${name}-m.png`, Buffer.from(shots[1], "base64")); }
    const { data, cut, wide } = await colour.evaluate(compose, [...shots, SIZE, MARGIN, LIFT]);
    writeFileSync(`${process.env.OUT ?? "public/sprites"}/${name}.webp`, Buffer.from(data, "base64"));
    console.log(name, wide + " px", cut ? "TOUCHES THE EDGE" : "");
  }
});

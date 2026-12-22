import { familyChapter } from "../engine/islandLife.ts";
import { LIFE, FAMILIES } from "../i18n/islandLife.ts";
import { keepsake } from "./keepsakes.ts";
import { OUTFITS } from "../render/neighborLooks.ts";
import type { Building, GameState } from "../engine/types.ts";
import { unlockedBuilding } from "../engine/discoveries.ts";
import { gardenReaches, isGarden } from "../engine/gardens.ts";
import { neighbors, PROJECTS, projectProgress, type Project, type Neighbor } from "../engine/neighbors.ts";
import { DE } from "../i18n/de.ts";
import { PEOPLE as P, LETTERS } from "../i18n/neighbors.ts";
import { SQUARE } from "../i18n/square.ts";
import { islandDateTimeLabel } from "../i18n/calendar.ts";
import { icon } from "./icons.ts";

export function portrait(index: number) {
  const [coat, , hair, skin] = OUTFITS[index]!.slice(0, 4).map((color) => "#" + color.toString(16).padStart(6, "0"));
  const sky = ["#76bab4", "#e7ad54", "#e8c878", "#96c8c0", "#d0aa67", "#83b6af"][index]!;
  const hat = [
    '<path fill="#f3c35f" d="M9 29Q15 23 19 23Q20 4 41 6Q59 7 61 24L72 29Q46 35 9 29"/><path fill="#ab3b2b" d="M18 22Q40 18 61 23L61 26Q41 22 17 26"/>',
    '<path fill="#24536c" d="M15 23Q10 10 34 8Q62 2 65 21L53 24Q36 18 15 23"/><path fill="#efe2b3" d="M45 15L56 2L52 17Z"/>',
    '<path fill="#fff0d6" d="M12 37Q8 23 17 16Q20 2 36 7Q56 1 61 14Q72 20 65 39L57 23Q38 16 21 24Z"/>',
    '<path fill="#30495b" d="M13 21Q9 9 21 9Q42 1 62 12L64 25L17 24Z"/><path fill="#d99836" d="M15 20L65 20L65 24H16Z"/><path fill="#133d4b" d="M24 24H68Q54 31 24 24"/>',
    '<path fill="#8d4973" d="M17 25Q13 4 41 6Q60 8 64 25Q43 10 17 25"/><g stroke="#68452b" stroke-width="1.7" fill="none"><circle cx="33" cy="36" r="6"/><circle cx="52" cy="36" r="6"/><path d="M39 35H46"/></g>',
    '<path fill="#82472e" d="M15 23Q12 6 36 6Q58 4 63 18L60 23Q36 16 15 23"/><path fill="#bd814c" d="M14 26V19Q38 14 63 19L62 25Q44 20 14 26"/>',
  ][index];
  return `<svg class="folk-face" viewBox="0 0 80 80" aria-hidden="true">
 <circle cx="40" cy="40" r="40" fill="${sky}"/><path fill="#ffefc2" opacity=".6" d="M3 43q7-10 15-3q4-6 13 3M46 34q12-12 18-3q5-4 14 4"/>
 <path fill="${hair}" d="M15 57Q8 6 39 9Q70 8 62 60Z"/><path fill="${coat}" d="M5 80Q9 53 40 54Q72 54 77 80Z"/>
 <path fill="#f5e3b2" d="M19 59L40 55L59 59L46 72L41 64L34 73Z"/>
 <path fill="${skin}" d="M32 50H49V60L41 66L32 60Z"/><ellipse fill="${skin}" cx="41" cy="36" rx="20" ry="22"/>
 <path fill="${hair}" d="M17 39Q13 14 34 13Q60 8 64 37L53 23Q47 27 37 26L40 22Q30 29 24 29L22 40Z"/>
 ${index === 3 || index === 5 ? `<path fill="${hair}" d="M20 33L29 45Q39 39 54 45L61 34Q64 56 41 63Q18 55 20 33Z"/>` : ""}
 <g fill="#382726"><ellipse cx="33" cy="36" rx="1.7" ry="2.4"/><ellipse cx="52" cy="36" rx="1.7" ry="2.4"/></g>
 <path d="M29 32q3-3 7-1M49 31q3-2 6 1" stroke="#674130" stroke-width="1.5" fill="none"/>
 <path d="M43 35l3 7h-5" fill="#a5533d" opacity=".6"/><path d="M37 47q6 5 12-.5" stroke="#72322a" stroke-linecap="round" fill="none" stroke-width="1.6"/>
 ${hat}<circle cx="41" cy="75" r="2" fill="#ffd46a"/></svg>`;
}

function status(s: GameState, n: Neighbor, i: number, b?: Building) {
  if (!b) return P.moving;
  if (b.onFire) return P.fire;
  if (n.opened !== undefined) return P.replied;
  if (n.path === undefined) return P.new;
  return projectProgress(s, b, PROJECTS[i]![n.path]).ready ? P.ready : P.invited;
}

export function householdLink(s: GameState, b: Building) {
  if (!b.residents) return "";
  const cast = neighbors(s);
  const i = cast.findIndex((n) => n.home === b.id);
  if (i < 0) return "";
  return `<button class="folk-link" data-action="open-modal" data-modal="neighbors" data-person="${i}">${portrait(i)}<span>${P.people[i]!.name}<small>${status(s, cast[i]!, i, b)}</small></span>${icon("book")}</button>`;
}

/** The building that can fulfil this wish. A park only counts if it will reach this home. */
function projectSite(s: GameState, key: Project, home: Building) {
  const sites = s.buildings.filter((b) => b.type === key);
  if (!isGarden(key)) return sites.find((b) => !siteNote(b)) ?? sites[0];
  return sites.find((b) => gardenReaches(key, b, home));
}

function siteNote(b: Building) {
  if (b.onFire) return P.siteFire;
  if (b.buildProgress < 100) return P.siteBuilding;
  return b.paused ? P.sitePaused : undefined;
}

function nextStep(s: GameState, key: Project, home: Building) {
  const open = (modal: string, label: string) => ({
    target: `data-action="open-modal" data-modal="${modal}"`,
    label,
    note: undefined,
  });
  if (key === "market") return open("trader", P.trader);
  if (key === "kontor") return open("shipping", P.fleet);
  if (key === "library" || !unlockedBuilding(s, key)) return open("discoveries", P.study);
  const site = projectSite(s, key, home);
  if (site)
    return {
      target: `data-action="focus-building" data-id="${site.id}" data-x="${site.x}" data-y="${site.y}"`,
      label: DE.buildings[key].name,
      note: siteNote(site),
    };
  return isGarden(key)
    ? { target: `data-action="folk-garden" data-tool="${key}" data-home="${home.id}"`, label: P.nearby, note: undefined }
    : { target: `data-action="select-tool" data-tool="${key}"`, label: DE.buildings[key].name, note: undefined };
}

/** Says before and after choosing whether the town already meets a wish, and what comes next if not. */
function outlook(s: GameState, key: Project, home: Building) {
  const progress = projectProgress(s, home, key);
  const step = nextStep(s, key, home);
  if (progress.ready) return { ...step, ready: true, state: isGarden(key) ? P.metNearby : P.met };
  const count = progress.target > 1 ? ` · ${progress.value} / ${progress.target}` : "";
  return { ...step, ready: false, state: (step.note ?? P.unmet) + count };
}

/** Friends first, then waiting post, new faces and finally plans still under way. */
function nextNeighbor(s: GameState, cast: Neighbor[], homes: (Building | undefined)[], from: number) {
  const open = cast.flatMap((n, i) => {
    const home = homes[i];
    return i !== from && home && !home.onFire && n.opened === undefined ? [{ i, label: status(s, n, i, home) }] : [];
  });
  return (
    open.find(({ i }) => i === (from ^ 1)) ??
    open.find(({ label }) => label === P.ready) ??
    open.find(({ label }) => label === P.new) ??
    open[0]
  );
}

function onward(s: GameState, cast: Neighbor[], homes: (Building | undefined)[], from: number) {
  const next = nextNeighbor(s, cast, homes, from);
  if (!next) {
    // A vacancy brings back its own family first, so only a full roster promises someone new.
    return cast.length < PROJECTS.length && homes.every(Boolean) ? `<p class="folk-aside">${P.someone}</p>` : "";
  }
  const name = P.people[next.i]!.name.split(" ")[0]!;
  const line =
    next.i === (from ^ 1)
      ? P.people[from]!.onward
      : next.label === P.ready
        ? P.onwardReady(name)
        : next.label === P.new
          ? P.onwardNew(name)
          : P.onwardPlan(name);
  return `<div class="folk-next"><p>${line}</p><button class="folk-link" data-action="folk-page" data-id="${next.i}">${portrait(next.i)}<span>${P.onward(name)}<small>${next.label}</small></span></button></div>`;
}

export function renderNeighbors(s: GameState, selected?: number, walking: number[] = []) {
  const cast = neighbors(s);
  if (!cast.length)
    return `<p>${P.empty}</p><button class="btn btn-teal" data-action="select-tool" data-tool="house">${icon("house")}${DE.buildings.house.name}</button>`;
  const homes = cast.map((n) => s.buildings.find((b) => b.id === n.home));
  const labels = cast.map((n, i) => status(s, n, i, homes[i]));
  const index = selected !== undefined && cast[selected] ? selected : Math.max(0, labels.indexOf(P.ready));
  const nav = cast
    .map(
      (_, i) =>
        `<button data-action="folk-page" aria-label="${P.people[i]!.name} · ${labels[i]}" data-id="${i}" aria-pressed="${index === i}">${portrait(i)}<span>${P.people[i]!.name.split(" ")[0]}<small class="${labels[i] === P.ready ? "folk-ready" : ""}">${labels[i] === P.fire ? P.alarm : labels[i]}</small></span></button>`,
    )
    .join("");
  const n = cast[index]!,
    b = homes[index],
    person = P.people[index]!,
    keys = PROJECTS[index]!;
  const name = person.name.split(" ")[0]!;
  const key = n.path === undefined ? undefined : keys[n.path];
  const reply = (value: string) =>
    `data-action="folk-reply" data-id="${index}" data-home="${n.home}" data-choice="${value}"`;
  const option = (k: Project, j: number, home: Building) => {
    const view = outlook(s, k, home);
    return `<button ${reply(String(j))}>${icon(j === 0 ? "heart" : "star")}<span>${LETTERS[k][0]}<small>${LETTERS[k][1]}</small><small class="${view.ready ? "folk-met" : ""}">${view.state}${view.ready ? "" : ` · ${P.then(view.label)}`}</small></span></button>`;
  };
  const canWalk = b && walking.includes(b.id);
  const location = b
    ? `<div class="folk-actions"><button class="btn btn-ghost" data-action="focus-building" data-id="${b.id}" data-x="${b.x}" data-y="${b.y}">${icon("house")}${P.visit}</button>${canWalk ? `<button class="btn btn-ghost" data-action="folk-walk" data-home="${b.id}">${icon("eye")}${P.walk}</button>` : ""}</div>${canWalk && !s.speed ? `<small>${P.paused}</small>` : ""}`
    : "";
  let body = "";
  if (n.opened !== undefined && key) {
    body = `<div class="folk-letter"><small>${islandDateTimeLabel(n.opened)}</small><p>${LETTERS[key][3]}</p><em>${name}</em>
   <strong>${keepsake(key)}${P.keepsake} · ${LETTERS[key][2]}</strong></div>${onward(s, cast, homes, index)}`;
    if (cast[index ^ 1]?.opened !== undefined) {
      body += `<p class="folk-aside">${person.sequel}</p>`;
      const host = index & ~1;
      const path = cast[host]?.path;
      const place = path === undefined ? undefined : PROJECTS[host]![path];
      if (b && homes[index ^ 1] && place && s.buildings.some(site =>
          site.type === place && site.buildProgress >= 100 && !site.onFire && !site.paused)) {
        body += `<p class="folk-aside">${P.meeting(P.people[index ^ 1]!.name.split(" ")[0]!, place)}</p>`;
      }
    }
    const age = familyChapter(n, s.tick);
    const notes = FAMILIES[index]!.slice(0, age);
    body += `<section class="family-notes"><strong>${LIFE.family}</strong>
      ${notes.map((line, i) => `<p><small>${i ? LIFE.years(i) : LIFE.day}</small>${line}</p>`).join("")}
      ${age && b && !b.onFire ? `<button class="btn btn-ghost" data-action="visit" data-id="life" data-home="${b.id}">${icon("eye")}${LIFE.show(LIFE.keepsakes[index]!)}</button>${s.speed ? "" : `<small>${LIFE.paused}</small>`}` : ""}
      ${age < 4 ? `<small>${age ? LIFE.later : LIFE.first}</small>` : ""}</section>`;
  } else if (!b || b.onFire) body = `<p>${b ? P.fire : P.move}</p>`;
  else if (!key)
    body = `<strong>${P.answer}</strong><div class="folk-options">${keys.map((k, j) => option(k, j, b)).join("")}</div><small>${P.note}</small>`;
  else {
    const view = outlook(s, key, b);
    body = `<div class="folk-plan"><small>${P.chosen}</small><strong>${LETTERS[key][0]}</strong><p>${LETTERS[key][1]}</p><small class="${view.ready ? "folk-met" : ""}">${view.ready ? P.fulfilled : view.state}</small>
   <div class="folk-actions">${view.ready ? `<button class="btn btn-teal" ${reply("open")}>${icon("book")}${P.read}</button>` : `<button class="btn btn-teal" ${view.target}>${icon("pin")}${view.label}</button>`}
   <button class="btn btn-ghost" ${reply(String(1 - n.path!))}>${P.switch} · ${LETTERS[keys[1 - n.path!]!][0]}</button></div></div>`;
  }
  return `<div class="folk-layout"><section class="folk-page" tabindex="-1"><header>${portrait(index)}<div><small>${person.role} · ${person.name}</small><h3>${person.title}</h3></div></header>
 <p class="folk-opening">${person.opening}</p>${location}${body}${memoryPage(n,index)}</section>
 <aside><div class="folk-roster">${nav}</div><small>${P.letters(cast.filter((n) => n.opened !== undefined).length)} · ${cast.length < PROJECTS.length ? P.more : P.intro}</small></aside></div>`;
}

function memoryPage(n: Neighbor, index: number) {
  const m = n.memories;
  if (!m) return "";
  const lines = [
    [m.upstairs, SQUARE.upstairs],
    [m.calling, SQUARE.calling[index]!],
    [m.market, SQUARE.friend(P.people[index ^ 1]!.name.split(" ")[0]!)],
    [m.anniversary, SQUARE.year[index]!],
  ] as const;
  const notes = lines.filter(([tick]) => tick !== undefined).sort(([a], [b]) => b! - a!);
  return notes.length
    ? `<section class="family-notes"><strong>${SQUARE.memories}</strong>${notes.map(([tick, note]) => `<p><small>${islandDateTimeLabel(tick!)}</small><br>${note}</p>`).join("")}</section>`
    : "";
}

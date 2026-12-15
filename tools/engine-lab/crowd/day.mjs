import { START_HOUR, TICKS_PER_DAY } from "../../../src/engine/calendar.ts";

export const rate = 2;
export const slots = TICKS_PER_DAY * rate;
export const clock = ticks => ((ticks + START_HOUR * 60) * rate) % slots;

// Build the daily ledger once, so seeking and pausing need no transactions.
// A token is earned at the end of a shift, spent on arrival at a market,
// and the food reaches the household only when the shopper gets home.
export function makeDay(city, {bread, fish}) {
  const size = city.assigned();
  const routines = new Uint32Array(size * 10);
  const frames = Array.from({length: slots}, (_, slot) => city.frame(slot));
  const counts = {
    working: new Int32Array(slots),
    shopping: new Int32Array(slots),
    earned: new Int32Array(slots),
    bread: new Int32Array(slots),
    fish: new Int32Array(slots),
    soldOut: new Int32Array(slots),
    delivered: new Int32Array(slots),
  };
  for (let id = 0; id < size; id++) {
    const row = city.routine(id);
    routines.set(row, id * 10);
    const [,,, item,, start, finish, shop, leave, home] = row;
    counts.working[start]++;
    counts.working[finish]--;
    counts.earned[finish]++;
    counts.shopping[shop]++;
    counts.shopping[leave]--;
    counts[item === 1 ? "bread" : item === 2 ? "fish" : "soldOut"][shop]++;
    if (item) counts.delivered[home]++;
  }
  for (const column of Object.values(counts)) {
    for (let i = 1; i < slots; i++) column[i] += column[i-1];
  }
  return {routines, frames, counts, size, bread, fish, unserved:city.unserved(), wait:city.wait_slots()/rate};
}

export function totals(day, slot) {
  const {size, unserved, counts} = day;
  const walking = day.frames[slot].length / 5;
  const working = counts.working[slot], shopping = counts.shopping[slot];
  const purchases = counts.bread[slot] + counts.fish[slot];
  return {
    size, unserved, walking, working, shopping, atHome:size-walking-working-shopping,
    purchases, delivered:counts.delivered[slot], soldOut:counts.soldOut[slot],
    bread:day.bread-counts.bread[slot], fish:day.fish-counts.fish[slot],
    tokens:counts.earned[slot]-purchases,
  };
}

export function inspect(day, id, slot) {
  if (!Number.isInteger(id) || id < 0 || id >= day.size) return null;
  const [home, job, market, item, ...times] = day.routines.subarray(10*id,10*id+10);
  const phase = times.filter(t => t <= slot).length;
  return {id, home, job, market, times, phase, token:phase >= 3 && (phase < 4 || !item),
    bought:phase < 4 ? null : ["soldOut","bread","fish"][item], delivered:phase === 6 && !!item};
}

import { START_HOUR, TICKS_PER_DAY } from "../../../src/engine/calendar.ts";

export const rate = 2;
export const slots = TICKS_PER_DAY * rate;
export const clock = ticks => ((ticks + START_HOUR * 60) * rate) % slots;

// Streets and shifts are predictable. Food availability is resolved by the
// simulation at checkout, after the tick's deliveries reach the warehouse.
export function makeDay(city) {
  const size = city.assigned();
  const routines = new Uint32Array(size * 10);
  const frames = Array.from({length: slots}, (_, slot) => city.frame(slot));
  const counts = {working:new Int32Array(slots), shopping:new Int32Array(slots)};
  const arrivals = Array.from({length: slots}, () => []);
  for (let id = 0; id < size; id++) {
    const row = city.routine(id);
    routines.set(row, id * 10);
    const [,,,,, start, finish, shop, leave] = row;
    counts.working[start]++;
    counts.working[finish]--;
    counts.shopping[shop]++;
    counts.shopping[leave]--;
    arrivals[shop].push(id);
  }
  for (const column of Object.values(counts)) {
    for (let i = 1; i < slots; i++) column[i] += column[i-1];
  }
  return {routines, frames, counts, arrivals, size, unserved:city.unserved(), wait:city.wait_slots()/rate};
}

export function totals(day, slot) {
  const {size, unserved, counts} = day;
  const walking = day.frames[slot].length / 5;
  const working = counts.working[slot], shopping = counts.shopping[slot];
  return {size, unserved, walking, working, shopping, atHome:size-walking-working-shopping};
}

export function inspect(day, id, slot) {
  if (!Number.isInteger(id) || id < 0 || id >= day.size) return null;
  const [home, job, market, resident, ...times] = day.routines.subarray(10*id,10*id+10);
  const phase = times.filter(t => t <= slot).length;
  return {id, home, job, market, resident, times, phase};
}

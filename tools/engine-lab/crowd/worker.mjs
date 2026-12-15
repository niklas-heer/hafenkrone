import init, { District } from "../../../.lab/engine-lab/pkg/harbor_crowd.js";
import { makeDay } from "./day.mjs";

const ready = init();
self.onmessage = async ({data}) => {
  let city;
  try {
    await ready;
    const start = performance.now();
    city = new District(data.roads, data.places, data.bread, data.fish);
    const day = makeDay(city, data);
    day.planMs = performance.now() - start;
    const buffers = [...day.frames,day.routines,...Object.values(day.counts)].map(a => a.buffer);
    self.postMessage(day,buffers);
  } catch (error) {
    self.postMessage({error:String(error)});
  } finally {
    city?.free();
  }
};

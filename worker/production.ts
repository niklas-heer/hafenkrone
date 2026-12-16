import worker, { cleanup, type Env } from "./index.ts";
import { recordEvent, type CounterBindings } from "./metrics.ts";
import samples from "../.lab/examples.json";

export default {
  async scheduled(_event: unknown, env: Env) {
    await cleanup(env);
  },
  fetch(request: Request, env: Env & CounterBindings, ctx: Parameters<typeof worker.fetch>[2]) {
    if (new URL(request.url).pathname.startsWith("/_events/")) return recordEvent(request, env);
    return worker.fetch(request, { DB: env.DB, ASSETS: env.ASSETS, APP_ORIGIN: env.APP_ORIGIN, samples }, ctx);
  },
};

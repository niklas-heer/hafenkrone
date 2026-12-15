import worker, { cleanup, type Env } from "./index.ts";
import samples from "../.lab/examples.json";

export default {
  async scheduled(_event: unknown, env: Env) {
    await cleanup(env);
  },
  fetch(request: Request, env: Env, ctx: Parameters<typeof worker.fetch>[2]) {
    return worker.fetch(request, { DB: env.DB, ASSETS: env.ASSETS, APP_ORIGIN: env.APP_ORIGIN, samples }, ctx);
  },
};

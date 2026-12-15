# Hafenkrone engine experiments

Use this lab to test how many residents can travel across the island and how much work the browser can hand to the GPU. The production game still uses Three.js and the existing TypeScript simulation. The lab uses isolated guest saves.

## Run the experiments

Follow the [developer setup](../../DEVELOPMENT.md). Use a WebGPU-capable Chrome with hardware acceleration. The Rust experiments also need Rust 1.97.1, the wasm32-unknown-unknown target for that toolchain and wasm-bindgen-cli 0.2.128. The first Bevy build takes several minutes.

Run from the repository root on an idle machine.

```sh
mise run engine-lab
mise run lab
```

Open [the ordinary city](http://127.0.0.1:5187/?scenario=city&panel=0), [the wgpu city](http://127.0.0.1:5187/?scenario=city&engine=wgpu&panel=0) or [the morning commute](http://127.0.0.1:5187/?scenario=city&engine=wgpu&commute&panel=0). Press 1× to start the clock. The extra commuters use their own morning schedule. They have no effect on the population counter or economy. Road edits restart their trips.

The [runner](run.mjs) replaces local results under `.lab/engine-lab/`. It generates the roads, checks the Rust and Wasm traces, builds both viewers and runs browser tests in sequence. It saves raw timings, graphics settings, screenshots and the shared geometry there. Keep a copy before rerunning if you need both sets of results.

After a full run, repeat selected cases against the same extracted data.

```sh
mise run engine-lab -- three wgpu bevy
mise run engine-lab -- cpu gpu cpu-wide gpu-wide
mise run engine-lab -- live-three live-wgpu live-crowd
mise run clean-engine-lab
```

The cleanup command removes the Cargo builds. It leaves the generated Wasm packages and results available. Run the full command again after a source or fixture change.

## Follow a resident

Run the district experiment on its own with the Rust and browser setup above. It skips the Bevy build.

```sh
mise run engine-lab -- district
mise run lab
```

Open [the district](http://127.0.0.1:5187/?scenario=district&engine=wgpu&panel=0) and press **1×**. Expand **Wege im Viertel**, enter a person number and tap **Anzeigen** to center the camera. The panel lists the home, workplace, market and arrival times. For the afternoon rush, pause at the start and run `__hk.step(390)` in the console. Press **1×** again to watch shoppers leave work. Without `engine=wgpu`, the same island uses the ordinary game pedestrians.

The [planner](crowd/src/district.rs) reads the population of each house and finds reachable production buildings and markets. The lab allows up to 96 workers per workplace and 480 shoppers per market each day. Walkers reserve a lane through every turn before leaving a building. They wait indoors if another walker needs the same space. The panel counts residents without a complete route separately. Carts and traders travel independently.

Finishing a shift earns one token. At the market, a shopper spends it on bread or fish, takes the other food if necessary, or returns empty-handed if both ran out. The [ledger](crowd/day.mjs) starts with a copy of the island's stock. Purchases leave the game economy and save format unchanged.

A worker builds the whole day in Wasm. Midnight, changes to streets, buildings or population, and loading a snapshot trigger a fresh plan. A new plan can change assignments and earlier purchases. Person numbers identify routines within one plan. The lab does not preserve individual histories.

The [full-day check](crowd/check.mjs) compares native Rust and Wasm, checks entrances and destinations, and tests every simultaneous walking step for conflicts. The [browser check](crowd/browser.mjs) moves the camera, restores a snapshot, closes a workplace and empties both food stocks. Repeat just that check with `mise run engine-lab -- live-district` after building the Wasm packages.

## What the tests cover

- [Commuters](crowd/src/lib.rs) use 454 actual road tiles from the synthetic city. Each person has a seeded shift, speed, lane and reachable stops for home, work and the market. They can overlap. They do not consume goods or compete for jobs. A table of next steps between every pair of road tiles makes each move cheap. Its memory grows with the square of the road count. The prototype stops at 2,048 tiles.
- [Replay](replay.mjs) uses seed 1492 and the same 180 camera poses, 1,000 commuters and 30 staged carts after 60 warmup frames. The camera orbits from overview to close range and back. Three.js, wgpu and Bevy share 900,168 static triangles and simple boxes for travelers. The export averages textures and bakes shading into vertex colors. The wgpu shader also animates water and adds contact shadows. Bevy measures update intervals. The other viewers measure browser callback intervals. Neither tells us when the GPU finished.
- [Bevy](bevy/src/lib.rs) gives each traveler a separate entity. After the replay, a click places a windmill using mesh picking. The sails turn and another click removes the windmill. These edits are temporary. Bevy keeps a CPU copy of the scene for picking.
- [Visibility](gpu/index.mjs) compares JavaScript and WebGPU compute with the same indirect draws and two detail levels. Both use simplified trees, buildings and travelers. The GPU already holds all 180 frames. The wide case repeats the static objects on a 7 × 7 grid. Most lie outside the view. The runner compares final visible IDs with a CPU reference. [Focused checks](gpu/check.mjs) cover edges, near and far detail, motion and empty views.
- [Live play](play.mjs) runs the actual game while moving the camera. It taps a house site, checks that placement needs confirmation, finishes construction and restores the snapshot. It then selects the new house by touch. The [wgpu adapter](live.mjs) keeps the Three.js scene builders and ray casting. It replaces the final WebGL draw and reuses unchanged [district buffers](scene.mjs). It approximates trees, night lighting, machinery, people and placement previews. It omits several animated layers, full shadow maps and most overlays. GPU context recovery remains untested.

## Measurements on 15 December 2026

The MacBook Air used an Apple M4 and Chrome 159 at 1180 × 820 with pixel ratio 1. The game fixture came from revision `d154545`. These short runs establish no physical iPad frame rate, battery cost or sustained thermal behavior.

The strongest result was the extra CPU time available in the wide case. The mean main-thread time to select visible objects and submit draws fell from 1.65 ms to 0.13 ms. The GPU spent another 0.07 ms on the compute pass. Both paths selected the same 2,252 objects from 99,716 on the last frame. With 3,044 objects, the corresponding CPU times were 0.20 ms and 0.15 ms. Compare these numbers again with spatially indexed CPU culling before choosing a backend. This CPU reference scans every candidate.

All three city replays recorded 95th percentile update intervals between 17 and 18 ms. None exceeded 25 ms. The wgpu replay allocated 85 MiB of Wasm linear memory and Bevy allocated 257 MiB. These figures exclude GPU buffers and JavaScript memory. They include different amounts of retained mesh and replay data.

After one warmup day, 10,000 Rust residents completed 90,000 trips over 4,320 ticks. At the busiest tick 8,098 people moved. The 95th percentile tick took 0.037 ms in native Rust and 0.043 ms in Node 24 Wasm. These timings exclude route setup, exporting positions and rendering. Native and Wasm produced identical bytes for 180,000 positions. Every sampled traveler stayed on a road.

The live game recorded a 16.8 ms p95 frame interval in all three modes. Mean main-loop CPU time was 3.66 ms with Three.js, 3.19 ms with wgpu and 4.00 ms with wgpu plus commuters. The last moving frame submitted 7,588 extra people. Many were outside the camera view or overlapped. The wgpu city without extra commuters took 101 ms to pack and submit its initial buffers. The last update after finishing a house took 1.6 ms. That timer covers the adapter work and excludes the game's own construction and the GPU's execution.

In the district, 10,000 residents used 418 houses, 139 workplaces and 55 markets. They finished 30,000 trips on 1,775 road tiles. Native Rust and Wasm agreed on all 818,540 walking steps. No two walkers shared a path endpoint in the same half-minute. At most 1,155 people walked at once. Each person waited an average of 8.1 game minutes across the three departures. All 10,000 brought food home.

During live play two houses upgraded, bringing the population to 10,014. The Chrome worker took 127 ms to plan the day and prepare the arrays, excluding worker startup and messaging. During 180 frames of camera movement at 1× speed, the 95th percentile frame interval was 16.7 ms. The main loop averaged 5.61 ms of CPU time. This short run sampled the afternoon rush after planning finished.

The current graphics comparison cannot justify replacing Three.js. Repeat it with comparable artwork and shadows, longer camera paths and a physical iPad before deciding.

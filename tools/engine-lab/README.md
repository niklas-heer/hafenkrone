# Hafenkrone engine experiments

Use this lab to test how many residents can travel across the island and how much work the browser can hand to the GPU. The migration branch builds the game with the Rust WebGPU renderer from this directory. The regular developer lab starts in WebGL. See [the iPad guide](../../DEVELOPMENT.md#test-the-rust-renderer-on-ipad) for the installable preview.

## Check the migration

Run these commands from the repository root. Rebuild before testing any change to the frame layout or Rust code.

```sh
mise exec -- node tools/engine-lab/wgpu/build.mjs
mise exec -- node --test tools/engine-lab/*.test.mjs
mise exec -- node tools/engine-lab/wgpu/input.mjs
mise exec -- node tools/engine-lab/wgpu/sightline.mjs
mise exec -- node tools/engine-lab/wgpu/coast.mjs
mise exec -- node tools/engine-lab/wgpu/animation.mjs
mise exec -- node tools/engine-lab/wgpu/parity.mjs
mise exec -- node tools/engine-lab/simulation/build.mjs --check
```

- **Touch input.** The input check compares taps and camera framing in landscape and portrait. It uses a merchant ship and a completed council landmark on the same paused island. The Rust presenter must handle the taps without creating a WebGL raycaster.
- **Street view.** The sightline check pauses a tour and looks at the same person from 16 angles. Only buildings inside the focus circle should change. Settle the camera before taking screenshots. Pausing the island alone leaves the camera moving.
- **Scenery.** The coast check compares Rust and JavaScript spatial partitions, then repeats the views with culling disabled. A shadow cast into view by an offscreen building must survive both comparisons.
- **Simulation.** The parity check runs the same district with WebGL and TypeScript, then WebGPU and Rust. It compares goods, purchases, deliveries and traffic at ticks 200, 390 and 430. Use `&simulation=ts` in the lab or preview to isolate the simulation from the choice of renderer. Regenerate the checked-in simulation module with `mise exec -- node tools/engine-lab/simulation/build.mjs` after editing its Rust sources. Run `mise run simulation-bench` for three paired runs on each island. Headless tools use the TypeScript rules until they call `initSimulation()`.

### What still depends on Three.js?

The developer lab and Node tests keep Three.js as a reference. Vite resolves `#island-scene` to [the island scene](../../src/render/native/) in regular development and packaged builds. TypeScript builds the models, camera and lighting. Rust poses walkers and carts, picks objects and draws the island through wgpu. JavaScript still chooses gestures and packs the frame.

The [artwork test](native.test.mjs) builds the same harbour, buildings and ships with each scene implementation and compares the geometry sent to Rust. The [character tests](characters.test.mjs) compare real Wasm poses with the original rigs. Rebuild Wasm first and check that no tests skipped.

The [build](build.mjs) compiles the renderer twice. WebGPU uses `harbor_probe` and WebGL 2 uses `harbor_gl`. The browser starts one backend and the offline installer caches both. The [build check](../../vite.config.ts) rejects Three.js in any packaged chunk, including lazy imports. Run `mise run rust-preview` and then `mise exec -- node tools/engine-lab/wgpu/check-preview.mjs` to test both backends and recovery after device loss.

### Trace pauses during the market rush

On 16 December 2026 we traced a 180 ms pause to rebuilding the district's roads. The first draw left out pavements while the planner worked. Its reply triggered a second build and upload of every road in both renderers. Choose pavements from the traffic mode before drawing the island. A delayed or missing plan must leave the road meshes intact.

Build with `mise run rust-preview`, then run `TRACE_RUSH=1 mise exec -- node tools/engine-lab/wgpu/tablet.mjs` with Playwright WebKit installed. Append `--webgl` to run the fallback on its own or `--overlay` to exercise the detailed frame graph through both runs. Take screenshots after the timer stops. Capturing the screen during a run caused gaps over 100 ms in desktop WebKit. Run comparisons one at a time with the compiler idle. The WebKit tests turn off game audio in their temporary browser profile, so their timings exclude sound synthesis.

The trace times the planner and the appearance of the market timer from navigation. It then reports canvas resizes and the eight longest frame intervals relative to the timer. Camera turns and zooms repeat every 24 seconds. Compare the same movement across all three cycles before attributing a pause to startup or a resize. The game counts every frame in the 72-second run. The road identity test in `src/render/threeRenderer.test.ts` covers late planner replies even when the planner normally finishes before the first draw.

On WebGL, buildings occupy 6 × 6 tile blocks. Rust groups roads and loose building parts into 8 × 8 tile cells with local vertex buffers. A camera turn can then skip more of the town. Each cell's bounds include the tips of triangles that cross its edges, so a kerb or its shadow can remain visible from the next street. WebGPU keeps 12 × 12 building blocks and shares the road vertices across 24 × 24 cells. Check both views with `check-preview.mjs` after changing those sizes.

### Keep wall fading out of ordinary views

On 16 December 2026, desktop WebKit at 1180 × 820, pixel ratio 2, slowed down when the ordinary building shader included a conditional `discard`. The branch never ran outside a tour. In an 8.5-second market rush sample, removing that branch cut the median frame interval from 61 ms to 17 ms. This is consistent with the GPU losing early depth rejection. We did not measure the hardware counters.

Keep the discard in `fs_street` and use `fs_world` whenever the focus depth is zero. After changing either shader, run both the [street view check](wgpu/sightline.mjs) and the [market rush](wgpu/tablet.mjs). Matching screenshots alone missed this regression.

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
mise run engine-lab -- cpu indexed gpu cpu-wide indexed-wide gpu-wide
mise run engine-lab -- live-three live-three-gpu live-grove live-ocean live-wgpu live-crowd
mise run clean-engine-lab
```

The cleanup command removes the Cargo builds. It leaves the generated Wasm packages and results available. Run the full command again after a source or fixture change.

## Compare the live renderers

Run `mise run render-lab` on an idle machine with the Chrome and Rust setup above. This builds the two Wasm libraries it needs and skips Bevy. Open `index.html` in the new folder under `.lab/render-lab/`. Pick a scene and drag across the island to compare the captures. Keep the PNG files and JSON results beside the report.

For a quick comparison on WebGL alone, run the first command below. The other checks exercise each experiment separately. The last one needs the Wasm packages from the full comparison.

```sh
mise run render-lab -- --modes=three,ocean,grove --scenes=merchant,district --frames=60
mise exec -- node tools/engine-lab/grove/check.mjs
mise exec -- node tools/engine-lab/ocean/check.mjs
mise exec -- node tools/engine-lab/three-gpu/check.mjs
mise exec -- node tools/engine-lab/wgpu/verify-visual.mjs
mise exec -- node tools/engine-lab/wgpu/parity.mjs
```

After `mise run lab`, open one of the following views. Remove the `engine` parameter to return to the ordinary game.

| Experiment | What to look for |
| --- | --- |
| [Three.js WebGPU](http://127.0.0.1:5187/?scenario=merchant&engine=three-gpu&panel=0) | The same island scene with node materials for the terrain, surf, smoke, moving parts and residents. The live view can fall back to WebGL. The comparison rejects fallback runs. |
| [Rust and wgpu (legacy)](http://127.0.0.1:5187/?scenario=merchant&engine=wgpu&panel=0) | A separate renderer draws the scene that Three.js builds. Run the Wasm build first. This view keeps the older traffic simulation, legacy district and morning commute. |
| [Rust and wgpu (streets)](http://127.0.0.1:5187/?scenario=district&engine=wgpu-streets&panel=0) | Uses the production street planner, economy, shoppers and handcarts from the regular game, with articulated low-poly walkers, carts and shadows in WGSL. |
| [Crowds and trees](http://127.0.0.1:5187/?scenario=district&engine=grove&panel=0) | A vertex shader animates limbs on distant walkers and sways the trees and their shadows. Follow a resident to see the original close-up rig. |
| [Sea and atmosphere](http://127.0.0.1:5187/?scenario=merchant&engine=ocean&panel=0) | Watch the quay and lanterns reflected in the water. Add `&mirror=0` to isolate the cost of the reflection pass. |

The [comparison](islands.mjs) freezes the clock, checks the daylight image, warms up for 30 frames and moves the camera for 180 frames at 1180 × 820. It verifies the seed, building count, tick, camera pose and production street counts, checks every redraw, then taps the zoom control. The harbour has extra sunset and night captures. The district starts at tick 390 with over 10,000 residents. Use `wgpu-streets` to compare Rust on the production district; the legacy `wgpu` district keeps its separate economy in the dedicated test below.

The CPU column measures the main loop, including submission. The p95 column measures intervals between browser callbacks. A result near 16.7 ms on a 60 Hz display tells us little about spare GPU capacity. Check the images too. The daylight test catches blank or very dark frames and misses smaller differences in lighting, materials and animation.

## Follow a resident

Run the district experiment on its own with the Rust and browser setup above. It skips the Bevy build.

```sh
mise run engine-lab -- district
mise run lab
```

Open [the district](http://127.0.0.1:5187/?scenario=district&engine=wgpu&panel=0) and press **1×**. Expand **Wege im Viertel**, enter a person number and tap **Anzeigen** to center the camera. The panel lists the home, workplace, market and arrival times. The panel also shows food at home, waiting carts and today’s detours. Tap **Karren finden** to jump to a moving cart. Tap again to see another.

To see freight first, run `__hk.step(200)` in the console on a fresh district. Advance another 190 ticks for the shopping rush. Each step command pauses the island. Press **1×** to resume. The `engine=wgpu` switch selects the experimental district economy. The following measurements describe that experiment.

### How work and shopping affect the island

The [planner](crowd/src/district.rs) assigns residents to reachable workplaces and markets. The lab allows up to 96 workers per workplace and 480 shoppers per market each day. Workshops produce at the fraction of their assigned crew on site. An empty workshop stops producing. The island starts with grain, 60 loaves and a large fish reserve. Carts supply the mills, bring flour to bakeries and carry finished goods to the warehouse.

At checkout, the [district economy](crowd/economy.mjs) takes one unit of bread or fish from the live warehouse and records its use. A shopper takes the other food if necessary, or goes home empty-handed when both run out. The shopping token represents one purchase per shift. It has no cash value in the treasury.

A basket counts toward household meals only after it arrives home. Every 32 ticks the town uses those meals first, then draws fish for the remaining demand. The shopping trip replaces the decorative cart delivery to the house. Taverns and festivals still consume their own supplies.

### How traffic works

Pedestrians use the stone paths on the edges of a street. Carts travel down the middle. They can pass walkers in either direction along a straight road. At crossings, walkers have priority. Opposing carts take turns in the same lane.

When several depots can serve a building, the [dispatcher](../../src/engine/simulation.ts) checks which ones have a free cart and compares travel times. The estimate accounts for paved streets, dirt roads and open ground. The [traffic planner](crowd/traffic.mjs) checks the space the cart needs through turns and crossings. A cart can reserve up to six short stops on a trip.

A blocked cart waits with its cargo. Every four ticks it can try a [detour](crowd/freight.mjs) around the conflict, including another entrance to the same building. The new route uses completed streets and must fit around all other traffic before the cart leaves. Carts already on the road keep their route.

Street edits, closures and population changes can move a person's shift or invalidate a cart reservation. If a cart loses its space mid-trip, it waits off the street until it can resume. A worker replans while the clock waits. Explicit console steps run the same Wasm planner synchronously. A lab snapshot preserves checkout receipts, scheduled returns, meals and cart pauses. A new plan leaves completed sales intact. At midnight the town clears receipts and keeps unused meals.

The [route check](crowd/check.mjs) compares native Rust and Wasm on the starting island. The [economy check](crowd/verify-economy.mjs) runs 1,440 live ticks and checks food totals and moving rectangles independently. The [browser check](crowd/browser.mjs) reloads freight and shopping trips, closes a workplace, empties the warehouse and restocks fish. Repeat that check with `mise run engine-lab -- live-district` after building the Wasm packages.

## What the tests cover

- [Commuters](crowd/src/lib.rs) use 454 actual road tiles from the synthetic city. Each person has a seeded shift, speed, lane and reachable stops for home, work and the market. They can overlap. They do not consume goods or compete for jobs. A table of next steps between every pair of road tiles makes each move cheap. Its memory grows with the square of the road count. The prototype stops at 2,048 tiles.
- [Replay](replay.mjs) uses seed 1492 and the same 180 camera poses, 1,000 commuters and 30 staged carts after 60 warmup frames. The camera orbits from overview to close range and back. Three.js, wgpu and Bevy share 900,168 static triangles and simple boxes for travelers. The export averages textures and bakes shading into vertex colors. The wgpu shader also animates water and adds contact shadows. Bevy measures update intervals. The other viewers measure browser callback intervals. Neither tells us when the GPU finished.
- [Bevy](bevy/src/lib.rs) gives each traveler a separate entity. After the replay, a click places a windmill using mesh picking. The sails turn and another click removes the windmill. These edits are temporary. Bevy keeps a CPU copy of the scene for picking.
- [Visibility](gpu/index.mjs) compares JavaScript and WebGPU compute with the same indirect draws and two detail levels. Both use simplified trees, buildings and travelers. The GPU already holds all 180 frames. The wide case repeats the static objects on a 7 × 7 grid. Most lie outside the view. The runner compares final visible IDs with a CPU reference. [Focused checks](gpu/check.mjs) cover edges, near and far detail, motion and empty views.
- [Live play](play.mjs) runs the actual game while moving the camera. It taps a house site, checks that placement needs confirmation, finishes construction and restores the snapshot. It then selects the new house by touch. The [wgpu adapter](live.mjs) keeps the Three.js scene builders and ray casting. It replaces the final WebGL draw and reuses unchanged [district buffers](scene.mjs). It draws textured buildings, instanced woodland, animated water and a directional shadow map. It simplifies people, carts, machinery and placement previews. It omits bump maps, smoke, the lighthouse beam, wakes and several overlays. GPU context recovery remains untested.

## Measurements on 15 December 2026

The MacBook Air used an Apple M4 and Chrome 159 at 1180 × 820 with pixel ratio 1. The game fixture came from revision `d154545`. These short runs establish no physical iPad frame rate, battery cost or sustained thermal behavior.

The strongest result was the extra CPU time available in the wide case. The mean main-thread time to select visible objects and submit draws fell from 1.65 ms to 0.13 ms. The GPU spent another 0.07 ms on the compute pass. Both paths selected the same 2,252 objects from 99,716 on the last frame. With 3,044 objects, the corresponding CPU times were 0.20 ms and 0.15 ms. Compare these numbers again with spatially indexed CPU culling before choosing a backend. This CPU reference scans every candidate.

All three city replays recorded 95th percentile update intervals between 17 and 18 ms. None exceeded 25 ms. The wgpu replay allocated 85 MiB of Wasm linear memory and Bevy allocated 257 MiB. These figures exclude GPU buffers and JavaScript memory. They include different amounts of retained mesh and replay data.

After one warmup day, 10,000 Rust residents completed 90,000 trips over 4,320 ticks. At the busiest tick 8,098 people moved. The 95th percentile tick took 0.037 ms in native Rust and 0.043 ms in Node 24 Wasm. These timings exclude route setup, exporting positions and rendering. Native and Wasm produced identical bytes for 180,000 positions. Every sampled traveler stayed on a road.

The live game recorded a 16.8 ms p95 frame interval in all three modes. Mean main-loop CPU time was 3.66 ms with Three.js, 3.19 ms with wgpu and 4.00 ms with wgpu plus commuters. The last moving frame submitted 7,588 extra people. Many were outside the camera view or overlapped. The wgpu city without extra commuters took 101 ms to pack and submit its initial buffers. The last update after finishing a house took 1.6 ms. That timer covers the adapter work and excludes the game's own construction and the GPU's execution.

On the starting district plan, 10,000 residents used 418 houses, 139 workplaces and 55 markets. They finished 30,000 trips on 1,775 road tiles. Native Rust and Wasm agreed on all 818,540 walking steps. No two walkers shared a path endpoint in the same half-minute. At most 1,155 people walked at once. Each person waited an average of 8.1 game minutes across the three departures.

In the live economy test two homes upgraded, raising the population to 10,014. By midnight those residents had brought home 105 loaves and 9,909 fish. The bakeries produced 150 loaves. The food balance matched all 20,475 meals across 1,440 ticks, including food still in workshops, carts, baskets and homes.

The dispatcher completed 999 cart trips, counting each direction separately. The independent check found no collisions in 18,682 cart movements and 1,449 stops on the street. At most 81 carts moved at once. The longest queue held 107 carts. During a population change one cart had to wait off the street for one tick before resuming.

In Chrome, the 95th percentile frame interval was 16.7 ms and the main loop averaged 4.59 ms of CPU time. The 180-frame sample captured the afternoon shopping rush after planning finished. At the end of the sample, all 105 carts were waiting. Use the midday scene for busy freight traffic.

The current graphics comparison cannot justify replacing Three.js. Repeat it with comparable artwork and shadows, longer camera paths and a physical iPad before deciding.

## Cart lanes on 16 December 2026

Choosing a depot by travel time made the biggest difference to deliveries. Each row adds one change to the previous run. All four runs used the same district, seed 1492 and 1,440 game minutes. The first run used the traffic rules from `675c85f`.

| Traffic rules | Completed deliveries | Cart-minutes waiting | Longest queue | Minutes with all carts stopped |
| --- | ---: | ---: | ---: | ---: |
| Shared streets | 464 | 47,012 | 107 | 85 |
| Separate lanes | 697 | 32,804 | 91 | 11 |
| Lanes and detours | 725 | 28,101 | 86 | 0 |
| Lanes, detours and depot choice | 1,117 | 13,476 | 56 | 1 |

Each waiting cart adds one minute to the total per tick. A standstill counts only when at least one cart is waiting and none move. The final run took 189 detours. The independent collision check found no overlaps across 20,498 cart movements and 2,240 pauses on the street.

On the starting plan, pedestrians waited about six extra game seconds per person across three daily trips. Native Rust and Wasm agreed on all 814,068 steps. In the live economy all 10,014 shoppers made it home with 284 loaves and 9,730 fish between them. The food balance matched on every tick.

Run `mise run engine-lab -- district` to repeat the final case. In the 180-frame Chrome sample the 95th percentile frame interval was 16.7 ms. The main loop averaged 3.81 ms of CPU time. We have yet to test the lanes on an iPad.

## Ordinary towns on 16 December 2026

The district rules stopped production on the first tick in three [standard scenarios](../../src/dev/scenarios.ts). At `f1d1216` I loaded each default scenario twice and stepped one copy with [DistrictEconomy](crowd/economy.mjs) and one without it. I counted producers with positive efficiency after that tick.

The tutorial woodcutter worked before anyone moved in under the ordinary rules. With district staffing the woodcutter stopped. In `town`, 18 producers worked under ordinary rules and none worked with district staffing. In `port`, the counts were 33 and zero.

Both towns had four road tiles and one market. The [district planner](crowd/src/district.rs) found no complete trip for any of the 164 residents in `town` or 216 in `port`. It needs connected streets between home, work and a market. The [regular pathfinder](../../src/engine/pathfinding.ts) also allows open ground. Repeat this check after changes to access, staffing or the starting layouts.

## What changed when we brought the routes into the game

The [game planner](crowd/src/streets.rs) also accepts open land. A resident can shop at the Kontor before the first market opens. The first workshop can run without employees. Commuters raise output while they work. These changes let people walk to work in the existing town and port without adding roads to the fixtures.

In the [day replay](../../tools/streets-day.mjs) on district seed 1492, 1,132 people walked at the busiest moment. The replay checked 99,367 cart movements and found no collisions. Drivers took 988 detours. All 10,014 purchases reached home by midnight. The island started with 10,000 residents and grew during the day.

With the camera following a shopper, Chrome 159 on an Apple M4 drew 180 frames at an average of 59.3 fps. The 95th percentile frame interval was 16.7 ms. The sample began at tick 392 with 10,014 scheduled residents. The browser drew 1180 × 820 pixels with shadows and antialiasing. Other jobs were running on the Mac. This short run tells us how that scene played on one desktop. We still need a sustained test on iPad Safari. Repeat with `mise run bench -- --scenes=rush --layout=landscape --frames=180`.

The opening took longer on Kapland. In a 15-minute beginner replay on seed 1240001492, the lighthouse lit after 4 minutes, up from 2 minutes 30 seconds at `bf37251`. The first festival moved from minute 6 to minute 9. Repeat with `mise run balance -- --base=bf37251 --minutes=15`. These times describe one scripted opening. They measure game progress, not rendering speed.

## Four renderer experiments after 1.0, 16 December 2026

The [live comparison](islands.mjs) at `a6da535` used Chrome 159 on an Apple M4. The city contained 851 buildings. We ran 180 frames per case at 1180 × 820 with an orbiting camera and a paused clock. Other workloads were active on the Mac. Use these results to spot large differences and repeat on an idle device before ranking the renderers.

| Mean CPU time per frame in ms | City | Harbour | Shopping rush |
| --- | ---: | ---: | ---: |
| Three.js WebGL (1.0) | 5.62 | 2.38 | 3.26 |
| Crowds and trees | 5.25 | 2.71 | 3.01 |
| Sea and atmosphere | 4.29 | 2.47 | 4.68 |
| Three.js WebGPU | 5.78 | 2.54 | 5.42 |
| Rust and wgpu | 1.70 | 1.63 | Separate economy |

The 95th percentile frame interval was 16.7 or 16.8 ms in all 14 cases.

The Rust renderer uses the older traffic simulation, simpler people and fewer effects. Its lower CPU time is worth investigating. The Three.js WebGPU port preserves more of the picture but has [differences in shadows, stars and street views](three-gpu/README.md). In a separate live run all five modes passed placement, construction, reload and touch selection. In the [ocean check](ocean/check.mjs), the ordinary game and the new sea produced the same game state after 240 ticks. The mirror skips small moving objects and can miss buildings beyond the main camera.

The [crowd test](grove/stress.mjs) put 10,000 walkers in a single draw without a town. Moving limb animation into the vertex shader cut mean CPU time from 3.34 to 0.72 ms and updates from 228 to 48 bytes per person. Triangle count rose from 600,000 to 1,080,000. Both paths stayed near the 60 Hz display limit. The final frame of the district run drew 634 distant walkers for 10,014 assigned residents.

The [visibility test](gpu/index.mjs) reused the earlier replay. With 99,716 objects, selecting and submitting visible instances took 1.85 ms on the CPU for a full scan, 0.46 ms with a grid index and 0.21 ms for GPU submission. The GPU spent 0.14 ms on compute. All three methods selected the same 2,252 objects on the last frame. With 3,044 objects, the corresponding CPU times were 0.12, 0.14 and 0.13 ms.

These runs leave physical iPad performance, memory pressure and sustained heat unmeasured. Repeat with the same traffic and effects on each renderer before considering a switch.

## Production street parity on Rust and wgpu, 16 December 2026

The `wgpu-streets` lab mode pairs the Rust/wgpu renderer with the regular game's street planner, economy, shoppers and handcarts while keeping the legacy `wgpu` district, commute and replay paths intact. Procedural articulated walker and handcart meshes in [figures.rs](wgpu/src/figures.rs) animate limbs, head glances, carried props, rolling wheels, cargo loads and pushing carriers in [live.wgsl](wgpu/src/live.wgsl) from per-frame poses, with matching passes in the directional shadow map (48 bytes per walker or cart).

In the [gameplay parity check](wgpu/parity.mjs) in Chrome 159 on an Apple M4 (1180 × 820), `three` and `wgpu-streets` produced identical economy totals, building counts, goods, active walker counts and street statistics across district ticks 200 (84 carts, 146 detours), 390 (10,014 residents, 5,100 purchases, 3,707 delivered baskets, 567 visible walkers, 58 carts) and 430 (289 detours). Running the live clock at tick 390 advanced ticks, moved sampled walkers and changed composited frame pixels with zero console or WebGPU warnings.

In a 180-frame [live comparison](islands.mjs) run under active desktop load:

| Mean CPU time per frame in ms (p95 interval) | City (851 bldgs) | Harbour (22 bldgs) | Shopping rush (2,394 bldgs, tick 390) |
| --- | ---: | ---: | ---: |
| Three.js WebGL | 6.77 (16.7) | 5.34 (16.7) | 10.66 (16.7) |
| Rust and wgpu (legacy) | 4.35 (16.7) | 1.57 (16.8) | Separate economy |
| Rust and wgpu (streets) | 2.99 (16.7) | 1.39 (16.8) | 11.38 (33.3, 12 frames >25 ms) |

That early version still prepared the whole Three.js scene and submitted every opaque chunk to the camera and shadow passes. The next comparison isolates those costs.

## Rust with live streets and reflective water

Open [the working harbour](http://127.0.0.1:5187/?scenario=merchant&engine=wgpu-streets&panel=0) after building the lab. The game still owns the economy, camera, picking and saves. When Rust draws the island, the host skips the crowd matrices and visibility checks that only WebGL needs. Rust reads the residents’ poses and cart positions directly.

Rust tests each group of buildings, road sections and trees against the camera and sun separately. A building outside the picture can still cast a shadow across the street. The shadow test follows the light down past sea level before ruling it out. The water uses a separate mirrored view of buildings and the merchant. That view normally refreshes every other frame near the coast. It skips inland and high views.

### Reproduce the comparison

```sh
mise exec -- node --test tools/engine-lab/*.test.mjs
mise exec -- node tools/engine-lab/wgpu/coast.mjs
mise exec -- node tools/engine-lab/wgpu/parity.mjs
mise exec -- node tools/engine-lab/wgpu/bench.mjs --scenes=district --profiles=baseline,visibility,cpu,culled,previous --frames=240
mise exec -- node tools/engine-lab/wgpu/bench.mjs --scenes=district,city,merchant --profiles=baseline,previous --frames=240 --runs=2
```

[The benchmark](wgpu/bench.mjs) checks the initial camera, island, goods and traffic before comparing runs. It warms up for 30 frames before each orbit. The first orbit holds the clock still. The second runs the economy at normal speed. Each repeat reverses the order of the profiles. Find the samples and captures in `.lab/street-perf/`.

| Profile | Change from baseline |
| --- | --- |
| `baseline` | Rust with the old water, full Three.js updates and no culling |
| `visibility` | Split large meshes into cells and skip invisible geometry |
| `cpu` | Skip duplicate Three.js updates |
| `culled` | Combine the CPU and visibility changes |
| `previous` | Add animated water, coastal foam, sky and reflections |
| `full` | Include building animation, local effects and painted surface relief |
| `three` | Run the current checkout’s WebGL game as a separate control |

For manual comparisons, append `&cpu=legacy`, `&split=0`, `&cull=0`, `&sea=classic` or `&mirror=0` to the harbour URL. Inspect `window.engineLab.culling` for the last frame’s camera and shadow counts. Those counts cover the world and instanced scenery. They exclude crowds and reflections.

### What the runs showed on 16 December 2026

On an Apple M4 with Chrome 159 at 1180 × 820, the shopping district took 23% less CPU time per frame with the economy running. Panning while paused fell from 3.00 to 1.45 ms. The table averages two 240-frame orbits per Rust profile with the clock running.

| Mean CPU time per frame | Rust baseline | Rust with all three changes |
| --- | ---: | ---: |
| Shopping rush, 10,014 residents | 4.02 ms | 3.10 ms |
| City, 851 buildings | 3.10 ms | 1.84 ms |
| Harbour, 22 buildings | 1.94 ms | 1.60 ms |

The baseline switches the new features off in the same build. Both profiles share the new buffers for packing poses. The direct path also keeps a few extra static parts such as flags and sheep in the scene.

In a separate district run, skipping duplicate work alone brought CPU time from 4.04 to 1.86 ms. Culling alone took 3.93 ms. Combining both took 2.01 ms, or 2.07 ms with the new water. Desktop load varied across runs. Use the paired results above for the overall comparison.

Culling made the biggest difference near the quay. The camera skipped 276,891 of 338,954 scenery triangles. The shadow pass skipped 209,177 of 269,270. In the wide shopping view, splitting the island into cells cost extra draw calls. The camera skipped 344,473 triangles and the sun skipped 81,565. These counts describe the last frame in each view.

The 95th percentile frame interval stayed near 16.7 ms. The first frame after resuming in the two updated city runs took 50.1 and 33.3 ms. Both samples count towards the results. CPU time includes simulation and drawing commands. GPU time, memory pressure and sustained iPad performance still need measurement. That version still lacked animated machinery, yard residents, chimney smoke, wakes and bump maps. Test recovery from a lost GPU device before switching renderers.

## What caused the pause on resume

In the city scenario a merchant arrives on the first tick. Chrome profiles showed the main thread spent 15 to 19 ms synthesising the speed cue. Making the ship’s bell on arrival took another 17 to 22 ms. The worker now prepares the waves, reverb and missing cues. A newer speed change cancels a pending cue. Browsers without workers keep the local fallback.

Two other changes reduce work on that first tick. The merchant route uses A* with a binary heap. The goal card and the next suggestion share the same assessment of the island.

Run the [resume check](wgpu/hitch.mjs) after building the Wasm lab. It checks that the browser actually starts both surf loops and plays effects. It reports the time spent opening the device separately.

```sh
mise exec -- node tools/engine-lab/wgpu/hitch.mjs --engines=three,wgpu-streets --scenes=city --frames=90
```

We repeated the check with a fresh audio context in each tab after moving surf and reverb to the worker. The resume call fell from 23.5 to 5.9 ms in WebGL and from 22.8 to 9.0 ms in Rust. With audio already playing, the call took 2.0 and 2.9 ms respectively. All six 90-frame runs, including the muted controls, had a maximum frame interval of 16.8 ms on this Mac.

The first interaction can still pause while the operating system opens the device. That took 117 ms in one run before the timed orbit. Chrome can also grant a test script temporary user activation. A long orbit may outlast that window and skip audio startup. Use `--warm-audio` in the orbit benchmark to start audio with a click before measurement. Keep the resume check for the first interaction.

## Animation and effects in the Rust lab

The [merchant harbour](http://127.0.0.1:5187/?scenario=merchant&engine=wgpu-streets&panel=0) now follows the game clock for the lighthouse beam, smoke, birds, moving sails and wakes. In [town](http://127.0.0.1:5187/?scenario=town&engine=wgpu-streets&panel=0), look for the windmill, workshop machinery and people in the yards. Rain, puddles, the rainbow and building previews use the same scene objects as WebGL.

[The motion adapter](motion.mjs) groups parts that move together and sends their transforms in one buffer to both the camera and shadow passes. [The effects adapter](wgpu/effects.mjs) keeps the transparent layers in draw order. Rust reads surface height from the alpha channel of opaque textures to light the brushwork on roofs, walls and roads.

Use `&motion=0`, `&effects=0` or `&relief=0` to isolate each change. Inspect `window.engineLab.motion` for batches and poses and `window.engineLab.effects` for draws and instance counts.

```sh
mise exec -- node tools/engine-lab/wgpu/animation.mjs
mise exec -- node tools/engine-lab/wgpu/coast.mjs
mise exec -- node tools/engine-lab/wgpu/parity.mjs
mise exec -- node tools/engine-lab/wgpu/bench.mjs --profiles=three,previous,full --scenes=city,district,merchant --frames=180 --warm-audio
```

[The animation check](wgpu/animation.mjs) saves seven pairs of images under `.lab/animation/`. It checks that a still harbour stays still, that time advances the scene and that the expected effects appear in the draw list. It compares the clock, goods, population, seed and merchant phase across renderers. [The coast check](wgpu/coast.mjs) compares pixels with culling on and off within Rust. [The street check](wgpu/parity.mjs) compares the economy and traffic at district ticks 200, 390 and 430.

Close walkers and carts use the same models, poses and clothing colours as WebGL. At a distance the renderer switches to compact figures, with 48 bytes per person or cart. For a comparison in the lab, append `&characters=0`. The browser check counts both kinds of upload and requires the detailed models in the close views.

The water now reflects people, carts, moving workshop parts and opaque effects. The reflection pass reuses the same poses as the camera. It skips transparent layers such as smoke. Effects that cast shadows in WebGL also draw into the Rust shadow map. Stars use small quads to hold their size across display scales.

The [iPad preview](../../DEVELOPMENT.md#test-the-rust-renderer-on-ipad) runs the street renderer without the lab controls. A browser without a WebGPU adapter opens in WebGL. If the device stops working mid-game, the game rebuilds the WebGL scene from the current island, including when paused.

### Cost during play

We ran one 180-frame orbit per scene and renderer in Chrome 159 on Apple M4 at 1180 × 820. Audio was already active. The table gives mean CPU time per frame, including the simulation and drawing commands.

| Scene | Three.js WebGL | Rust with the earlier visuals | Rust with all effects |
| --- | ---: | ---: | ---: |
| Harbour | 2.61 ms | 1.18 ms | 1.99 ms |
| City | 4.34 ms | 1.84 ms | 3.26 ms |
| Shopping district | 4.54 ms | 2.82 ms | 4.44 ms |

The earlier visuals use the same Rust build with motion, effects and relief switched off. The city used less CPU time in Rust. The small difference in the shopping district is within normal variation. All 1,620 live frame intervals stayed under 25 ms. These short desktop runs cannot predict sustained iPad performance.

### Trace a pause in the market rush

Run `mise run rust-preview` and then `mise exec -- node tools/engine-lab/wgpu/sustained.mjs` with Playwright WebKit installed. To measure a deployed preview, append its HTTPS address to the second command. Set `WEBKIT_EXECUTABLE_PATH` to use a specific WebKit build.

The test runs the 10,014-person district at normal speed for seven 24-second rounds. It turns and zooms the camera with the touch controls, switches to portrait for round three and returns to landscape for round four. Each row in `.lab/ipad/rush-*.json` records the last input, the drawing buffer size, the frame interval, time inside animation callbacks and WebGPU buffer writes. The input labels mark when a command was sent. A slow frame several seconds later can have the same label.

Check the frames on both sides of a long interval. A buffer size change marks a resize. A long interval with short callbacks leaves time outside the game loop, which can include browser scheduling and GPU work. Repeat the run on an idle machine before attributing a pause to a game event. The test records timings without applying a pass threshold.

The renderer sends character poses to the GPU in one write per update. Building poses have their own buffer because the two can change at different rates. The camera, shadows and water reflections all read the same offsets. During WebGPU play the hidden WebGL canvas keeps its small backing buffer. If the device stops working, WebGL takes over at the current orientation and resolution.

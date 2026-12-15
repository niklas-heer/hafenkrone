# Develop Hafenkrone on a reproducible island

Run `mise run setup` once. Run `mise run lab` and open [a developed town](http://127.0.0.1:5187/?scenario=town). The island opens paused. Collapse the panel to play. The lab uses an in-memory guest profile and separate named saves. It skips account requests. Use **Snapshot ↓** before reloading the tab.

For a quick edit, run `mise run fast` and the test closest to your change. For example, `mise exec -- pnpm exec vitest run src/render/threeTiming.test.ts` checks the rendering clock. Run `mise run check` for the whole game. All commands below run from the project root.

## Reproduce a shortage

1. Load **Developed town**. Select **crisis** and **Trigger**. This drains fish, wood and tools and pauses the fisheries and woodcutters.
2. Select **workshops**. The columns give the building ID, type, status, input, input buffer, output and output buffer. Enter a woodcutter ID and click **Inspect**. Turn on **Routes** to see carts and stalled workshops.
3. Save a snapshot, resume the woodcutter in its inspector and advance one minute. Check the wood flow in **inventory**. Import the original file to repeat the repair.
4. To follow the same island in code, use `window.__hk` in the lab. Call `await __hk.load("town")`, `__hk.event("crisis")`, `__hk.preset("close")` and `__hk.step(240)`. Inspect `__hk.buildings()`, `__hk.residents()` and `__hk.state().carts`. Use `__hk.export()` and `__hk.import(raw)` for JSON.

One simulation tick takes 250 ms at 1×. One calendar day takes 1,440 ticks. A season takes three days. **Step** advances whole ticks and leaves the island paused. Merchant and festival triggers simulate up to ten minutes waiting for a real event. Fire requires a selected building. Drought and fire inject conditions directly.

## Choose a starting point

Run `mise run scenario` for the list. A seed override applies when you load a scenario. To encode a map number, select the shape and width, enter the number and click **Use map below**. The default is Kapland 128, map 1492, seed 1240001492. Custom seeds may never reach a particular milestone. Generation stops after 150 simulated minutes.

| Scenario | What to inspect |
| --- | --- |
| `fresh`, `tutorial`, `settlement` | Opening, guide after the woodcutter, first family |
| `lighthouse`, `festival`, `town` | Charter, first feast, 18 minutes of growth |
| `merchant`, `port`, `research`, `neighbors` | Docked trader, scheduled voyages, discoveries, completed projects |
| `winter`, `night` | Seasonal evening and dark streets |
| `campaign`, `honors` | Commission underway and all five honors |
| `crisis`, `city` | Injected shortage and a synthetic 160×160 rendering load with staged carts |

```sh
mise run scenario town --out=.lab/town.json
mise run scenario -- --load=.lab/town.json --ticks=240
mise run scenario -- --verify
```

By default exports get unique filenames under `.lab/scenarios/`. An explicit path must be unused. The archive contains the full voyage and a small `lab` field for the view and recent lab commands. Keep snapshots private. A snapshot restores game state, camera and selection. Open dialogs, active gestures, animation poses and the rolling flow graph start afresh. The [scenario definitions](src/dev/scenarios.ts) share their player with [island dreams](src/dev/dreamTurn.ts). Synthetic cities use the [renderer stress fixture](src/dev/city.ts). Keep them out of balance comparisons.

## Check the interface

Playwright uses local Chrome on macOS, or its Chromium installation elsewhere. Run `mise run browser-install` if needed. Set `HK_BROWSER` to an executable path to choose a specific Chrome build.

```sh
mise run browser -- --layout=landscape
mise run browser
mise run browser -- --layout=landscape --against=.lab/browser/BASELINE
```

Replace `BASELINE` with a previous run directory name. Use the same browser and device. The four layouts are desktop 1440×900, landscape 1180×820, portrait 820×1180 and phone 390×844. The tablet and phone tests use touch input in Chromium. Check WebKit and a physical iPad separately before relying on Safari behavior.

[The browser workflow](tools/browser.mjs) tests the real clock first. Then it holds automatic ticks and advances the engine explicitly between interactions. It checks control size and clickability along the path, visible control centers and dialog bounds at checkpoints, browser errors and state changes. The full run also downloads and reopens a lab snapshot. Find screenshots and failure archives under `.lab/browser/`. Comparisons reduce each image to roughly one sample per 8×8 pixels. Review a failure when at least 5% of samples differ by more than 36 in any color channel.

## Compare economies

```sh
mise run balance -- --minutes=25 --profiles=beginner,trade,garden --after='{"wood":8}'
mise run balance -- --base=HEAD~1 --maps=kapland,campaign-4 --profiles=beginner,mistakes
mise run balance -- --load=.lab/town.json --profiles=study,craft --minutes=60
mise run balance -- --replay=.lab/balance/RUN/results.json
mise run first-hour -- --list
mise run first-hour -- --full --jobs=3
mise run dreams
mise run campaign 20 100 --snapshots
```

Both sides use the current driver, maps and strategies. The default comparison checks repeatability. Set `--before` and `--after` to override initial gold, wood, tools, cloth, fish or tax (`low`, `normal`, `high`). Use `--base` with a trusted Git revision or checkout path with compatible engine exports. A revision uses Git and tar to extract source into the run directory. Your checkout stays in place. Pass the recorded commit or checkout again for replay. Replays compare each action trace and final digest. Keep the corresponding source changes if either checkout was dirty.

Open `report.html` in the printed directory. Each result includes the seed, player, action trace, milestone times and a minute-by-minute timeline. A decision is a 15-second turn with a successful action. Loaded legs measure observed time carrying goods and omit empty returns. A house budget measures gold alone. Late treasury growth covers the final third. A milestone already reached in the input has time zero. Red rows are leads to investigate. The strategies use different numbers of actions per turn.

The five specialist profiles are `study`, `garden`, `trade`, `craft` and `island`. They follow the Hafenbuch to the festival and then pursue different objectives. The campaign command takes a zero-based shard and shard count. Omit both to play all 100 maps. The dreams run exports the final island. Both commands check progress across archive reloads.

## Measure rendering and check a release

- `mise run bench` samples settlement, town and city in normal play, camera rotation, close view, overview, night lighting and stationary pause. For one case group use `mise run bench -- --scenes=city --layout=landscape --frames=180`. Run alone on an idle machine. Compare the same hardware, resolution and browser.
- See `.lab/bench/` for graphics settings, raw samples and summaries. Frame intervals come from display callbacks. FPS counts actual game draws. A stationary paused island should submit zero frames. Calls and triangles are WebGL counters per callback. CPU time measures the main loop, including simulation. Heap size is a browser estimate where available. Night changes the light on the same town for comparison.
- `mise run release-check` builds locally and seeds a guest slot from the previous archive version. It installs a worker with an older cache name. It then checks that the current worker waits for the old tab to close. It reloads offline and plays the migrated town.
- `mise run deployment-check https://your-host.example/` tests the existing site in a temporary browser profile. It checks the title, worker cache, offline reload and speed controls. It leaves the deployment untouched.
- `mise run verify` runs the full project check, driver tests, every scenario, all four layouts and the local release test. Run benchmarks and long balance sweeps separately.

All generated files live under the ignored `.lab/` directory unless you supply a different output path. Delete individual run directories when you no longer need them.

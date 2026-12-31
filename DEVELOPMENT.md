# Develop Hafenkrone on a reproducible island

Run `mise run setup` once. Run `mise run lab` and open [a developed town](http://127.0.0.1:5187/?scenario=town). The island opens paused. Collapse the panel to play. The lab uses an in-memory guest profile and separate named saves. It skips account requests. Use **Snapshot ↓** before reloading the tab.

For a quick edit, run `mise run fast` and the test closest to your change. For example, `mise exec -- pnpm exec vitest run src/render/threeTiming.test.ts` checks the rendering clock. Run `mise run check` for the whole game. All commands below run from the project root.

This branch builds the renderer from Rust. Install the matching tools before running `mise run build` or `mise run check`.

```sh
rustup toolchain install 1.97.1 --profile minimal
rustup target add wasm32-unknown-unknown --toolchain 1.97.1
cargo +1.97.1 install wasm-bindgen-cli --version 0.2.128 --locked
```

GitHub runs the same checks as `mise run check` for every pull request and every push to `main`. Types and tests run in one job, the production build in another. The steps are in [`.dagger/main.dang`](.dagger/main.dang), which also pins the Rust tools above. To run both jobs on your machine, start a container engine such as Docker and run `mise run ci`.

## Reproduce a shortage

1. Load **Developed town**. Select **crisis** and **Trigger**. This drains fish, wood and tools and pauses the fisheries and woodcutters.
2. Select **workshops**. The columns give the building ID, type, status, input, input buffer, output and output buffer. Enter a woodcutter ID and click **Inspect**. Turn on **Routes** to see carts and stalled workshops.
3. Save a snapshot, resume the woodcutter in its inspector and advance one minute. Check the wood flow in **inventory**. Import the original file to repeat the repair.
4. To follow the same island in code, use `window.__hk` in the lab. Call `await __hk.load("town")`, `__hk.event("crisis")`, `__hk.preset("close")` and `__hk.step(240)`. Inspect `__hk.buildings()`, `__hk.residents()` and `__hk.state().carts`. Use `__hk.export()` and `__hk.import(raw)` for JSON.

One simulation tick takes 250 ms at 1×. One calendar day takes 1,440 ticks. A season takes three days. **Step** advances whole ticks and leaves the island paused. Merchant and festival triggers simulate up to ten minutes waiting for a real event. Fire requires a selected building. Drought and fire inject conditions directly.

To replay the wool and cloth shortage, run `mise exec -- pnpm exec vitest run src/ui/advice.test.ts -t "plans the whole chain"`. On the default island, 96 cloth users consume three bolts every 32 ticks, or 135 per island day. At normal yields they need three sheep farms and three weavers. The test starts with one of each and places a site every 60 ticks. The counts should change on placement, stay steady as carts arrive and clear after the fourth site.

Run `mise exec -- pnpm exec vitest run src/ui/productionPlan.test.ts` to check the other chains. In the test town, a Tavern and a Guildhall serve the same 120 residents. Count each guest once. Over one island day, regular service takes 90 loaves and 90 jugs of cider. Six festivals take another 18 of each. The replay holds the population steady and checks both totals against the simulation.

The goal card looks one day ahead. It counts goods in storage, in workshops and on carts. For example, flour on its way to a Bakery reduces the need for grain and milling. **Storage & economy** also shows how many workshops can sustain daily demand after reserves run out. The estimates assume today's population and normal weather. They exclude optional purchases, exports and bread that shoppers may choose in place of fish.

Wood and tools cover home upgrades in progress and the workshops suggested for fish, cloth, bread and cider. Confirm a site and its cost leaves the estimate as the game takes the materials from storage. The planner excludes the cost of building the woodcutters, mines and smithies that supply those materials. Recheck these examples when changing consumption, workshop rates, bonuses or building costs.

After the first festival, check fish and cloth before expanding bread or cider production. The adviser prices all missing workshops for the day. For the next 240 ticks it counts one site per missing stage and upgrades underway. If stock falls short, it also allows for one more Fishing Hut, Sheep Farm or Weaver when sizing the supply of wood and tools. This margin never locks materials or adds a charge to the bill.

To reproduce the choice, run `mise exec -- pnpm exec vitest run src/ui/productionPlan.test.ts -t "secures wood"`. The town has 16 wood. One site at each of the five bread and cider stages costs 28 wood. A Woodcutter at the base rate supplies about 11 wood in 240 ticks. Confirm a second Woodcutter and the goal switches to bread.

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
| `district` | 10,000 residents in 418 houses. Open [the market rush](http://127.0.0.1:5187/?scenario=district&showcase=routes&panel=0) to follow a shopper. |

```sh
mise run scenario town --out=.lab/town.json
mise run scenario -- --load=.lab/town.json --ticks=240
mise run scenario -- --verify
```

By default exports get unique filenames under `.lab/scenarios/`. An explicit path must be unused. The archive contains the full voyage and a small `lab` field for the view and recent lab commands. Keep snapshots private. A snapshot restores game state, camera and selection. Open dialogs, active gestures, animation poses and the rolling flow graph start afresh. The [scenario definitions](src/dev/scenarios.ts) share their player with [island dreams](src/dev/dreamTurn.ts). Synthetic cities use the [renderer stress fixture](src/dev/city.ts). Keep them out of balance comparisons.

## Follow one delivery

Run `mise run lab` and open [the market rush](http://127.0.0.1:5187/?scenario=district&showcase=routes&panel=0). The game pauses at tick 390. Press play to follow the shopper. Tap a stop to inspect it, then tap it again to resume following. **Mitfahren** switches to freight. In a regular game, open **Inselkarte → Inselwege entdecken** or pick **Einkauf heute → Mitgehen** at an occupied home.

Run `mise run streets` to build an offline walkthrough at `.lab/streets/Hafenkrone.html`. The slider shows the same save and camera twice. The lab switch `?traffic=classic` restores the old traffic view and economy. Leave it off when measuring the game. Use `mise run bench -- --scenes=rush --layout=landscape --frames=180` to measure the moving camera during the afternoon rush. The report includes the street counts at the start of the sample.

The [day replay](tools/streets-day.mjs) checks the tutorial, town, port and district. It reloads each island at tick 390 and checks cart movements against other carts and walkers. The district also accounts for food every minute, including goods on the road. Run `mise run streets-soak` for 1,000 days on a small island with a reload every ten days. Use `mise run streets-soak -- 10` for a shorter check.

The [Rust planner](crates/mobility/src/streets.rs) assigns daily walks. The [worker](src/mobility/planner.worker.ts) returns positions and schedules. [TypeScript](src/engine/mobility.ts) charges stock, settles baskets and advances carts on the island clock. Saves store the household purchases and cart waits. The game regenerates the schedule when loading a save.

Run `mise run browser` without a layout filter to check the twelfth resident’s arrival. At tick 224 the test holds the route request during the harbour announcement. Walkers and carts should [finish their current movement](decisions/2026-12-16_011528812_finish-street-movements-while-the-next-routes-are-calculated.md) while the economy waits for the next plan. Pressing pause should still hold the frame.

The normal build uses the checked-in WebAssembly module. To change it, install Rust 1.97.1 with the `wasm32-unknown-unknown` target and wasm-bindgen-cli 0.2.128. Run `mise run mobility` after editing Rust. Run `mise run mobility -- --check` to compare a clean build with the checked-in files. Use `mise run release-check` to exercise the worker offline with the production content security policy.

## Check the interface

Playwright uses local Chrome on macOS, or its Chromium installation elsewhere. Run `mise run browser-install` if needed. Set `HK_BROWSER` to an executable path to choose a specific Chrome build.

Run `mise run readme-images` to refresh the banner and eight screenshots in `docs/images/`. They use the Rust renderer that players see. The English and German overviews and street-route views show the controls. The four views without controls show the market, the harbour at night, winter and the floating festival hall. On Linux, point `HK_BROWSER` at a Chrome with WebGPU and your graphics card enabled.

Run `mise run social-preview` in the same browser to refresh `docs/images/social-preview.jpg`, the picture GitHub shows when someone shares the repository. GitHub has no command for it. Upload the file on the repository page under **Settings → General → Social preview**.

```sh
mise run browser -- --layout=landscape
mise run browser
mise run browser -- --layout=landscape --against=.lab/browser/BASELINE
```

Replace `BASELINE` with a previous run directory name. Use the same browser and device. The four layouts are desktop 1440×900, landscape 1180×820, portrait 820×1180 and phone 390×844. The tablet and phone tests use touch input in Chromium. Check WebKit and a physical iPad separately before relying on Safari behavior.

Both tablet layouts run the [camera gesture check](tools/camera-touch.mjs) with the Trading Post inspector open. It checks that an off-centre pinch keeps the same spot in view and that lifting one finger lets the other keep dragging. It also checks that the inspector leaves the camera buttons clear and that releasing a held arrow stops the turn without adding a tap. When changing the camera strip, check thumb reach on a real iPad in both orientations.

The tablet and phone layouts also run the [road and trader check](tools/controls.mjs) with real touches. It moves both ends of a planned road by drag and by tap, pans, pinches and turns the map in between, and cancels a touch. At the trader it repeats a sale and reloads the page. Run it alone with `node tools/controls.mjs --layout=phone`.

[The browser workflow](tools/browser.mjs) tests the real clock first. Then it holds automatic ticks and advances the engine explicitly between interactions. It checks control size and clickability along the path, visible control centers and dialog bounds at checkpoints, browser errors and state changes. The full run also downloads and reopens a lab snapshot. Find screenshots and failure archives under `.lab/browser/`. Comparisons reduce each image to roughly one sample per 8×8 pixels. Review a failure when at least 5% of samples differ by more than 36 in any color channel.

Run `mise exec -- node tools/journey.mjs` after changing the goal card, the first voyage or the optional path after the lighthouse. [The journey run](tools/journey.mjs) starts one tick before the charter is complete. It makes the first discovery, builds the first ship, waits for its return, opens the guild voyage and ends on the nearest island dream. It covers both tablet layouts and the phone in German and English, checks button sizes and dialog bounds, and saves a screenshot of every step under `.lab/journey/`. Narrow it with `--layout=phone` or `--lang=de`.

## Check the Hafenamt

Run `mise run playtest-server` and wait for `http://localhost:8791`. In another terminal run `mise run playtest-check`. This uses Chromium with a virtual passkey and a separate local D1 database in `.lab/account-check`. The test assigns the single local admin slot to its own test captain. Keep personal accounts out of that database. The test saves screenshots in `.lab/playtest-*`.

In the live game, open **Kapitänskonto → Hafenamt → Testinseln** with the designated passkey. After 24 hours the Hafenamt asks you to sign in again. Open **Engpass** to restart production or **Dank an die Nachbarn** to fund the first gift under **Hafenbuch → Ziele**. Each example opens paused in its own tab. Change the treasury and stock with **Testinsel**. Reload to reset the town.

Wrangler runs `tools/examples.mjs` to build eight archives from simulated towns. The gift example starts with all nine civic stages and enough supplies. The five honours example uses the original economy. The Worker checks the account ID in `harbor_admin` for each request. Display names can repeat. The migration leaves the role empty on new deployments. Assign the slot only after verifying the owner's existing account ID. Deleting the account removes the grant.

The report covers the 25 captains on the current page. Sharing starts off. A captain can share progress and leave a message independently. Daily summaries use UTC and the last synced active island. A switch of islands or a clock reset starts a new comparison. Missing days can mean offline play. An empty store can mean a cart is on its way.

## Manage invitations

Open **Kapitänskonto → Hafenamt → Einladungen**. Choose 1, 7 or 30 days and optionally enter a short label. Copy the link or the code before you leave the tab. The server stores only a digest, so issue a new invitation if you lose the link. You can prepare invitations while the game is open.

Choose **Auf Einladungen umstellen** and confirm to restrict play and registration. **Zugang öffnen** reverses this. Both changes apply without a deployment. Existing passkeys keep working. You can revoke an invitation until its guest creates an account. The chart counts issued invitations, redemptions and registrations by UTC day. A valid guest pass says nothing about whether someone is currently playing.

Migration `0004` starts with public access. The Worker checks `/api/access`, the game module under `/play/` and both registration steps. Updated clients check again on return to the foreground and about once a minute while playing. Previously admitted browsers can keep playing offline for up to seven days. Older installations must load the update before they can enforce the new policy. You cannot recall a copy someone already downloaded.

Use `mise run playtest-check` against the local Worker above to test both modes. It checks the closed entrance, a direct request for the game module, invitation redemption, offline play, passkey login, guest revocation and recording withdrawal. The deployment check reads the live policy without changing it.

## Investigate a playtest

The Hafenamt opens on **Überblick**. It shows the [daily totals](#daily-website-totals) for guests and accounts, then one card per volunteer. **So spielt …** reads that person's newest twelve sessions and lists habits such as repeated taps, dropped roads, time in windows and unused parts of the game. [The rules](src/ui/habits.ts) only describe what happened. **Bilder pro Sekunde und Inseluhr** shows how smoothly the newest sessions ran and names a device that is too slow. It compares the newest three measured sessions per kind of screen, so a faster version clears the finding. Ask the player before you change the game because of one person.

Check **Hafenamt → Konten** next. **Spieltest eingeschaltet** counts each captain once, even across browsers. The line below counts captains with a session received in the last 28 days. **Teilen Tagesberichte** counts a separate choice for daily cloud save summaries. Either count can be zero while the other has data. Guest sessions appear under **Spieltests** only.

If a captain opted in but no session arrived, ask them to open an island online in the same browser and profile. The title screen alone sends no session. After a few seconds of play, **Menü → Spieltest läuft** shows whether the server received the first data from this session.

Open **Kapitänskonto → Hafenamt → Spieltests**. Pick a participant and a session. Start with **Stellen zum Nachsehen** and compare the timeline with the player's own description. For a live problem ask the player to use **Aktuelle Insel jetzt senden** while the problem is visible. Refresh the report and choose **Kopie spielen**. The tab opens paused. A later upload can replace the copy, so download it to keep that exact state.

In **Verlauf nach Tagen**, choose 7, 14 or 28 days. Select a day to open its sessions. Compare **Ansicht** or **Spielversion** to find repeated rejections. The charts assign each session to its start day in UTC. They mark incomplete history and show a previous period only when the report covers it. An alias represents a volunteer in one browser profile. A rejected action can also be deliberate. Look at the timeline before treating it as a misclick.

Use **Übersicht als JSON** for the session table, **Sitzung als JSON** for a timeline and **Archiv laden** for a world. The following example uses renamed downloads. You can pass any combination of the three formats. Keep these files private.

```sh
mise run recordings -- report.json detail.json world.json --out=.lab/case-01
mise run lab
```

Choose **Import** in the lab and open the generated `world-*.json`. Advance the simulation with `__hk.step(240)`. The world includes the active town, stock, buildings, carts, stories and random generator state. The recorder strips notices. Other islands, named saves, camera position and open dialogs stay out of the copy. A timeline helps reconstruct the player's steps by hand. It cannot reproduce every input.

The command creates a new directory and refuses to overwrite an existing one. It writes `analysis.txt`, `sessions.csv`, `timeline.csv` and paused worlds when the corresponding inputs are present. Overlapping exports merge by session ID. The CSV files use commas and decimal points. `sessions.csv` includes pictures per second, the share of the time with stutter, the clock speed in percent and the graphics path. These cells stay empty for games before version 1.5. Add `--names` only if you need captain names. Even without names, the rows still carry participant aliases, session IDs and times.

### Read the numbers

- [Version 1 of the JSON format](src/recording/types.ts) uses UTC milliseconds for server timestamps and elapsed milliseconds for event times. Each event also carries the simulation tick. The game archive has its own version.
- Active time counts up to 60 seconds after input in the foreground. Running time counts the visible simulation while the clock runs. They overlap. Ten minutes of silence makes a session count as ended in the overview. A return after more than 30 minutes in the background starts another session.
- A participant represents one browser and guest or account profile. Switching devices, signing into a captain account after playing as a guest or rejoining after withdrawal creates another alias. Return windows use complete UTC days since the first session in the report. The people who volunteered may play differently from other visitors.
- Repeat markers flag matching taps within 700 ms. Reversals flag a matching opposite action within 1.8 seconds. A blocked site can be a deliberate experiment. A last action cannot explain why someone left.
- Each profile keeps up to 120 sessions for 28 days and one island for seven days. The report lists the latest 500 sessions. Each timeline holds up to 480 nonempty batches of at most 80 events. For longer sessions, the report keeps the first 360 batches and the latest 120. The optional JSON field `breakAt` gives the zero-based index of the first event after the cut. The report marks the gap and excludes it from idle time. The browser buffers recent actions in memory while offline. Closing the page or losing connectivity can leave gaps. Compare the action counts with the exported events.
- The local passkey test also starts a mobile guest recording, downloads all three formats, opens a shared island in a trial and verifies withdrawal. Never run this fixture against real accounts.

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

## Add or update a language

German is the default and lives at `/`. Every other language has its own address, such as `/en/`. All addresses open the same game with the same saves. The page picks its language in this order:

1. `?lang=en` or `?lang=de` in the link. The device remembers this choice.
2. The address, such as `/en/`. A new browser remembers it. For someone who already plays, the saved language stays as it was.
3. The language saved on the device, then German.

An installed game asks for the saved language before the address, because its start address never changes. The language menu saves the choice and opens the matching address. Changing the language during play saves the island and returns to the start menu. The simulation and save format stay the same.

A newcomer sees one line about the game on the start screen. If their browser asks for another language, a button offers it. The game never switches on its own.

### Text for search engines and link previews

Search engines and chat apps read the page without running the game. [`src/pwa/page.ts`](src/pwa/page.ts) writes the title, description, link preview, structured data and a readable `<noscript>` text into each page. The words live in `page.ts` in each language folder. The build creates `dist/en/index.html` from the finished German page.

- These texts and the pictures in `public/share/` stay out of the offline copy. Offline, the German page opens every address and the script picks the language.
- `mise run build` ends with `tools/pages.mjs`. It checks the head data, the links between languages, the picture sizes, the sitemap and that only the preview hosts send `noindex`. List new preview hosts in [`public/_headers`](public/_headers).
- `mise run addresses` checks both addresses in a browser: without JavaScript, first visit, invitation, language switch, installed game, offline start and an update. After a build, add `--previous DIR` to `mise exec -- node tools/addresses.mjs` to update from a real older build.
- After `mise run readme-images`, cut the share pictures again. This removes the top bar, which leaves exactly the 1200 × 630 shape that link previews use.

```sh
for pair in kapland:de kapland-en:en; do
  magick "docs/images/${pair%:*}.jpg" -crop 2160x1134+0+102 +repage -resize '1200x630!' \
    -strip -interlace JPEG -quality 84 "public/share/${pair#*:}.jpg"
done
```

### Edit the translations

Edit the [German](src/i18n/de/) and [English](src/i18n/en/) files together. Keep the same keys, formatter arguments, event IDs and order of spoken variants. Leave personal names, ship names and island names intact. Use the region from [the language registry](src/i18n/locale.ts) for shared number and date formatters.

1. To add a language, register its code, name in that language and region. Create a matching folder under `src/i18n/` using the German files as a template. Translate the copy, including dates, plural forms, narration and earlier release notes. Add the new `page.ts` to [`src/pwa/page.ts`](src/pwa/page.ts), the address to `public/sitemap.xml` and a share picture to `public/share/`.
2. Put one MP3 per spoken line in `public/voice/<code>/`, for example `welcome-0.mp3`. To generate missing lines with OpenRouter, install FFmpeg with ffprobe, set `OPENROUTER_API_KEY` for the process and run `mise run voice -- en`. To replace a single recording, run `mise run voice -- en welcome-0`. Other languages require voice direction via `--style`. Use `--voice` to choose a speaker. Generation costs credits. Listen to the result before committing it. Players hear the bundled files offline.
3. Run `mise run locales` to regenerate the shared imports and translated app manifests. Import the shared modules from game code. The build compares keys, variants, release metadata and audio filenames for every registered language.
4. Run `mise run verify`. The offline check switches a saved town to English, plays the English sample and switches back. Use `mise run browser -- --layout=landscape --lang=en` to check the iPad layout. Substitute the new language code to review its screenshots.

## Prepare a release

Players open **Was ist neu?** from the title screen or the game menu. The badge marks changes since they last opened the notes in that browser. The notes ship with the game, so someone offline sees the features they can actually use.

1. Add an entry at the top of the release notes in each language, including [German](src/i18n/de/releases.ts) and [English](src/i18n/en/releases.ts). Use a version such as `1.0.0-next.2` for a preview or `1.0.0` for the final release. Give it a calendar date, a title and an illustration from `public/sprites/`. Describe what changed and where to find it. Mention changes to timing, costs or saves. Keep earlier entries, including previews that players received.
2. Run `mise run release-prepare`. It validates the entries and copies the first version to `package.json`. Check the diff. The command stays local. The production build also checks that the versions match.
3. Run `mise run verify`. Inspect the title and notes captures in `.lab/releases/`. The offline test opens earlier notes, checks the update instructions and reloads to confirm that the badge cleared. The address test starts `/` and `/en/` offline and updates both from the previous release. Commit the notes and package version with the changes they describe.
4. For the [iPad preview](https://hafenkrone-next.heer.family/), run `mise run deploy-next` from the checked `next` revision. It uses a separate Worker, database, accounts and saves. Run `mise run deployment-check https://hafenkrone-next.heer.family/`.
5. For production, set [`COUNTER_SERVICE`](#daily-website-totals) and run `mise run deploy` to apply database migrations and deploy the Worker and game. If the schema is current, `mise run deploy-site` skips migrations. Then run `mise run deployment-check https://hafenkrone.heer.family/`. On an admitted device, return to the start menu and confirm the installed version under **Was ist neu?**.

## Daily website totals

Only [the production game](https://hafenkrone.heer.family/) sends these counts. Read them under **Hafenamt → Überblick**. Each page load can count each action once. Returning to the menu during play does not count as loading a saved game.

| Action | When it counts |
| --- | --- |
| `view` | The page becomes visible, including the invitation screen. |
| `start` | The player begins a fresh game or confirms a restart. |
| `resume` | The player continues a returning town or loads or imports a save. |
| `build` | The player successfully places a building. Moving a house and laying roads do not count. |
| `guide` | The player opens the Quick guide in the game menu. |
| `minutes5` to `minutes60` | Active play in this page load reaches 5, 15, 30 or 60 minutes. Input counts for up to 60 seconds. |
| `step1` to `step5`, `residents50` to `residents200` | The town reaches a Harbour Charter step or a new peak population during this page load. |
| `festival` | A Town Festival took place. It starts by itself when enough homes are served and the stores hold bread and cider. |
| `trade`, `order`, `ship`, `council`, `campaign`, `honor` | The player uses this part of the game. Automatic trades count as trades. |
| `phone`, `portrait`, `landscape`, `desktop`, `webgpu`, `webgl`, `installed`, `language-*` | What the game runs on, sent once play begins. |
| `error` | A script error or lost graphics context during play. |
| `pace-smooth`, `pace-choppy`, `pace-slow` | One of the three, after three minutes with a running island. Slow means fewer than 15 pictures per second. Choppy means fewer than 25, or more than 15% of the time with waits over 50 ms. |
| `later-smooth`, `later-choppy`, `later-slow` | The same for minutes 17 to 20, because towns get heavier. |
| `pace-clock`, `later-clock` | The island clock ran at less than 90% of the chosen speed in that time. |
| `return-day`, `return-week` | The player continues an island from the start screen at least one or seven days after they last played it. A week counts as both. |
| `asked` | The start screen shows the optional question about stopping. |
| `stop-time`, `stop-lost`, `stop-goal`, `stop-slow`, `stop-steps` | The answer to it, at most one. |

Every action except `view` also names a group: `guest`, `captain` for an account or `owner` for the designated admin. The overview leaves the owner out. Versions before 1.4 send no group, so their counts appear as **Ohne Zuordnung**.

The browser sends an empty POST to `/_events/<action>/<group>` without cookies or a referrer. The Worker adds one to that day, action and group in `play_counts`. It also passes the first five action names, without the group, to a private service for website totals. These counts are separate from voluntary playtests and account reports. They contain no player IDs or island data. With only a few accounts, a daily total can still hint at who played, so keep the overview private. [The decision record](decisions/2026-12-28_031737774_count-play-anonymously-guests-apart-from-accounts.md) explains the limits. Offline play, test towns, previews, automated browsers, Do Not Track and Global Privacy Control skip counting. Nothing queues for later.

[The frame rate](src/pace.ts) divides the pictures by the time between consecutive drawn frames of a running, visible island. It leaves out pauses, dialogs, hidden tabs, gaps over five seconds and the first two seconds after an island opens or comes back. The clock speed compares the island's progress with the same uncapped time.

A return needs the time of the last play. The local guest save stores it in `updatedAt`. A captain's save has the server's time, plus the last UTC day played in this browser as `played`. That day stays on the device and disappears with the account's local data. Continuing saves the island at once, so a reload cannot count the same gap twice. A missing time, a time in the future or a gap over a year counts nothing. Loading a named copy, a tab that stayed open and cleared browser data don't count as a return either.

[The question](src/visits.ts) appears on the start screen at the next visit, at least an hour after a game with ten active minutes. It appears at most once in seven days, and never during the introduction, on a test island, offline or with a privacy signal. The browser remembers only that a question is due and when it last asked, under `hafenkrone.question.v1`. Deleting the account clears both. The answer never reaches a playtest recording.

Run `mise exec -- node tools/counters-browser.mjs` after building to exercise the local files with the counter unavailable. It intercepts all requests, pretends that eight days have passed and saves pictures of the question in `.lab/counters`. To check the production configuration without publishing, run these commands from the repository root.

```sh
mise run build
COUNTER_SERVICE=sample-counts mise exec -- node tools/counters.mjs
mise exec -- pnpm exec wrangler deploy --dry-run --config .cloudflare/production.json
```

For a real deployment, set `COUNTER_SERVICE` to the Worker that exposes `HafenkroneMetrics` before running either production task. Both regenerate the ignored configuration so the service binding survives updates. A plain Wrangler deploy uses the configuration without that binding. Keep `deploy-next` on its separate preview configuration. To roll back a website-only change, restore the previous production Worker version.

The [update policy](decisions/2026-12-15_172551317_activate-updates-at-the-start-menu-after-saving-the-island.md) still applies. Keep the player-facing version separate from the archive format, playtest build identifier and service worker cache hash.

## Test the Rust renderer on iPad

Open the [Rust preview](https://hafenkrone-rust.heer.family/) in Safari. The label next to **What’s new?** shows which renderer is drawing the island. The preview has its own Worker, database, accounts and saves. The main game and the 1.1 preview keep their own data.

For a quick test, open the [merchant harbour](https://hafenkrone-rust.heer.family/?island=harbour), [mill district](https://hafenkrone-rust.heer.family/?island=town) or [market rush](https://hafenkrone-rust.heer.family/?island=rush). Tap **1×** to start the clock. Tap **Test island** to switch scenes, restart with WebGL or return to the title. Each visit starts from the same paused island and leaves your saved towns alone. Append `&lang=en` for English.

In the menu, choose **Performance overlay → FPS** for a small counter or **Details** for the [live graph](https://hafenkrone-rust.heer.family/?island=town&perf=details&lang=en). F8 cycles through both views and Off. The graph shows the last 120 drawn frame intervals. Orange marks a gap over 100 ms. The counter keeps those gaps until you switch modes. FPS, frame time and game loop time cover about half a second. P95 covers the graph. Loop time measures main-thread work and excludes the wait for the GPU. The overlay skips idle and background time. Test islands keep your menu choice for this tab. Ordinary islands remember it on this device.

To compare frame pacing, open the [72-second market rush](https://hafenkrone-rust.heer.family/?island=rush&measure=1&lang=en). Keep the iPad in one orientation. The camera turns and zooms three times. Tap **Restart with WebGL** to compare both runs side by side in the same tab. The test stops if you switch tabs, change the window size or lose the graphics device. Results stay on screen until you close them. The test measures browser frame intervals, including work outside the game.

Run `mise run rust-preview` with Rust 1.97.1 (`wasm32-unknown-unknown`) and `wasm-bindgen-cli` 0.2.128. The build compiles [`crates/renderer/`](crates/renderer/) and puts the WebAssembly renderer and sample archives in `.lab/rust-preview/`. Both production and preview builds try WebGPU first. Only the preview includes the sample islands. Add `?engine=webgl` to start with WebGL. Both options use Rust to draw the [same scene](src/render/native/). Only the developer lab and reference tests use Three.js. The browser check exercises touch controls, guest save isolation, WebGL fallback and loss of a running WebGPU device.

```sh
mise exec -- node tools/renderer/check-preview.mjs
mise exec -- node tools/renderer/tablet.mjs
mise run deploy-rust
mise run deployment-check https://hafenkrone-rust.heer.family/
mise exec -- node tools/renderer/check-preview.mjs https://hafenkrone-rust.heer.family/
```

## Inspect the street models

Run `mise run model-check` to capture six residents in fixed poses and a walk through the market. Compare the images in `.lab/models/` at the same size across revisions. Use the line-up to check faces, clothing and hand positions. Use the street view to judge what players can see while following a resident.

The same command turns the camera around a cargo crate at a quay position. It compares a 48 × 48 patch in the middle of the lid across 24 views. Flat colours and disabled shadows isolate the geometry. If the lid changes colour, check for two surfaces at the same depth before changing the sunlight. The [crate test](src/render/threeModelParts.test.ts) checks the clearance at three sizes.

The second check holds the crate and sun still and pans one pixel at a time. It follows the same strip of ground through 16 frames. A change of more than ten levels in the red channel flags shimmer along the shadow edge. When upgrading Three.js, check that the [sun filter](src/render/threeSunFilter.ts) still uses a fixed sample pattern.

The [quay check](tools/model-scene.mjs) pans past the Kontor at four oblique angles for each shore orientation. At each angle it renders the same view twice with different near clipping distances. This changes depth precision while keeping the deck in place. A top-down view can hide the problem. The original cobbles and coping overlapped by three centimetres at the same height. Keep both on [one surface](src/render/threeQuay.ts) and check that the sampled strip stays visible and stable.

## Measure rendering and check a release

- Run `mise run coast` to capture the harbour by day, at dusk and at night. It checks reflections, paused frames, touch panning, construction and switching islands. It compares 240 ticks with the original sea. See `.lab/coast/` for the pictures and timings. In the lab, add `&sea=classic` to a scenario URL to see the old water. The [1.1 renderer decision](decisions/2026-12-16_142232298_try-rust-webgpu-first-and-keep-webgl-for-recovery.md) explains the WebGPU-first and WebGL fallback architecture.
- Renderer parity, animation, sightline and tablet benchmarks live in [`tools/renderer/`](tools/renderer/). Run `mise run simulation-bench` to compare Rust and TypeScript simulation parity and speed.
- `mise run bench` samples settlement, town and city in normal play, camera rotation, close view, overview, night lighting and stationary pause. For one case group use `mise run bench -- --scenes=city --layout=landscape --frames=180`. Run alone on an idle machine. Compare the same hardware, resolution and browser.
- Add `--slowdown=4` to simulate a slower CPU during each view. Chrome still uses your GPU. The benchmark records the slowdown in `settings.json`. Use the 95th percentile frame interval (`p95Ms`) to spot stalls that average FPS can hide.
- See `.lab/bench/` for graphics settings, raw samples and summaries. Frame intervals come from display callbacks. FPS counts actual game draws. A stationary paused island should submit zero frames. Calls and triangles are WebGL counters per callback. CPU time measures the main loop, including simulation. Heap size is a browser estimate where available. Night changes the light on the same town for comparison.
- `mise run release-check` builds locally and seeds a guest slot from the previous archive version. It simulates two releases. The first waits during play, while a second window is open and when storage is full. The second loads automatically on reconnect at the start menu. The test checks the saved speed and plays the migrated town offline.
- To test the actual upgrade, keep the older build in a separate directory and build the candidate in `dist/`. Run `mise exec -- node tools/release.mjs --previous .lab/previous/dist` with the path to the older build. The same browser profile starts with the old game and its service worker, then reconnects to the candidate. The test also checks that the performance overlay preference survives an offline language switch.
- `mise run deployment-check https://your-host.example/` tests the existing site in a temporary browser profile. It checks the title, worker cache, offline reload and speed controls. It leaves the deployment untouched.
- During the Rust preview rollout on 16 December 2026, a fresh browser briefly received the HTML shell with HTTP 200 for some new scripts and styles. [The offline installer](src/pwa/swTemplate.ts) rejects those responses. If a browser reports the wrong MIME type after deployment, check the response body and content type against the build, then repeat the fresh launch and offline check once the files match. A successful upload alone does not confirm the new version is playable.
- `mise run verify` runs the full project check, driver tests, every scenario, all four layouts and the local release test. Run benchmarks and long balance sweeps separately.

All generated files live under the ignored `.lab/` directory unless you supply a different output path. Delete individual run directories when you no longer need them.

## An evening on the island

Use `?scenario=market&panel=0` in the lab for the first autumn market. It opens at 10 on day eight. Open the clock to pick a stall. The first noon settlement is 120 ticks away. Click the population to read household memories. [Spieltest](SPIELTEST.md) covers the questions for a human player.

The default first-hour run preserves the original economy for comparison. Add `--mode=cozy`, `--mode=classic` or `--mode=challenge` to found new towns. Keep the same seed and player when comparing. The simulation changes its next decision in response to stock and prices. Final cash includes spending.

```sh
mise run first-hour -- --mode=classic --maps=kapland,fjord,campaign-4 --profiles=beginner,aggressive,trader,cautious,decorator,mistakes --minutes=60 --jobs=3
mise run first-hour -- --mode=classic --profiles=garden,trade,study,craft,island --minutes=150 --jobs=3
mise run first-hour -- --mode=classic --profiles=garden --maps=campaign-2 --minutes=150
mise run first-hour -- --mode=classic --profiles=trade --maps=campaign-4 --minutes=150
mise run first-hour -- --mode=classic --profiles=craft --maps=campaign-5 --minutes=150
```

### Balance observations

Kapland, 128 × 128, number 1492. Each cell gives the Taler left after one hour. The starting revision was `e685093`.

| Player | Original | Gemütlich | Klassisch | Herausfordernd |
| --- | ---: | ---: | ---: | ---: |
| Beginner | 46,689 | 45,104 | 26,161 | 18,014 |
| Cautious | 44,925 | 42,883 | 24,479 | 17,218 |
| Aggressive | 139,184 | 22,175 | 645 | 438 |
| Decorator | 84,568 | 32,159 | 11,056 | 998 |
| Trader | 124,946 | 64,507 | 32,725 | 29,188 |
| Mistakes | 55,087 | 49,114 | 26,205 | 18,518 |

- The original aggressive town kept 426 Taler per five-second tax cycle at the end. Its treasury grew by 4,064 per minute in the last twenty minutes with no voyages. In Klassisch the same strategy grew to 1,386 residents, earned 43,110 from operating cycles over the hour and spent most of it. Its late cash growth was 16 per minute. At 125 minutes it held 61,336. The trader made 20 voyages in the first hour and held 100,430 after 125 minutes.
- All 54 one-hour towns on Kapland, the fjord and campaign destination 4 lit the lighthouse. The aggressive fjord town on Herausfordernd held its first festival at minute 61. The other 53 celebrated within an hour. Decorators and aggressive builders on Herausfordernd came close to emptying the treasury. Watch whether people find recovery clear.
- The specialist players earned all five honors across separate Kapland towns. In the first runs the trade player missed short dock stops and stayed at one port. Editing the next trip while sailing solved that. All three trade specialists completed the exchange by 125 minutes. Garden, study, craft and island specialists completed a district by 150 minutes in each mode. A fleet can still accumulate large reserves after construction ends.
- The 100 commissions share ten guild and ten host sequences. The first three regional trials replace the last three host and guild goal pairs with gardens and weaving, overseas alliances, or letters and harvest festivals. The matching players finished destinations 2, 4 and 5 in Klassisch within 150 minutes. The same rules also apply to 12, 34 and 45. Tests check all plans and cargo limits. The other 94 keep their original goals.
- Chrome 158 on an Apple M4 at 1180 × 820, pixel ratio 1, 60 frames per view. The 851-building stress scene held about 60 FPS in normal, moving, close, overview and night views. Normal draws averaged 618 before and 618 after rounding. Overview drew about 898 in both runs. Paused scenes submitted no frames. The desktop browser test supplies extra stock and money to check all nine construction steps and reload the finished town. Use the specialist runs to assess affordability. These short desktop measurements cannot establish sustained speed or battery life on an iPad.

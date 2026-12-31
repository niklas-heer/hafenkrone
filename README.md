# [![Hafenkrone](docs/images/hafenkrone.jpg)](https://hafenkrone.heer.family/?lang=en)

<p align="center">
  <strong>Where a Trading Post stands today, your harbour town shines tomorrow.</strong>
</p>

<p align="center">
  <a href="https://hafenkrone.heer.family/?lang=en"><strong>Play now</strong></a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="HANDBUCH.md">Handbook (DE)</a> ·
  <a href="DEVELOPMENT.md">Developer lab</a>
</p>

Hafenkrone is a peaceful island city-builder. You play straight in your browser on desktop or iPad, in English or German, with no account required.

[![A harbour town at dusk. The lighthouse beam crosses the water. A button says: Watch the video, 56 seconds.](docs/images/video-en.jpg)](https://youtu.be/Ludw1V_wwV4)

The opening and the ending of the video are rendered from the game's models. Everything in between is the real game.

The trader has docked and wants to buy wood. Do you sell the cargo, or keep it for your first windmill? Take your time. The trader will be back.

[![The harbour town of Cape Land with 158 residents. The trader is moored at the quay, and the build menu is open at the bottom.](docs/images/kapland-en.jpg)](docs/images/kapland-en.jpg)

## From market stall to front door

Open the **Island Map** and tap **Explore the Island Routes**. Follow a neighbour to the market after work, then tap their house when the shopping arrives. Under **Today's shopping**, you can see how many meals are in the pantry.

[![The camera follows a shopper passing the market stalls. The bar at the bottom shows their daily round with arrival times.](docs/images/island-routes.jpg)](docs/images/island-routes.jpg)

Tap **Ride along** to switch to a handcart. At a busy crossing, the driver waits for walkers or looks for a detour.

## A walk through your town

Tap an occupied house and choose **Walk along** when someone is out. You might meet postwoman Jette Mohn. She is carrying a letter with no house number.

> “For the house where people love to linger”, it says on this envelope. Nothing else. I thought perhaps it might mean mine.

What would you suggest to Jette? Roses outside the door, or a bench under the village linden?

<p align="center">
  <a href="docs/images/marktplatz.jpg"><img src="docs/images/marktplatz.jpg" width="49%" alt="A fisherman on the dock, a fountain with a golden dolphin, two windmills and a bakery in a cobbled harbour town in autumn"></a>
  <a href="docs/images/leuchtfeuer.jpg"><img src="docs/images/leuchtfeuer.jpg" width="49%" alt="The lighthouse beam sweeps past the Trading Post and a moored sailing ship while lanterns reflect on the bay at night"></a>
  <a href="docs/images/winterhafen.jpg"><img src="docs/images/winterhafen.jpg" width="49%" alt="Snow covers the roofs and the quay while the winter sun sets behind the town hall"></a>
  <a href="docs/images/ausstellung.jpg"><img src="docs/images/ausstellung.jpg" width="49%" alt="A floating festival hall with a green dome lies off the harbour. A greenhouse, a clock tower and a signal station stand on the quays behind it."></a>
</p>

For an evening stroll, open **Menu → Lighting** and switch to **Day and night**. Residents walk home by lantern light while the lighthouse reflects on the water. Open **Music & sound** for eight original songs, played by fiddle, woodwinds, horn, strings, harp and small drums. The hour and the season choose the song. The Harbour Master speaks in English or German.

## Where to begin

- **Tutorial**: Build a Woodcutter, a Fishing Hut, your first house and a rose garden. Afterwards, you can keep building on the same island.
- **New game → Cosy**: Start with generous supplies and 30% lower upkeep, or pick **Classic** or **Challenging** for tighter trade margins.
- **[The Great Harbour Voyage](HANDBUCH.md#die-große-hafenreise)**: Play 100 guild commissions across ten harbours. Sail with The Bakers to Lindenwerder, for example, and build a floating festival hall in five stages.
- **Desktop and iPad, online or offline**: On tablets, hold the one-thumb controls to turn and zoom, or pinch directly on the island. Hafenkrone saves your islands automatically in the browser. Add a passkey-based **Captain's Account** to continue on another device. Once the browser loads the game, you can play offline for up to seven days after your last online check. Both languages and spoken narration work offline.

## How it is built

- **Simulation**: Runs on a seeded clock in [`src/engine/`](src/engine/), accelerated by a Rust/WebAssembly kernel in [`crates/simulation/`](crates/simulation/) for path searches, cart traffic and economic summaries.
- **Island graphics**: Uses a [TypeScript scene](src/render/native/) and a [Rust/wgpu renderer](crates/renderer/) bridged through [`src/render/gpu/`](src/render/gpu/). The game tries WebGPU first and falls back to WebGL 2. The developer lab keeps Three.js for reference comparisons.
- **Daily routes**: A Rust/WebAssembly route planner in [`crates/mobility/`](crates/mobility/) running in a Web Worker for up to 10,000 residents.
- **Audio**: Original songs composed on the device in [`src/audio/`](src/audio/) and played on recorded instruments. Effects and waves are synthesised. The single notes come from two public-domain libraries by Versilian Studios, [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) and the [Versilian Community Sample Library](https://github.com/sgossner/VCSL). The Harbour Master's lines are bundled in English and German.
- **Hosting and sync**: Offline PWA served through Cloudflare Workers Static Assets, with optional D1 and WebAuthn passkey sync in [`worker/`](worker/).

## Run it locally

You need Node.js 24, pnpm and [mise](https://mise.jdx.dev/). For a production build, install the [Rust tools](DEVELOPMENT.md#develop-hafenkrone-on-a-reproducible-island) too.

```sh
mise run setup
mise run dev
```

For a developed town with isolated saves and inspection tools, run `mise run lab` and open `http://127.0.0.1:5187/?scenario=town`.

[Developer lab and benchmarks](DEVELOPMENT.md) · [Handbook (DE)](HANDBUCH.md) · [Playtest guide (DE)](SPIELTEST.md) · [License: all rights reserved](LICENSE)

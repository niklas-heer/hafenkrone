+++
schema_version = 1
id = "01M9ZKQGBAPYE6KD9DZQFET8KJ"
title = "Try Rust WebGPU first and keep WebGL for recovery"
date = "2026-12-16"
status = "proposed"
tags = ["rendering", "simulation"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9YF1HSTXRWN4DTJEHS4FHNG"]
+++
## Proposal

Try Rust WebGPU first when the game starts. Load the WebGL driver if WebGPU is missing, the player selects WebGL or the graphics device fails. Keep the same island, clock and controls through a switch.

The migration branch implements this choice. [The 1.1 decision](2026-12-16_034124154_keep-the-island-on-three-js-webgl-for-1-1.md) still applies to the released game.

## Why keep two paths?

WebGL 2 lets players continue on older devices. Build separate Wasm modules for WebGPU and WebGL 2. Browsers with WebGPU can start without compiling the larger fallback module. Cache both for offline recovery.

Keep one [TypeScript scene](../src/render/native/) for both backends. Compare its geometry with the Three.js reference in development. Reject Three.js imports in every packaged chunk, including the recovery path. This adds scene code we maintain ourselves. The [artwork tests](../tools/engine-lab/native.test.mjs) catch changes to model bounds, triangle counts and surface area.

The simulation can run independently of either renderer. Rust handles route searches, cart conflicts and economic summaries. TypeScript still owns the island clock, the rest of the rules and the save format. A graphics failure must never reset the simulation.

## Before switching the live game

Use [the same market rush](../DEVELOPMENT.md#test-the-rust-renderer-on-ipad) on both renderers on a physical iPad. Check frame pacing, heating, taps after rotation, backgrounding and offline recovery. Compare the district against the TypeScript reference after each change to freight or household shopping. A fast desktop run alone cannot settle the iPad choice.

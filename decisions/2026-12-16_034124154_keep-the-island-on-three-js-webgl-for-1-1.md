+++
schema_version = 1
id = "01M9YF1HSTXRWN4DTJEHS4FHNG"
title = "Keep the island on Three.js WebGL for 1.1"
date = "2026-12-16"
status = "accepted"
tags = ["rendering"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9V6GGKXBP83P7S1VKHADNS7", "01M9Y24W96PFJKCSN0WEVRZQ3G"]
+++
## Decision

Hafenkrone 1.1 uses Three.js with WebGL for the island, including the reflective sea, distant walkers and wind in the trees. The Rust renderer stays in the lab. The existing Rust route planner continues to supply the game with street traffic.

## Why

The [renderer experiments](https://github.com/niklas-heer/hafenkrone/tree/a6da535/tools/engine-lab) showed that WebGL could draw moving reflections and animate 10,000 walkers in a single crowd draw. The Three.js WebGPU port showed no clear improvement in frame pacing. The Rust renderer used less CPU time in the city, but drew simpler traffic and fewer effects. All three reached the display limit in short Chrome tests on an Apple M4.

## Costs and checks

A reflection adds a second view near the coast. [The ocean](../src/render/threeOcean.ts) limits its longest side, reuses the last image between updates and skips the pass at high altitude. It omits small objects such as pedestrians. Check the reflected colours and shader compilation when upgrading Three.js. Release 187 uses an internal display target flag to share the island shaders across both passes.

[Distant walkers](../src/render/threeStreetLife.ts) trade more triangles for smaller uploads. Close views retain detailed figures. The island clock drives both movement and wind so pausing also stops the waves and trees.

Use `mise run coast` to check the harbour and `mise run bench -- --scenes=merchant,rush` to measure both scenes. Revisit the renderer choice when the alternatives draw comparable traffic and effects and sustained testing on a physical iPad shows a benefit.

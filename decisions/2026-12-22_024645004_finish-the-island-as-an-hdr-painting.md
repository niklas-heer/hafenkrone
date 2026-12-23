+++
schema_version = 1
id = "01MADT9SGCRYTDDAZKJVA25D7R"
title = "Finish the island as an HDR painting"
date = "2026-12-22"
status = "accepted"
tags = ["rendering"]
+++

## Decision

The Rust renderer draws the island into half floats, then adds ambient occlusion, bloom and tone mapping in a final pass. It bakes its own ground, rock, foam and leaf textures, and draws waves, grass, leaf cards, lamplight and snow itself. Three.js stays a reference for geometry only, not for the final look.

## Why

The earlier look copied Three.js materials, so water, ground and trees stayed flat. Original procedural textures keep the art ours and add no downloads beyond the renderer.

## Consequences

- Lab screenshots of the Three.js scene no longer match the game. Judge looks in the real game, since the lab also hides faults that only the shipped scene has.
- A frame costs more. On an AMD Phoenix integrated GPU a touch tablet size rose from 8.5 to 10.3 ms and a 1440 by 900 window from 4.6 to about 12 ms. After later savings, release 1.2.0 takes 10.3 ms in a large city at that touch tablet size, against 8.1 ms in 1.1.0. The harbour view takes 11.8 ms against 10.4 ms.
- Dense screens and windows above 2.4 megapixels draw one sample per pixel and smooth edges in the final pass.
- A device that cannot blend half floats draws straight to the canvas and loses the final pass. A physical iPad still has to confirm frame pacing and heat.

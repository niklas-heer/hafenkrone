+++
schema_version = 1
id = "01M9V2EJZ9Q15MA68QY9EMQ1KV"
title = "Decouple deterministic simulation from rendering for Cloudflare PWA"
date = "2026-12-14"
status = "proposed"
tags = ["architecture", "simulation", "pwa"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Context

Hafenkrone is an open-source, peaceful isometric island city-builder intended primarily for browser and iPad Safari (PWA) play, hosted on Cloudflare. Long-running player islands need reliable saves, smooth touch performance on iPad, and safe evolution of game mechanics as more production chains, islands, and visual sprite packs are added.

## Decision

1. **Pure TypeScript deterministic simulation core (`src/engine/`):** Keep all game rules, map generation, production chains, market carts, citizen tiers, internal events, and save serialization strictly decoupled from DOM, Canvas, and Web Audio APIs. Route all randomness through a seeded PRNG so multi-minute simulation runs are reproducible in tests.
2. **HTML5 2D Canvas isometric renderer + lightweight DOM HUD (`src/render/`, `src/ui/`):** Avoid heavy web frameworks for Milestone 1 so the bundle stays small, iPad Safari touch gestures run at 60 fps, and swapping procedural building art for illustrated or pixel-art sprite sheets later only affects `src/render/`.
3. **Static PWA bundle for Cloudflare Workers Static Assets:** Build a self-contained static bundle (`dist/`) deployed via `wrangler.jsonc`, with local IndexedDB/localStorage autosaves and JSON export/import. Optional cloud save sync via Cloudflare D1/KV can be added later without changing the simulation schema.

## Alternatives considered

- **3D WebGL / Three.js engine:** Higher art complexity, heavier iPad battery and GPU load, and harder to match the cozy 2D isometric feel of classic Anno 1602/1701.
- **Full React UI + game loop coupling:** Adds state-sync overhead between 60 fps canvas rendering and virtual DOM updates without clear benefit for a focused HUD.

## Consequences

- `src/engine/` can be verified directly with fast Node-based Vitest unit and deterministic simulation tests.
- Visual art style upgrades (painted, pixel art, or storybook sprites) can swap in cleanly inside `src/render/` without touching gameplay logic or breaking player saves.
- Save compatibility relies on explicit versioned schemas (`SaveStateV1`) inside `src/engine/save.ts`.

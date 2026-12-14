+++
schema_version = 1
id = "01M9V4CEPFN8Y015WF55X9CJYP"
title = "Adopt Style A warm hand-painted isometric sprites and organic terrain"
date = "2026-12-14"
status = "superseded"
tags = ["art", "rendering"]
supersedes = ["01M9V312MV0BVZAHZA9YDA3294"]
superseded_by = ["01M9V6GGKXBP83P7S1VKHADNS7"]
depends_on = []
related_to = []
+++
## Context

In-game testing of the 32-bit pixel-art prototype (Style B) felt too rigid and stair-stepped in practice. Niklas requested moving to **Style A** (warm hand-painted European isometric artwork inspired by late-2000s classics like Anno 1701/1404) with real painted building, tree, cart, and ship sprites over continuous organic island terrain.

## Decision

Adopt **Style A** as Hafenkrone's visual direction, superseding `01M9V312MV0BVZAHZA9YDA3294`:

- Render the island heightfield continuously (`src/render/paintedTerrain.ts`) with smooth curved sandy coves, turquoise shallows, foamy surf, rocky coastal bluffs, and sunlit olive-emerald meadows.
- Ship original hand-painted WebP sprites in `public/sprites/*.webp` (~285 KB total for all 16 Milestone 1 assets), loaded via `src/render/spriteLoader.ts` with soft radial contact shadows and procedural fallback while decoding, and reuse the building thumbnails in the iPad build dock (`src/ui/hud.ts`).

## Consequences

- Much warmer, richer presentation on Retina iPad displays with zero staircase coastline artifacts.
- Total asset footprint stays small (~285 KB WebP + ~26.5 KB gzipped JS) for instant offline PWA loading on Cloudflare Workers Static Assets.
- Future buildings, southern climate islands, and additional ships should match the Style A reference palette, warm sepia ink contours, and upper-left afternoon lighting.

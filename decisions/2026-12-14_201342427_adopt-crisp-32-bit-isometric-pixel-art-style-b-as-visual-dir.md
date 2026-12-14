+++
schema_version = 1
id = "01M9V312MV0BVZAHZA9YDA3294"
title = "Adopt crisp 32-bit isometric pixel art (Style B) as visual direction"
date = "2026-12-14"
status = "superseded"
tags = ["art", "rendering"]
supersedes = []
superseded_by = ["01M9V4CEPFN8Y015WF55X9CJYP"]
depends_on = []
related_to = []
+++
## Context

Three original visual directions were evaluated for Hafenkrone: warm hand-painted isometric (Style A), crisp 32-bit isometric pixel art in the spirit of classic Anno 1602 (Style B), and storybook watercolor-and-ink diorama (Style C). Niklas selected **Style B** for clarity on iPad screens and classic Anno nostalgia.

## Decision

Adopt crisp 32-bit isometric pixel art (`64×32` base isometric diamond tiles, nearest-neighbor scaling via `imageSmoothingEnabled = false`, warm `#36261a` outlines, and a unified sunlit maritime palette) as Hafenkrone's visual direction.

Bake all terrain tiles, trees, buildings, carts, ships, and environmental details into crisp offscreen pixel-art canvases through `src/render/pixelSprites.ts` behind a clean sprite lookup interface, keeping the door open for external Aseprite PNG sprite sheets later without changing rendering or simulation code.

## Consequences

- Every tile and building aligns strictly to the 2:1 isometric pixel grid with zero blurry anti-aliasing or cutout halo artifacts.
- Building silhouettes (Kontor quay, thatched Pioneer cottages, red-tiled half-timbered Settler and Citizen houses, colorful market stalls, sheep paddocks, pine/oak woods, and white-sailed trading ships) remain readable even zoomed out on an iPad screen.
- Bundle size stays tiny and offline-ready while preserving a clean sprite-atlas abstraction for future hand-drawn assets.

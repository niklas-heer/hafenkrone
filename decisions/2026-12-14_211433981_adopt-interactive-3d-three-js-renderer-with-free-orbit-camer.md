+++
schema_version = 1
id = "01M9V6GGKXBP83P7S1VKHADNS7"
title = "Adopt interactive 3D Three.js renderer with free orbit camera and animated workers"
date = "2026-12-14"
status = "accepted"
tags = ["art", "rendering", "camera"]
supersedes = ["01M9V4CEPFN8Y015WF55X9CJYP"]
superseded_by = []
depends_on = []
related_to = []
+++
## Context

Niklas asked to move the camera freely around the island, rotate angles, and zoom down to street level to watch the models and people working up close. A fixed-angle 2D isometric sprite renderer cannot orbit around buildings or maintain crisp detail at street-level close-ups.

## Decision

Upgrade Hafenkrone's live viewport to an interactive 3D Three.js renderer (`src/render/threeRenderer.ts`, `threeModels.ts`, `threeTerrain.ts`, `threeTextures.ts`) while keeping the simulation engine (`src/engine/`) pure TypeScript and retaining the `48x48` multi-tile Anno grid and physical A-to-B carrier system. This supersedes the 2D isometric canvas rendering portion of `01M9V4CEPFN8Y015WF55X9CJYP`:

- Sculpt the island as a continuous `96x96` vertex-colored 3D terrain mesh in `THREE.SRGBColorSpace` surrounded by an animated translucent ocean plane.
- Render all buildings, three housing tiers, construction sites, animated villagers, grazing sheep, harbor cranes, handcart carriers with cargo meshes, sailing cogs, trees, and gulls as stylized 3D models lit by warm sunlit afternoon shadows and procedural painterly textures.
- Support free 360-degree orbit, pan, dynamic pitch-on-zoom down to street level, and touch/desktop controls (1-finger pan, 2-finger pinch zoom and twist orbit, right-drag or Shift+drag orbit/tilt, `WASD`/`Q`/`E`, and HUD camera buttons).
- Keep the existing `public/sprites/*.webp` assets as crisp miniature thumbnails in the iPad build dock (`src/ui/hud.ts`).

## Consequences

- Players can orbit freely and zoom to street level to inspect buildings, carriers, and animated villagers at 60 fps on iPad Safari and desktop browsers.
- The Three.js bundle increases the gzipped JS payload (~170 KB gzipped), which remains lightweight for Cloudflare Workers Static Assets and offline PWA caching.
- `src/engine/` stays completely decoupled from Three.js, so deterministic simulation tests run in Node without WebGL.

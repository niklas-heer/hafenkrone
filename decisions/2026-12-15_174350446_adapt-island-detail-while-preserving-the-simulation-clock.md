+++
schema_version = 1
id = "01M9XCVCDEHABKG9T1X6S3SBAV"
title = "Adapt island detail while preserving the simulation clock"
date = "2026-12-15"
status = "accepted"
tags = ["rendering"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9WRPDCEDFX65BW318HFCP7P"]
+++
## Decision

Keep the simulation, navigation and input running on their usual clocks. Spend less time on distant workshop poses and on rebuilding the shadow map. Reuse the last shadow projection between updates. Refresh it after large camera moves, town edits or a restored drawing surface. Include objects outside the picture when their shadows can reach it.

On high-density displays, reduce the number of pixels drawn for the island after sustained slow frames. Undo a reduction if it fails to improve frame times, then wait before trying again. Restore detail gradually when the frame rate recovers. Keep at least one drawing pixel per CSS pixel on displays that support it. Keep the HUD and touch coordinates at their original scale.

Keep the original road and district buffers when a player edits a building. Exclude the old triangles for the changed districts from both the camera and shadow passes. Draw replacements separately and consolidate the town when a quarter of its original mesh sections have changed.

## Why

The 851-building test city held 60 fps on a desktop. With fourfold CPU slowdown, the same city missed frames during camera rotation. Rendering each moving part separately and redrawing every shadow consumed time that camera motion also needed. A permanent reduction in detail would affect small towns too.

## Consequences

Edits can add draw calls until the next consolidation. Distant workers can move in slightly larger steps. At overview distance walkers keep their contact shadows. Each workshop retains its own model for picking. New moving parts that change the shape of a mesh need their own rendering path. The shared buffers only track rigid transforms.

Check both frame intervals and work per frame. Run `mise run bench -- --scenes=city --slowdown=4` with the same viewport and seed before and after a change. Check touch input during resolution changes on a high-density screen. CPU slowdown leaves the host GPU in place, so an older iPad still needs a device test.

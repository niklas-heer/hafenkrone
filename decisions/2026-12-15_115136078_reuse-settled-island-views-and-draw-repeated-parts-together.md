+++
schema_version = 1
id = "01M9WRPDCEDFX65BW318HFCP7P"
title = "Reuse settled island views and draw repeated parts together"
date = "2026-12-15"
status = "accepted"
tags = ["rendering"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Reuse the last picture while the island clock and camera stand still. Redraw after edits, camera movement, changes to daylight, resize, a restored WebGL context or a return to the page. Keep input, sound and the interface responsive throughout.

Keep a building's original meshes for picking and posing. Draw repeated parts together and submit only the parts that can appear in the picture or cast shadows into it. Update visible poses once before copying them into shared buffers. Keep the simulation and pedestrian routes running independently of the camera.

## Why

A town with several hundred buildings spent much of each frame walking the same branches of the scene twice. Even a paused island submitted thousands of draw calls a frame. Grouping repeated parts lets each sheep keep its own stride and each worker keep a distinct task. A player can still tap the roof of a specific house.

## Consequences

When a new tool changes the scene during pause, it must invalidate the picture. When a new animated model joins a shared batch, it must keep its own picking targets and release any private GPU resources. Check visibility at street level, at normal zoom and in overview. Include shadows cast from outside the frame.

Measure moving scenes with the same save, camera, resolution and graphics settings. Report idle drawing separately. Desktop throughput does not predict the frame rate on a particular iPad.

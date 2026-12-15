+++
schema_version = 1
id = "01M9XSYD8JRNCPN1FDYQSZQYE2"
title = "Reduce building detail at overview zoom"
date = "2026-12-15"
status = "accepted"
tags = ["rendering"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9XCVCDEHABKG9T1X6S3SBAV"]
+++
## Decision

Hide small fittings and their shadows when the camera reaches an overview distance of 48. Restore them at 44 so a slight pinch reversal keeps the view steady. Skip drawing and posing yard residents at completed houses unless the house is on fire. Keep street traffic, workshop animation and the simulation running as before.

Keep the full building model for selection. Place the indices for small parts at the end of each district mesh. The camera and shadow passes can then skip them without rebuilding the town on zoom.

## Context

The 851-building city spends time drawing details that are hard to see from above. Rebuilding the districts on every zoom transition took 71 to 105 ms in a desktop prototype. Keeping the same buffers avoids that rebuild.

In the city benchmark, the overview went from 1,068,626 to 851,180 triangles per frame. Both runs held 60 FPS. Chrome 158 ran on an M4 Mac at 1180 × 820 with fourfold CPU slowdown. Each run sampled 180 frames with seed 1492. These results leave sustained performance on a physical iPad open.

## Consequences

The renderer keeps all the vertices in memory. Small details can appear together when the camera crosses a threshold. Check both zoom directions after changing the camera or the cutoff radius of 0.145 world units. Test a town edit at overview distance and check the restored details and shadows up close.

Repeat the comparison with `mise run bench -- --scenes=city --layout=landscape --frames=180 --slowdown=4`.

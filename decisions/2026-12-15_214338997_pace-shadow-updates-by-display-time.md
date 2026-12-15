+++
schema_version = 1
id = "01M9XTJFQNS84A52RQXJ0GXQFS"
title = "Pace shadow updates by display time"
date = "2026-12-15"
status = "accepted"
tags = ["rendering"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9XCVCDEHABKG9T1X6S3SBAV", "01M9XSYD8JRNCPN1FDYQSZQYE2"]
+++
## Decision

Use elapsed display time to schedule shadow updates. Keep the simulation and animation on island time. When the game pauses, refresh the shadow map if the last pose has changed. Reuse it for small camera movements. Compare movement with the camera at the last shadow update so short gestures add up.

Refresh sooner after a large camera or lighting change, a town edit or a restored drawing surface. Refresh when planning mode changes tree size. Keep tracking carts outside the picture. Draw them only if the camera can see them or their shadows can reach the view.

## Why

At 3× speed the island clock advanced fast enough to trigger a shadow redraw on every frame at normal zoom. Pausing also forced a fresh shadow map on every camera move. Off-screen carts inside the light's view could add work even when their shadows fell outside the picture.

I rotated the camera through the 851-building city twice per setting. Each 120-frame run at 3× speed needed 41 shadow updates instead of 120. The paused overview needed 60. Chrome 158 ran on an M4 Mac with fourfold CPU slowdown. The camera turned 0.012 radians per frame. The comparison used seed 1492 and a 2077 × 1443 drawing buffer. These counts depend on the camera path and frame rate.

## Consequences

At higher game speeds moving objects can travel farther between shadow updates. Check carts and moving shadows at dusk after changing the intervals. Test both sides of the screen and switch planning mode while paused. A physical iPad still needs a sustained test.

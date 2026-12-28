+++
schema_version = 1
id = "01MAXGMMYCY35VPV9NBH81C12D"
title = "Judge slow devices by their real frame times"
date = "2026-12-28"
status = "accepted"
tags = ["rendering"]
related_to = ["01M9XCVCDEHABKG9T1X6S3SBAV", "01M9XTJFQNS84A52RQXJ0GXQFS"]
+++
## Decision

Measure slow frames in full. The island clock counts up to 500 ms per frame, the camera 100 ms, and the detail control the whole frame. Longer gaps, hidden tabs, pauses and dialogs add no time. When the speed changes during a frame, the slower speed counts.

Reduce detail in five steps, judged in windows of about two seconds. Effects go first, then the size of the drawn scene. The scene keeps at least 0.64 pixels per CSS pixel, and the renderer enlarges it into a canvas with at least one. This replaces the limit of one drawn pixel per CSS pixel in the earlier record.

Pace reduced shadows by display time, and refresh them once on pause.

## Why

The old loop cut every frame to 100 ms. Below 10 pictures a second the island lost game time, and the detail control saw the same 100 ms before and after each reduction. It concluded that less detail did not help and restored it. In a throttled test at 3.3 pictures a second the clock ran at 1.3 instead of 4 ticks per second.

The earlier limit was no longer met in practice. With two steps, a 1180 by 820 screen at double density already dropped to 0.77.

## Consequences

- A tablet at 6 frames a second reaches the lowest level it needs within about ten seconds.
- At the lowest levels the island looks softer. Text and controls stay sharp.
- A display held at 30 Hz or slowed from 120 to 60 Hz regains detail in steps over a few minutes.
- One very expensive tick can still exceed the 40 ms budget, which is only checked between ticks.
- Nobody has measured this on a physical iPad yet.

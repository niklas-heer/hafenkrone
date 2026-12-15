+++
schema_version = 1
id = "01M9WW0B57SYMXCCRSVSFEJ8V1"
title = "Share player archives across isolated game development tools"
date = "2026-12-15"
status = "accepted"
tags = ["tooling"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Use the player archive as the boundary between the scenario generator, Playwright, balance runs and manual debugging. Attach an optional `lab` field for the camera, selected building, tutorial, daylight preference and recent lab commands. Reopen snapshots paused. Run the same seeded engine in Node and in a browser worker. Label injected faults and synthetic workloads separately.

Only the Vite development server in lab mode loads the controls and exposes the probe. It runs with an in-memory guest profile, a separate database for named saves and no account access.

## Context

The rendering test already staged a large city. The island dreams tool already played a seed through five honors. Keeping separate fixture builders for each browser workflow would let tests drift from the game. Checking in large serialized islands would also make it hard to see how a town earned its milestones.

## Consequences

Fixtures exercise save migrations and can move between tools without a second game format. Old snapshots remain useful when the simulation changes. Regenerating a town can produce a different outcome after balance changes, so comparisons retain the configuration, trace and final digest. Capturing a snapshot costs one archive encode. Reloading it resets transient animations and the recent stock graph.

Vitest checks deterministic results, resource budgets and reuse of cached geometry. Wall time varies with concurrent builds and GPU scheduling. Measure it separately in the browser alongside draw calls, scene settings and the device. A paused game can receive display callbacks without drawing a frame.

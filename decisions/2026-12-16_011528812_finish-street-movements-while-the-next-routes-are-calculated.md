+++
schema_version = 1
id = "01M9Y6PBNC8AG1B9S2A1RGM671"
title = "Finish street movements while the next routes are calculated"
date = "2026-12-16"
status = "accepted"
tags = ["rendering", "simulation"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9Y24W96PFJKCSN0WEVRZQ3G"]
+++
## Decision

The simulation waits for a matching street plan before it spends the next tick. The renderer keeps drawing the walk and cart trip that the previous tick started. If the worker takes more than half a tick, movement gradually slows as it approaches the end of the step.

After a change in the simulation, apply the worker's answer at the next tick boundary. Replacing the plan in the middle of a step would discard the carts' current movements. A player pause or open dialog still holds the exact frame.

## Why

In the lab replay, the twelfth resident triggers a new street plan and a harbour announcement at tick 224. The next tax cycle awards the village achievement at tick 240. Setting game speed to zero while the worker ran froze the whole scene. Audio continued independently.

In desktop Chrome, adding 150 ms to the worker response reproduced ten missed draws. With this change, the renderer drew all ten frames during the wait. This test isolates the effect of waiting for routes. It does not measure typical worker latency on an iPad.

## Consequences

Long waits can slow the game. The simulation never catches up by charging purchases against an outdated plan. At high speed, a second tick in the same frame can wait for the worker instead of running the planner on the main thread.

Run `mise run browser` to replay the announcement. The test holds the route request across several frames at triple speed, checks that the economy waits, pauses the game and releases the worker. The street clock tests compare the next tick's goods and household records with a synchronous replay.

+++
schema_version = 1
id = "01M9VFKQC9VGZEE19R3409787B"
title = "Turn buildings independently of their street and quay"
date = "2026-12-14"
status = "accepted"
tags = ["building", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9VC072V4K787YMWFVRNVZKB"]
+++
## Decision

Let players turn any building in quarter turns, both before placement and after construction starts. Turning costs nothing. Keep roads aligned with their neighbours and keep piers, boats and the lighthouse on the water.

## Context

Players want to line up workshops and public buildings with streets just as they can with houses. Turning an entire harbour scene would put boats ashore.

## Consequences

The preview and inspector show the same direction. A manual turn overrides automatic street or coast alignment until the player resets it. Turning leaves the footprint, delivery routes and production unchanged.

Older clients discard manual directions on buildings other than houses. Archive version 4 keeps their writes separate on the device and blocks cloud downgrades. The island save format stays at version 3.

+++
schema_version = 1
id = "01M9V78QGVAE2H8GVV0V5ZQPAA"
title = "Rebuild automatically after a fire"
date = "2026-12-14"
status = "accepted"
tags = ["simulation", "incidents"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Give the first households time to settle. Random incidents can start once the town has at least four completed homes and 60 residents. A burning building that receives no help goes into reconstruction automatically. Its location, inventory and residents survive.

## Context

The original fire timer destroyed buildings after 35 seconds at normal speed. At triple speed a player had less than 12 seconds to notice the fire, find it and arrange help. Losing a workshop could interrupt an entire production chain.

The aim is to let people enjoy watching the town as well as running it. Extending the timer alone would still punish players for looking away.

## Consequences

The fire station and bucket brigade reduce downtime. Ignoring a fire costs production or tax income while the building burns and recovers. The game reuses construction progress for repairs, so existing carriers can help rebuild. The player can still choose to demolish the building.

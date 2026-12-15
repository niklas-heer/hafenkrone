+++
schema_version = 1
id = "01M9WNPDCR193Q2TQEDS5H36QK"
title = "Trace shortages through the actual delivery chain"
date = "2026-12-15"
status = "accepted"
tags = ["gameplay", "economy"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Trace a shortage back through loaded carts, finished goods, input buffers and active suppliers. Show the next action at the affected building. Suggest extra capacity only when household demand exceeds what the active chain can supply. Keep the first charter order fixed for a visit and look for a surplus when the ship arrives. Passing up an order costs nothing.

Show measured output, use and warehouse changes separately. Keep the last 240 ticks in a ring buffer per open town, outside the save. Start a fresh measurement on load. The simulation makes all decisions from current state, so reloading halfway through a minute cannot change the next delivery.

## Why

On Kapland 1492 a player following the old card every 15 seconds could build two extra sheep farms and two extra weavers. The wool went directly to the loom. An empty warehouse said little about how the loom was doing. The extra buildings used up the wood needed for the tavern. A hard limit on farms would have hurt bigger towns and provinces with poorer pastures.

## Consequences

The chart needs a minute of island time to fill after a reload. Moving goods changes warehouse stock without creating or consuming goods. Show goods outside the warehouse and let a player visit the workshop and see its active route. Keep the first-hour comparison reproducible with `tools/first-hour.mjs`.

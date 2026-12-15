+++
schema_version = 1
id = "01M9WNPDDK9CKYG9TR27D7G7TZ"
title = "Keep memories and voluntary endowments on each island"
date = "2026-12-15"
status = "accepted"
tags = ["gameplay", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Record the tick and building of each first event on the island where it happened. The chronicle retains the date after demolition. The renderer plays new events once, after any open dialog closes. Opening a save does not replay the town's history.

After the beacon lights, count progress toward five ambitions together. Tracking an ambition changes the advice card only. Recheck the conditions and price on confirmation. Deduct Taler once and remember the grant on that island. Store these fields with the town in archive version 8. Older archives load without invented dates. The existing version guard prevents a legacy client from writing over a town with these records.

## Why

The lighthouse used to stop play with a celebration just when a town had enough trade and industry to take a new direction. A forced choice of profession would make it harder for a player to stay on a favorite island.

## Consequences

A town can earn every honor. Moving or replacing a building keeps the benefit and moves its emblem to an appropriate surviving building. A new island starts its own history. Profile medals and campaign seals still have their original scope.

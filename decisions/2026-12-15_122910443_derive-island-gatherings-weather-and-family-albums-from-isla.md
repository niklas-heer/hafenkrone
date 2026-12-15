+++
schema_version = 1
id = "01M9WTV6XBYE6TMXKBGXEH43EC"
title = "Derive island gatherings, weather and family albums from island time"
date = "2026-12-15"
status = "accepted"
tags = ["gameplay"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Use the island clock for the weekly market, seasonal gatherings, showers and family albums. Hold the market every seven island days, starting on the first morning. Each season has one gathering on its second afternoon or evening. A market and a gathering can share a day because their hours differ.

Derive the weather from the island seed and day with a separate random stream. Derive each household’s album from the time its letter was opened. Add the first entry after a full day and the next three at intervals of one island year.

## Context

An island year lasts twelve days. A seven-day market moves through all four seasons. The calendar gives players a way to find these scenes without a new alert. The letters already store the date and follow each family when it moves.

## Consequences

Pausing freezes a procession or a shower. Reloading restores the occasion and the family’s story without adding fields to the save. Residents can choose different errands, but weather and gatherings leave production, trade and the simulation random stream alone. The calendar remains useful with fixed daylight.

The renderer looks for nearby walkable ground and skips scenery when space runs out. These scenes use shared mesh instances and the existing pools of lamplight. Their positions can change when the player builds over a path.

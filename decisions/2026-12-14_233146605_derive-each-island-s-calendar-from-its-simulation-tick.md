+++
schema_version = 1
id = "01M9VEBR9DB4Q8A2FJP0BPWBNH"
title = "Derive each island’s calendar from its simulation tick"
date = "2026-12-14"
status = "accepted"
tags = ["simulation", "rendering"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Each island keeps its own calendar, called Hafenzeit. Derive it from the simulation tick stored in the save. An island starts at 09:00 on the first spring day of Year 1. One tick advances the clock by a minute. A year has twelve named days, three per season. Midnight starts the next day.

Use the same clock for all island animations. Add the unspent fraction of the current tick to the elapsed simulation time. Apply the speed multiplier only when accumulating time. Keep that fraction during pauses and while a dialog is open, so a cart stops exactly where it is. Camera controls, menu transitions and audio playback use real time. A short sound marks each speed change the player makes.

## Context

A player can pause, speed up the game, revisit another island, or open a saved town on a different device. Using the device clock would change the light and date during a break. Saving a second clock would require migrating existing towns and keeping the two counters in sync.

## Consequences

At normal speed a full day takes six minutes and a full year takes 72 minutes. The first spring morning starts partway through the day. Existing saves inherit the date of their last simulation tick. Changing the calendar scale later would change historical dates in the chronicle.

The clock on the Kontor, the almanac, the lighting and the harbor sounds use the same island time. A local display setting lets the player keep the island bright at night. The calendar continues to advance. The seasons set the market days at overseas ports. They leave local harvests and building times unchanged.

Meadows and tree crowns follow the island calendar even in fixed daylight. Each colour change starts from the original painted colours so a tree looks the same each spring. This costs a copy of the colour buffers while the island is visible. The renderer updates them at most 256 times per season.

+++
schema_version = 1
id = "01M9WPXZEDZ98MRW9VXEFRZ4J4"
title = "Keep neighbors and their letters with the island when homes change"
date = "2026-12-15"
status = "accepted"
tags = ["gameplay", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9WNPDDK9CKYG9TR27D7G7TZ", "01M9VQ56JRJ6BTHDKY8Y1NHW9X"]
+++
## Decision

Give the first six occupied homes on each island a named neighbor. Store the home ID, the chosen reply and the tick when the player opened the letter. Keep each resident and both replies at stable indices. When a house disappears, preserve the letter and assign the resident to the next available home. Moving or improving a house keeps its ID.

Use the same characters in the album and on walks. After two friends finish their stories, let them visit each other. The arrival of a letter depends on the state of the town. The player can change the reply until opening it. Neither replying nor reading spends goods or changes the economy.

## Why

The street scene has a limited number of walkers. Who goes outside changes with the time of day, and the renderer can rebuild the crowd after loading. Tying a story to a walker slot would transfer a letter to a stranger. Tying it to a plot would lose the family's history during a move.

## Consequences

Archive version 9 protects letters from writes by older clients. Existing towns can meet the cast without restarting. The simulation owns the home assignments. The renderer owns the clothes, routes and gestures. Only an outdoor walker can be followed. Tests cover all twelve endings, visits to a garden and a friend, older archives and rehousing.

## Street encounters

Two walkers can stop together on a clear stretch of street or meet at a destination. They face each other, take turns speaking and leave room for carts. Use island time for both gestures and the two lines of dialogue. Only show the exchange during a walk. A character can refer to a shared letter only after the player has read both friends' letters.

Keep the encounter in the street scene. A load can end a passing conversation, but it preserves the friendship and the town. Watching, pausing or skipping an encounter must never affect deliveries, the economy or the simulation's random stream.

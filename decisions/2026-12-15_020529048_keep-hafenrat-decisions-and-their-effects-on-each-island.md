+++
schema_version = 1
id = "01M9VQ56JRJ6BTHDKY8Y1NHW9X"
title = "Keep Hafenrat decisions and their effects on each island"
date = "2026-12-15"
status = "accepted"
tags = ["gameplay", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

The three neighbors bring eleven decisions to each island. A new town can choose a garden immediately. Later proposals depend on the town's buildings, people, production and voyages. The player can leave a proposal open indefinitely. Show its price and lasting effect before the player confirms.

Store the option and island tick for each completed chapter. Derive dialogue, bonuses and the three waterfront landmarks from that history. Charge the cost once on confirmation. Keep camera tours and the chart outside the simulation.

## Why

Starting another commission should give the player a fresh decision even on familiar terrain. A garden can raise satisfaction immediately or increase harvests when the first farms open. Separate histories allow two islands to specialize differently. They also let an older town start the stories without losing progress.

## Consequences

Archive version 6 protects choices from older clients. Keep the chapter and option order stable when adding stories. A reload restores the recorded decisions without charging for them again. Changing an effect changes the benefit on every island that already chose it. Only the current island receives that benefit.

A mill can consume grain before a cart takes it to storage. When a commission needs that grain, a docked trader can deliver directly to the exhibition. The player approves the amount and price. The trade uses the trader's stock and the town's gold, leaving the town's own grain for the mill.

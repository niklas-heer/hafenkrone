+++
schema_version = 1
id = "01M9WX7NR7S2QAQG0MVQWRVSBJ"
title = "Keep founding economics and regional contracts with each town"
date = "2026-12-15"
status = "accepted"
tags = ["gameplay", "economy"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9WNQJXBER64BJ95009SKVP8"]
+++
## Decision

Store the economic rules with each town when the player founds it. A missing mode keeps the original resources, operating costs, household share, port prices and exhibition contracts. Restarting an island keeps its rules. New destinations inherit the current mode, defaulting to Klassisch on departure from an older town.

In new towns, deduct upkeep before sharing the operating surplus with households. Keep a growing, progressively smaller marginal return for the treasury. Let merchants keep the full export proceeds and pay more for goods the destination wants, subject to the existing resale cap.

## Context

On Kapland 1492 an expanding town with no fleet accumulated 139,184 Taler in an hour. Its last twenty minutes added 4,064 per minute after spending. Increasing maintenance alone would hit small workshops first. A hard ceiling on income made it hard to recover the cost of expanding. A gradual curve leaves room to grow and makes a working fleet valuable.

## Consequences

The save reader must preserve the absence of a mode. The same seed can have different contracts, so the campaign preview, settlement and validation of partially delivered cargo must all use the town's rules. The archive version guard protects the new fields from older clients. Keep the original curve available for replay. Test income and final cash separately because an expanding town reinvests much of its income.

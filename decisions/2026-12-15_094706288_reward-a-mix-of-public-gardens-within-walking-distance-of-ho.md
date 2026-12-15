+++
schema_version = 1
id = "01M9WHJENG9MZ58ZX19P8J8YVY"
title = "Reward a mix of public gardens within walking distance of homes"
date = "2026-12-15"
status = "accepted"
tags = ["simulation", "progression", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9VC072V4K787YMWFVRNVZKB", "01M9V9HJJJ297JJFKQ1W2BKV6J"]
+++
## Decision

Give each finished home two satisfaction points for each nearby kind of public garden. Count a rose garden, linden or fountain once per kind within five tiles, measured between plot centres. All three together add another three points, for nine in total. The Gartenstadt medal rewards four homes with all three at the same time.

## Context

A small space between houses should give the player a useful choice. Paying a bonus for every plot would favour rows of the cheapest plant. Rewarding variety gives a reason to save room for a fountain or share one between streets. Gardens cost materials up front and have no upkeep. The lighthouse and campaign remain playable without them.

## Consequences

The planner ranks plots by how much they improve the neighbourhood. Flower markers identify the homes that gain a new kind before the player pays. The inspector, simulation and medal use the same coverage rule. Moving a home or removing a park can lower satisfaction. Players keep medals they already earned.

Recompute coverage from buildings when loading a town. Archive version 7 keeps gardens and the new medal in a separate device slot. The cloud rejects a downgrade because an older client would silently drop both.

+++
schema_version = 1
id = "01M9VC072V4K787YMWFVRNVZKB"
title = "Let each island earn discoveries and reward continuous streets"
date = "2026-12-14"
status = "accepted"
tags = ["progression", "simulation", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9VAW5E6AEW5TZF7TMJPJSKT", "01M9V9HJJJ297JJFKQ1W2BKV6J"]
+++
## Decision

Keep discoveries on the island that earned them. Award one point for each milestone recorded in the town's lifetime statistics. The player chooses which branch to develop and spends one point and gold per discovery. Each branch has three steps. Only the school, library and observatory require discoveries. The previous building in that branch must operate before the next discovery.

Connect a home to an active market or Kontor by continuous streets to earn a satisfaction bonus. The full bonus requires a paved route all the way to a depot. A house faces a neighbouring street automatically unless the player turns it. Moving a house preserves its identity and residents.

## Context

Returning towns may have little space around the harbour. Players need ways to improve a working neighbourhood while preserving their existing supply chains and housing tiers. Larger islands also make road planning and access to services more important.

## Consequences

Existing towns earn credit for the milestones they have already reached. Old streets count as dirt roads. Moving houses and paving streets invalidate cached cart routes. Cart travel across open ground remains possible.

Keep the five named islands and one free island. The free island's chart number, size and coastline determine a reproducible seed. Store the generated tiles in the save so future generator changes leave towns intact. Write archive version 3 to its own device slot. Reject cloud writes that would downgrade the stored archive. Older clients discard building types they do not recognise.

### Connection previews (2026-12-15)

The street map and the simulation use the same test for an unbroken road to a working market or Kontor. Gaps affect the housing bonus, but a cart may still reach the building across open land.

When a player asks for a connection, search all working depots together. Favor reuse to keep the price down, with a small cost for detours and turns. Keep the existing preference for straight streets when the player picks both endpoints. These two searches can choose different streets. Recheck the quoted route with its original weights and verify that the depot still works before taking payment.

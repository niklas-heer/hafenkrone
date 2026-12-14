+++
schema_version = 1
id = "01M9VAW5E6AEW5TZF7TMJPJSKT"
title = "Keep the workshop economy optional beyond the lighthouse"
date = "2026-12-14"
status = "accepted"
tags = ["simulation", "progression", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9V78QG5NBAAP4JVTF64Q2J3"]
+++
## Decision

Keep the five Hafenbuch goals and their rewards unchanged. Offer the new workshops from the first day. After the lighthouse, the guide follows local toolmaking, bread, cider, a tavern and a guildhall. Families can advance through all three housing tiers without these goods.

Houses in reach of a tavern or guildhall pay a bonus for each of bread and cider in stock. Count a house once for festival attendance even when both services reach it. Spend festival supplies after regular consumption, so residents eat first.

## Context

A returning player may have a thriving town with no room for an orchard. Making new goods mandatory would turn the first minutes after an update into a shortage. The optional bonus gives players a reason to expand and leaves their old tax base intact.

## Consequences

Version 3 islands still load. Missing goods and production counters start at zero. Write new voyages with archive version 2. Read version 1 from an older device or file, then save to a separate version 2 slot. An older client drops buildings it does not recognize. Reject cloud writes that would replace a version 2 archive with version 1, even if the client submits the current revision.

Keep the distinction between current stock and lifetime production when awarding medals. Test the original route to the lighthouse. On each new island, follow the suggested building sites through the first festival.

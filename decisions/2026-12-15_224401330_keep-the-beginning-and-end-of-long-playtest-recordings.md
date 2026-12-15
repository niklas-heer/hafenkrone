+++
schema_version = 1
id = "01M9XY115JS65VFGZMZZ9EEAJT"
title = "Keep the beginning and end of long playtest recordings"
date = "2026-12-15"
status = "accepted"
tags = ["accounts", "tooling"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9X4PSFFWXMYQMM31EBBNBMK"]
+++
## Decision

Keep up to 480 nonempty batches per recorded session. Once a session exceeds that limit, retain its first 360 batches and its latest 120. Keep an empty marker at the cut so the report can distinguish missing history from time without input. Session totals still cover all recorded actions.

## Context

The previous rolling limit of 100 batches discarded the opening of a session lasting just over an hour. Raising that limit alone would still lose the first steps in longer sessions. Those steps show how a player learned the controls. The final actions help us investigate where they stopped.

## Consequences

At the usual interval of 15 seconds, 480 batches cover about two hours. Busy sessions can upload more often. Each batch contains up to 80 events. The report builds the middle sections on demand to keep the initial page small.

The session still expires after 28 days and the optional island copy after seven. Withdrawal still removes both. The change cannot restore events the server already discarded.

+++
schema_version = 1
id = "01M9X4PSFFWXMYQMM31EBBNBMK"
title = "Separate voluntary play sessions and island snapshots from daily reports"
date = "2026-12-15"
status = "accepted"
tags = ["accounts", "tooling"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9X0DN7C1YP45P9HZZJHC0FP", "01M9WW0B57SYMXCCRSVSFEJ8V1"]
+++
## Decision

Let guests and captains volunteer for a detailed playtest. Keep this choice separate from feedback and daily summaries. Ask again before sharing a copy of the active island. Bind each choice to one browser and one guest or account profile. Generate a random alias for that participant.

Record gameplay actions, simulation ticks, tile positions, input methods and time in play. Exclude typed text, credentials, screen captures and pointer paths. Check every event against a shared vocabulary. Keep a bounded session history for 28 days and only the latest shared island for seven days. Stop recording immediately on withdrawal. If offline, retry deletion when the browser reconnects.

## Context

Niklas wants to understand how friends learn the controls, where they stop and whether they return. A daily save summary misses failed attempts and time spent in menus. A copy of the active island lets him reproduce a problem even when the player has since moved on.

## Consequences

Use the existing passkey check for each Hafenamt read and export. Open a shared island paused in a temporary tab. Give the developer lab the same single-town archive. The versioned JSON timeline supports local analysis alongside the simulation state. It cannot replay every input from the beginning.

A returning participant means that the same browser profile shared another visit. A rapid reversal can signal an accidental tap. Ask the player what happened before drawing conclusions. Withdrawing deletes the online records for that profile. The player cannot recall files already downloaded by the owner.

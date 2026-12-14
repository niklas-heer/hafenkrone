+++
schema_version = 1
id = "01M9V78QG5NBAAP4JVTF64Q2J3"
title = "Keep Hafenbuch progress with the island and reward each goal once"
date = "2026-12-14"
status = "accepted"
tags = ["simulation", "progression", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Store the number of completed Hafenbuch goals with the island. Advance it in the simulation. Grant each reward once, in the same step that records completion. Keep all building tools available from the start.

For version 3 islands that predate the Hafenbuch, treat missing progress as zero. Check the existing town against the goals when play resumes. Keep the lighthouse on the quay after the fifth goal, even if the town later runs short of supplies.

## Context

The first merchant visit used to displace the only hint about getting started. A list of goals gives new players a way back to that advice. Experienced players can build in any order and keep playing after the lighthouse lights up.

A checklist based only on current stock would lose a milestone as soon as residents consumed the last bolt of cloth. A separate tutorial save would leave returning players without their progress when they moved an island to another device.

## Consequences

The saved count gives the first five goals a fixed order. Inserting a new goal earlier requires a migration. Test older saves, reload after collecting a reward, and check that accepting a merchant order twice cannot pay twice.

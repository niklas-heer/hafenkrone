+++
schema_version = 1
id = "01M9WX7NRYWFDS4KTJY6YRQVWX"
title = "Record household milestones and settle optional market stalls on island time"
date = "2026-12-15"
status = "accepted"
tags = ["gameplay"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9WTV6XBYE6TMXKBGXEH43EC"]
+++
## Decision

Keep the calendar and performances on island time. A player can reserve one weekly stall. The engine attempts one sale at noon on market day, leaving at least twelve units at home. If stock runs short or the market is closed, no money or goods change hands. Remember the most recent result.

Keep a bounded set of dated memories on each of the six existing households. Record what the simulation observed, independent of the camera and crowd animation. A move changes the address and keeps those memories. Public works belong to the town and attach visually to its first working venue of the matching kind. Each paid stage is permanent.

## Context

A calendar can reconstruct a parade from the date. It cannot reconstruct a family's old garden after the player replaces it. Tying a sale or a friendship to a rendered character would make the result depend on the player's camera, frame rate or device.

## Consequences

Market visits remain optional. Existing towns gain no automatic sales or project costs. Players can pursue every project without committing to a single specialization. If a venue disappears, the city keeps the benefit and the decoration returns with the venue. The album records family traditions at simulation checkpoints, so a dated recollection does not prove that two particular animated walkers crossed paths.

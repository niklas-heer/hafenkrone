+++
schema_version = 1
id = "01M9VN7N2N17N0BMCEV9Z5SB7E"
title = "Give the harbor campaign its own town and permanent guild seals"
date = "2026-12-15"
status = "accepted"
tags = ["gameplay", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Give the campaign one town of its own alongside the five Atlas towns and one free island. A new commission replaces only the campaign town, after the player confirms the destination. A player can export the whole archive before leaving. Returning to a saved town resumes its simulation.

Keep one permanent seal for each completed guild and port pairing. Seals unlock a choice of supplies when founding a later campaign town. Grant the gift at creation, so a reload cannot pay it again. The town holds the current stage, deliveries, patron and fleet. Each commission uses a stable ID from 0 to 99 and a reproducible chart. Preserve the order of the guilds, ports and frontier codes.

## Why

The campaign calls for many fresh starts. Reusing the free slot would put a favorite town at risk. Retaining a hundred full towns would exceed the browser and cloud storage budgets. A small permanent journal gives completed journeys a use on the next island.

## Consequences

Archive version 5 stores up to seven towns and their seals. Decode older versions, keep the original terrain and reject cloud writes from older clients over a newer version. Omit building fields only when the loader restores the same value. The cloud archive still has a size limit. Restoring an exported archive replaces the entire journal.

The campaign targets long sessions through trade, local shortages and five construction stages per island. A simulated hour per destination tests the opening and persistence. Measuring campaign length and player enjoyment requires playtests.

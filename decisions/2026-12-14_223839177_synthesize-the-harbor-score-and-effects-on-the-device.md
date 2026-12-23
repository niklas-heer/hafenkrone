+++
schema_version = 1
id = "01M9VBAFJ93FTZ71AEXSC40N1D"
title = "Synthesize the harbor score and effects on the device"
date = "2026-12-14"
status = "superseded"
tags = ["audio", "offline"]
supersedes = []
superseded_by = ["01MAHY3NVEF4VDS21SX2J2PH4C"]
depends_on = []
related_to = []
+++
## Decision

Write the music as original themes and arrangements. Synthesize the instruments and effects locally with Web Audio. Start sound on a player gesture. Prepare samples gradually and reuse them. Schedule notes on the audio clock so a slow frame does not change the tempo.

Give music, effects and narration separate switches and volume sliders. Group waves and gulls with effects so players can listen to the score alone. Save the last audible level for each channel on the device. Master mute silences all three and restores the previous mix when released. Stop playback when the page is hidden.

## Context

The same game runs offline on an iPad and in a desktop browser. Players may leave the harbor open for a long time. A score with variations, pauses and quieter arrangements for small towns gives them room to hear the waves and the workshop effects.

## Consequences

The score adds no separate downloads or licensed recordings. Sample generation costs CPU time after the first interaction. Keep music randomness separate from the simulation. Check pitch, loudness, loop seams and the mute controls when changing the instruments.

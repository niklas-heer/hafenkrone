+++
schema_version = 1
id = "01MAHY3NVEF4VDS21SX2J2PH4C"
title = "Play the harbor score on recorded instruments"
date = "2026-12-23"
status = "accepted"
tags = ["audio", "offline"]
supersedes = ["01M9VBAFJ93FTZ71AEXSC40N1D"]
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Play the score on recorded instruments. Keep every melody and arrangement original and compose each piece on the device, as before. Take the single notes from two public-domain (CC0) libraries by Versilian Studios: [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) and the [Versilian Community Sample Library](https://github.com/sgossner/VCSL). Credit both in the README, although the license does not ask for it.

Ship one MP3 file per instrument with its notes in a row, and a generated table with the position, tuning and loop of each note. `tools/instruments.mjs` builds both from pinned library versions. Load only the instruments that the next piece needs, and release the others.

Synthesize the effects, the short speed cues, the waves and the hall as before. Let the hour and the season choose the song.

The separate switches, volume sliders and mute rules for music, effects and narration stay as they were.

## Context

The new island graphics called for music with the same warmth. The synthesized harp, flute and strings were small and clean, but recordings of real players carry breath, bow noise and vibrato that would take a lot of CPU time to imitate. Whole recorded pieces would need more space and would sound the same each time.

The project asks for original, MIT-compatible sound. CC0 notes meet that rule because they carry no conditions, and the music made from them is ours.

## Consequences

The game downloads about 2.8 MB more. The service worker stores the files, so the music plays offline. A piece keeps up to about 45 MB of decoded sound in memory. The device no longer renders instruments after the first tap, so the island has more CPU time at the start.

When a file cannot be loaded, the waves play alone and the game tries again after a rest. Browsers may shift decoded MP3 audio by a few hundredths of a second. Every file therefore opens with a click at a known time, which the player measures and never plays. Check tuning, loop seams and loudness after changing the instruments.

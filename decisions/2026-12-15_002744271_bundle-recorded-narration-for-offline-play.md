+++
schema_version = 1
id = "01M9VHJ78FWFQP0X5G9R6MN6R6"
title = "Bundle recorded narration for offline play"
date = "2026-12-15"
status = "accepted"
tags = ["audio", "offline"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Ship original German lines as short MP3 files in `public/voice/de`. Each event and variant in `src/i18n/narration.ts` maps to one recording. The initial set uses the Sadaltager synthetic voice from Gemini 3.8 Flash TTS through OpenRouter. Generate recordings during production. Keep provider credentials and generation requests out of the game.

Let the harbor master speak one line at a time. Use elapsed real time to space lines, even at triple game speed. Drop stale announcements. Lower the background mix while a line plays and let the player adjust or silence the voice independently.

## Context

A familiar voice can make an arriving merchant or a first lighthouse memorable. Frequent interruptions wear thin during long sessions. The game must work offline on iPad and desktop without sending player data to a speech provider.

## Consequences

The service worker caches the recordings with the rest of the game. Each language needs its own recordings, and changing a line requires replacing the corresponding clip. Listen for pronunciation and check the mix before publishing. The written game notices remain available if playback fails.

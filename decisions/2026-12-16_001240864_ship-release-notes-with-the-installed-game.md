+++
schema_version = 1
id = "01M9Y33C100T5P0V56NSXH30WD"
title = "Ship release notes with the installed game"
date = "2026-12-16"
status = "accepted"
tags = ["pwa", "releases"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9XBTEJN2SGY1H015WVA3ASV"]
+++
## Decision

Ship the German [release history](../src/i18n/releases.ts) with the game. The first entry gives the version shown to players. The [preparation task](../tools/versions.mjs) copies it to the package manifest. The production build checks that they agree.

## Why

A player who returns after several updates wants to know what changed on this device. A live feed could describe features the installed game has yet to download. A cache hash identifies a particular build but tells the player little about it.

## Consequences

The notes work offline and stay with the running version until the start menu activates an update. The browser remembers which version the player last opened. A different device, or a browser that blocks storage, may show the badge again.

Write an entry for each player-facing release. Keep older entries so the game can highlight missed changes. The worker still uses a content hash for its cache, and the archive keeps its own compatibility number. A new release number alone requires no save migration.

+++
schema_version = 1
id = "01M9XB0PSFW58WX4YF8H2ZTB9T"
title = "Match the iPad launch image to the animated harbor"
date = "2026-12-15"
status = "accepted"
tags = ["pwa", "ipad"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Use the same harbor scene for the iPad launch image and the animated loading screen. Capture the stills from the page with motion disabled. Keep the scene visible until the game draws its first frame or the player needs to act.

## Context

[Apple supports a static launch image](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html) before the page can animate. [WebKit prefers the Apple touch icon](https://webkit.org/blog/13878/) when the page also declares manifest icons. Both used to point to a single SVG. They now use PNGs of the crowned lighthouse.

## Consequences

Run `mise run launch-images` after changing the scene, its text or the [iPad sizes](../src/pwa/ipad.ts). Commit the resulting JPEGs with the change. This keeps browser tooling out of production builds.

The service worker caches the two paintings and the ship for offline play. It skips the device-specific stills to save about 7.6 MiB per install. The [release check](../tools/release.mjs) covers both orientations and reduced motion. Check the Home Screen icon and cold launch on a physical iPad separately.

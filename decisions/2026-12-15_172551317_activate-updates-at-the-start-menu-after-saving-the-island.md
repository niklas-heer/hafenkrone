+++
schema_version = 1
id = "01M9XBTEJN2SGY1H015WVA3ASV"
title = "Activate updates at the start menu after saving the island"
date = "2026-12-15"
status = "accepted"
tags = ["pwa", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = []
+++
## Decision

Hafenkrone checks for updates on launch, reconnect and return to the foreground. During long sessions it checks every 15 minutes while visible and online. Each installation downloads its own release through the browser's [service worker update mechanism](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/update).

The game can activate a waiting release at the start menu after a successful local save. The worker checks for other windows before the save and again before activation. Only the window that requested the change reloads.

## Context

The [normal waiting phase](https://web.dev/articles/service-worker-lifecycle) protects running pages from a change of code and cached assets. A player who keeps the iPad app open can stay on an old build for days. Activating during play risks interrupting a build or mixing releases across windows.

## Consequences

The [client](../src/pwa/register.ts) and [worker](../src/pwa/swTemplate.ts) coordinate the switch. Active islands, temporary trials, open dialogs, sync conflicts and failed saves defer it. Closing every window still lets the browser activate a waiting update. Older clients may need that step once.

The [release test](../tools/release.mjs) simulates reconnects, two windows, a failed save and an automatic reload. It checks that the town remains playable offline. Home Screen icons follow the platform's own refresh policy.

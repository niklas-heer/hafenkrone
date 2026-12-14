+++
schema_version = 1
id = "01M9V9HJJJ297JJFKQ1W2BKV6J"
title = "Keep islands separate and sync the voyage with a passkey"
date = "2026-12-14"
status = "accepted"
tags = ["accounts", "progression", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9V78QG5NBAAP4JVTF64Q2J3"]
+++
## Decision

Let guests play immediately. Keep each town and its Hafenbuch goals on its own island. Share earned medals, lit islands and rank across the five charts and a separate free island. Keep the existing version 3 town format inside a versioned archive. On the first visit, open the browser's old island as a guest town.

Use hafenkrone.heer.family for passkeys. The Worker verifies the origin, the challenge and the player’s passkey before issuing a session. Registration copies the guest archive into the new account. Signing out returns to the guest copy. Keep the private key with the player's passkey provider.

Save each account locally and sync one archive to Cloudflare D1. A write must match the stored revision. If two devices change the same archive, the player chooses which copy to keep. Offer a file export before replacement.

## Context

A player may start on a tablet, continue on a computer and return to the tablet offline. Requiring an account before the first building would get in the way. A single shared town slot would make exploring a new coast destructive.

## Consequences

The family domain must remain available for sign-in. Losing access to the only passkey leaves no email recovery path. An exported archive can still restore the towns. Combining two divergent simulations automatically could duplicate rewards or lose buildings. A conflict therefore requires a choice for the whole archive.

Test the old guest save, all six slots, registration, login, offline reload, stale revisions and deletion. Check the Worker in its own runtime as well as in unit tests.

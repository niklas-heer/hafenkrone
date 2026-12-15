+++
schema_version = 1
id = "01M9X5YJN89E7AB7F5KPGJHYSX"
title = "Keep access open and let the Hafenamt issue single-use invitations"
date = "2026-12-15"
status = "accepted"
tags = ["accounts", "pwa"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9X0DN7C1YP45P9HZZJHC0FP", "01M9X4PSFFWXMYQMM31EBBNBMK"]
+++
## Decision

Keep Hafenkrone open by default. The owner can switch to invitation-only access in the Hafenamt and reopen it without a deployment. Existing captains can always sign in with their passkeys. The owner can prepare invitations before closing access.

Each code works once. The owner chooses a redemption window of one, seven or thirty days. Redeeming a code gives that browser up to thirty days to play as a guest and create one account. The owner can cancel an unused invitation or end guest access. A registered account survives both policy changes and invitation expiry.

## Context

Niklas wants to share the game with friends and family while he learns how people play. He wants to decide when to close access without interrupting existing captains or losing the ability to play offline.

## Consequences

The Worker checks the game entry module and both steps of account creation. Registration consumes the guest grant in the same transaction that creates the account. The link carries the code in its fragment. Opening the link leaves the code intact until the visitor confirms. Only digests of the code and the guest cookie go into D1.

The current client checks access on launch, on return to the foreground and about once a minute during play. A browser can reopen a cached game offline for up to seven days after its last successful check. Older clients need an update. A policy change cannot recall a downloaded copy.

Invitation counts include every issued invitation still in the report. Remove entries 90 days after expiry, revocation or registration. Deleting a linked account also removes its entry. Detailed playtest charts cover volunteers only. Guests can withdraw their playtest at the entrance after they lose access.

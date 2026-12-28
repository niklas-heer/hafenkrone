+++
schema_version = 1
id = "01MAXAEMVEEWAX1PWXDGNZSTEF"
title = "Count play anonymously, guests apart from accounts"
date = "2026-12-28"
status = "accepted"
tags = ["privacy", "playtest"]
related_to = ["01M9X0DN7C1YP45P9HZZJHC0FP", "01M9X4PSFFWXMYQMM31EBBNBMK"]
+++

## Decision

The game counts coarse milestones once per page load for everyone and stores only daily totals by action and group (guest, account, owner) in its own database.

## Why

Voluntary recordings cover very few people and no typical guest. Totals show how long people stay, how far they get and what they use, without following anyone.

## Consequences

- The owner sees guests and accounts side by side in the Hafenamt, with their own games left out.
- Totals cannot show returning visitors, unique people or the order of actions. Those would need an identifier, which the game does not send.
- With very few accounts a total can hint at who played, so only the owner may read it.
- Do Not Track, Global Privacy Control, offline play and test islands stay uncounted. Individual play remains visible only through the voluntary playtest.
- The five original names still reach the private website totals, without the group.

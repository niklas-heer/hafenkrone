+++
schema_version = 1
id = "01M9WKJ38YQJ50TMWKM7201PAG"
title = "Keep named games in the browser alongside the active voyage"
date = "2026-12-15"
status = "accepted"
tags = ["saves", "accounts"]
supersedes = []
superseded_by = []
depends_on = ["01M9V9HJJJ297JJFKQ1W2BKV6J"]
related_to = []
+++
## Decision

Keep one active voyage per guest or account. Keep named copies of entire voyages in IndexedDB, separate for each player in that browser. Every save creates a new copy. Show the harbor behind the start menu and pause the island until the player enters the game.

Keep the last three recovery copies so players can try two other islands and still recover their town. Save the active voyage before loading a copy, restarting an island or beginning a new game. Retire older copies only after the new active voyage is stored. Require confirmation and stop the switch if local storage fails. Carry earned medals, lit islands and campaign seals forward when towns rewind.

## Context

A player may want to try a different street layout or start a favorite island again without giving up a city. The existing automatic save follows the active voyage. A collection of large maps in that archive would consume the browser's localStorage allowance and count against the server's archive limit. IndexedDB keeps copies separate from account sync. The menu can list names and dates without decoding every town.

## Consequences

The passkey account still syncs only the active voyage. A named copy stays in its original browser, including when a guest creates an account. Clearing site data removes those copies. Players can export the active voyage as a file for safekeeping.

The four introductory builds use the normal site survey, costs and simulation. The guide reads existing buildings to find the next lesson. A browser preference remembers the island being taught. The player can leave the guide without discarding the settlement.

+++
schema_version = 1
id = "01M9X0DN7C1YP45P9HZZJHC0FP"
title = "Limit playtest reports to voluntary summaries and isolate test towns"
date = "2026-12-15"
status = "accepted"
tags = ["accounts", "saves", "tooling"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9V9HJJJ297JJFKQ1W2BKV6J", "01M9WW0B57SYMXCCRSVSFEJ8V1"]
+++
## Decision

Bind Hafenamt access to one existing passkey account by its permanent ID. Check that grant on every report and example request. Require a fresh passkey sign-in after 24 hours for these actions. Ordinary play keeps its existing session lifetime.

Show the owner account names, creation dates and last cloud save times. Let each captain send a message and separately opt into daily summaries. Keep one bounded summary of the last synced active island per UTC day for 28 days. Delete the history when sharing stops. A message stays until its author replaces it, removes it or deletes the account.

## Context

Family playtests can reveal where players stall. A captain may want to ask a question without sharing a town's progress. Display names can repeat and saves contain far more detail than the report needs.

## Consequences

The report can suggest patterns. It cannot measure time spent playing or explain why someone left. Review these signals alongside the captain's own words.

Generate test towns at build time and serve their archives through the same account check. Run each in a separate tab with an in-memory profile. The developer lab stays local. A reload discards all changes, so reproducing a test requires the example name and the changes made to it.

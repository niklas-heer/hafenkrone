+++
schema_version = 1
id = "01MAXCXYKD6ZHPVA9GMH39YQ1M"
title = "Count returns and ask why from device-local dates"
date = "2026-12-28"
status = "accepted"
tags = ["privacy", "playtest"]
related_to = ["01MAXAEMVEEWAX1PWXDGNZSTEF"]
+++

## Decision

The game may count returning games and ask one optional question about stopping, as long as only the browser knows the dates and the server receives a coarse daily total.

## Why

Most sessions end by leaving the browser, so a question at that moment goes unseen. Returns and reasons matter more than another feature count, and neither needs an identifier.

## Consequences

- This refines the earlier rule that totals cannot show returning visitors. They now show returning games, still not people.
- The browser keeps the time of the last play, the last question and whether one is due. It never sends them.
- Cleared storage, wrong clocks and people who never come back stay invisible, and the overview says so.
- Answers are fixed choices without free text and never join a playtest recording.
- Privacy signals switch off the counts and the question.

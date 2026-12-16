+++
schema_version = 1
id = "01M9Y430TGTZKJYSEHFBSMKKRA"
title = "Ship complete language packs with each release"
date = "2026-12-16"
status = "accepted"
tags = ["i18n", "audio", "offline"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9VHJ78FWFQP0X5G9R6MN6R6", "01M9Y33C100T5P0V56NSXH30WD"]
+++
## Context

A player can install Hafenkrone on an iPad, go offline and switch between German and English. They need the same island, instructions and spoken alerts in either language. Downloading translations or synthesising speech during play would leave gaps offline.

## Decision

Ship a complete pack for each supported language with every release. Each pack includes the interface, stories, release notes, regional formats and recorded Harbour Master lines. German remains the default. Keep the language preference on the device so two people opening the same island on different devices can read it in their own languages.

The picker saves an active island and reopens the start menu. This lets menus, canvas labels, formatters and the audio queue start in the same language. Keep simulation identifiers and saved game data independent of the language.

## Consequences

The build checks every registered pack against the German catalogue, including release history and clip names. Contributors still need to review phrasing, pronunciation and layout in context. The first offline install downloads every language. English adds about 1.3 MB of speech. Revisit that cost as the number of languages grows.

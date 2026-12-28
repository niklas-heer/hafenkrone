+++
schema_version = 1
id = "01MAXE3BYVKBQXM97N0HY5DZ7X"
title = "Give every language its own address"
date = "2026-12-28"
status = "proposed"
tags = ["i18n", "offline", "discovery"]
+++

## Decision

German stays at `/` and every other language gets an address such as `/en/`, built from the same page with its own text for search engines and link previews. A link decides the language first, then the address, then the language saved on the device. In an installed game the saved language comes before the address.

## Why

Search engines and chat apps read the page before any script runs, so `/?lang=en` could never show them English. Separate about pages would add a second place to maintain.

## Consequences

- English links show an English title, text and picture. The two pages name each other for search engines.
- Players at `/` keep their saved language, and all addresses share the same saves and one service worker.
- Offline, the German page opens every address and the script corrects the language, so the extra pages and pictures stay out of the offline copy.
- Each new language needs its page text, a share picture and a line in the sitemap. The build fails without them.

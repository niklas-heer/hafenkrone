# Hafenkrone — Agent & Contributor Guide

Hafenkrone is a peaceful, German-first isometric island city-builder built with TypeScript, Vite, and HTML5 Canvas for desktop browsers and iPad Safari (PWA), deployable to Cloudflare Workers Static Assets.

## Architecture boundaries

- Keep `src/engine/` pure TypeScript with zero DOM, Canvas, or Web Audio imports. All simulation randomness must flow through the seeded PRNG (`src/engine/rng.ts`) so simulation runs remain deterministic and reproducible.
- Keep all player-facing strings in `src/i18n/` (German first in `de.ts`) so additional locales remain clean to add.
- Keep visual art, names, copy, and sound 100% original (MIT-compatible). Do not copy trademarks, artwork, audio, or text from commercial games.
- Keep `src/ui/` touch-friendly for iPad Safari: tap targets at least 44×44 px, explicit placement confirmation before spending resources, and safe-area inset handling.

## Commands

Tool versions and common tasks live in `mise.toml`:

- `mise run setup` — install dependencies (`pnpm install`)
- `mise run dev` — start local Vite dev server (accessible on LAN via `--host` for iPad testing)
- `mise run typecheck` — strict TypeScript check (`tsc --noEmit`)
- `mise run test` — run Vitest unit and deterministic simulation tests
- `mise run build` — build production bundle into `dist/`
- `mise run check` — run `typecheck`, `test`, and `build`
- `mise run clean` — remove generated output (`dist/`, `.wrangler/`, `coverage/`)

## Decision records

Lasting technical and design decisions live in `decisions/` in [vrdx](https://github.com/niklas-heer/vrdx) format. Install with `brew install niklas-heer/tap/vrdx`, run `vrdx guide` for writing conventions, `vrdx context "<question>"` to consult accepted decisions, and `vrdx validate` after adding or updating records.

# Hafenkrone contributor guide

Hafenkrone is a peaceful, German-first island city-builder for desktop browsers and iPad Safari. Vite builds the TypeScript game. A Rust/wgpu WebAssembly renderer (`crates/renderer/`) draws the island with WebGPU (falling back to WebGL 2), while Three.js remains in the developer lab for reference checks. HTML and CSS provide the HUD and dialogs. Canvas 2D draws charts. The offline PWA ships through Cloudflare Workers Static Assets.

## Start a change

- Read [the developer lab guide](DEVELOPMENT.md). Use `mise run lab` and open `http://127.0.0.1:5187/?scenario=town` for a developed island with isolated saves. Use `mise run scenario` to list fixtures. Keep test hooks inside the development-only lab.
- Use `mise run fast` during edits and `mise run check` before handoff. For UI work run `mise run browser -- --layout=landscape`. Use `mise run verify` for all layouts, scenarios, offline play and upgrades.
- Compare economies with `mise run balance` and graphics with `mise run bench`. Keep wall-clock thresholds out of correctness tests. Use the same seeds and layouts for both sides. Generated evidence lives in the ignored `.lab/` directory.
- `mise run release-check` tests the local build. `mise run deployment-check URL` reads an existing deployment. Neither publishes anything.

## Architecture boundaries

- Keep `src/engine/` pure TypeScript with zero DOM, Canvas, or Web Audio imports. All simulation randomness must flow through the seeded PRNG (`src/engine/rng.ts`) so simulation runs remain deterministic and reproducible.
- Ship player-facing changes in German and English together, including release notes and spoken lines. Edit each registered language folder in `src/i18n/`. Follow [the language guide](DEVELOPMENT.md#add-or-update-a-language) for checks and new languages.
- Keep visual art, names, copy, and sound 100% original. Use third-party material only if its license also allows a closed-source game, such as MIT or CC0, and add it to THIRD-PARTY-NOTICES.md when it asks for a notice. Do not copy trademarks, artwork, audio, or text from commercial games.
- Keep `src/ui/` touch-friendly for iPad Safari: tap targets at least 44×44 px, explicit placement confirmation before spending resources, and safe-area inset handling.

## Commands

Tool versions and common tasks live in `mise.toml`. Run `mise tasks` to list them.

| Task | Purpose |
| --- | --- |
| `mise run setup` | Install dependencies with pnpm |
| `mise run dev` | Start the regular LAN server for iPad testing |
| `mise run typecheck` | Run strict TypeScript checks |
| `mise run test` | Run Vitest and deterministic simulations |
| `mise run build` | Build production assets in `dist/` |
| `mise run check` | Run types, tests and build |
| `mise run clean` | Remove generated build output |

## Decision records

Keep lasting design choices in `decisions/` using [vrdx](https://github.com/niklas-heer/vrdx). Install it with `brew install niklas-heer/tap/vrdx`. Consult accepted records with `vrdx context "<question>"`. Read `vrdx guide` before writing and run `vrdx validate` after changes.

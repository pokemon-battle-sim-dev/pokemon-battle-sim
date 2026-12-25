# Changelog

All notable changes to this project are documented in this file. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.2] - 2026-12-25

Full National Dex (1,025 species), Neon Sticker UI, Battle Tower, Champion Challenge, Daily Mimic Puzzle, Pokémon Pool, PvP Lobby & Team Selector, Online PvE Squad-Size Parity, Gzip Transfer Optimization, and Battle UX polish. This refreshed re-release (originally published 2026-12-22) is built from final `main` `9cf621a`, adds the blue-by-default theme and test-flake fixes below, and ships refreshed [code metrics](./docs/releases/metrics-v1.0.2.md) and showcase images (`653` tracked files, `172,869` total lines, `147,179` effective SLOC; `1,125` Vitest tests across 103 files at that commit).

### Added

- **Champion Challenge & Daily Mimic Puzzle**: unlocked 5 iconic League Champions (`Cynthia`, `Lance`, `Steven Stone`, `Red`, `Leon`) scaled to player squad size/level and playable offline, plus Ditto's 5-clue Daily Mimic Puzzle on the Home dashboard.
- **Battle Tower & PvP Frontend**: added endless Battle Tower progression with CP rewards, Floor-1 team lock (`#tower-setup`), Home progress tracker, floor settlement persistence across reloads, and automatic Battle Summary + History recording; shipped PvP invite-code lobbies with a dedicated left-sidebar entry and visual team picker.
- **Pokémon Pool, Forum & Meta**: added grouped Pokémon Pool management above Team Builder, Tier List Lab (a date-seeded daily themed pool or free build, with drag/tap ranking and export/share), Forum & Meta/Tournaments pages, and a PokemonBuilder-inspired Settings modal.
- **Transfer Speed Optimization**: enabled nginx `gzip` (level 6, `-86.6%` on `catalog.json`) + HTTP/1.1 keepalive, FastAPI `GZipMiddleware`, IndexedDB-first bootstrap skipping redundant `/api/v1/pokedex` downloads, and deferred/throttled `useImagePreload`.
- **Game Modes & Strategy Tools**: added Daily Challenge, Quiz Hub, PokéPuzzle, Champion, Gym Guide, Type Chart, Damage Calculator, Tier List, Library, Journeys, and Strategy Guides.
- **Neon Sticker design system** (`#62`): Tailwind CSS mapped onto semantic CSS variables in `frontend/src/index.css` (colors, type scale, radii, elevation, motion) with `tailwind.config.js`; preflight is disabled so the legacy stylesheets keep working, and the legacy palette variables are remapped onto the new tokens (self-hosted Unbounded/Space Grotesk/JetBrains Mono font faces).
- **Type Chart page** (`#63`): interactive 18×18 attacking × defending matrix (0 / ½ / ×2 / neutral) with row/column highlighting, reachable from the top navigation as the `Types` view; visiting it unlocks the "type master" journey badge.
- **Ditto mascot & boot splash** (`#63`, `#64`): reusable inline-SVG Ditto with `idle`/`happy`/`think`/`celebrate` moods; a ~2-second boot splash shown once per device (click to skip, respects `prefers-reduced-motion`); Ditto also appears in onboarding.
- **First-run onboarding** (`#63`): four-step modal (welcome → play-style interest → starter → summary) shown once per device on the landing page; the chosen starter opens the team builder.
- **Trainer journey badges** (`#65`): four landing-page badges (first steps, type master, battler, trainer) evaluated from on-device facts and rendered in `JourneysCard`; progress is per device in `localStorage`.
- **Server-side trainer accounts** (`#58`): SQLite store (`src/server/account_db.py`) and stdlib HS256 JWT auth (`src/server/auth.py`, PBKDF2-HMAC-SHA256 passwords, 30-day tokens) behind `/api/v1/auth/register`, `/auth/login` and the `/account` CRUD routes for saved Pokémon, saved teams (rename/duplicate/delete) and battle history; accounts, teams and history now survive restarts and sync across devices.
- **Full National Dex data** (`feat/full-pokeapi`): catalog pre-baked from the local PokéAPI at `frontend/public/data/catalog.json` (1,025 species, 937 moves, 18-type chart, ~1.9 MB); backend default species limit raised to `POKEDEX_FULL_LIMIT = 1025`, and stale 151-species disk caches are rejected and rebuilt.
- **Local visual assets for all species**: artwork (`pokemon_webp/`), 96×96 thumbnails and Gen-5 front/back sprites — 4,100 files, ~22.3 MB — generated/synced from the local PokéAPI by the new `scripts/sync_pokemon_assets.py` (resumable, `--only`, `--verify-only`), replacing the Kanto-only `scripts/fetch_battle_sprites.py`.
- **CI image-layer caching** (`#60`): Docker builds now use `docker/build-push-action` with BuildKit caches (GitHub Actions cache for backend/frontend images, registry cache for the monolith); `npm ci` lives in a layer independent of source changes and `cd-verify` restores the warm cache.
- **Test coverage** (`#68`): 33 new account-API boundary tests plus frontend utility tests; the frontend suite had 301 tests at the time of that change (final v1.0.2 tree: 1,125 across 103 files).

### Changed

- **Blue by default** (`#24`): logged-out visitors and newly created accounts now resolve to the blue `midnight` theme, applied by CSS before JavaScript runs. Explicit choices still win, including the purple `dark` theme; all six paired themes remain selectable, and legacy stored IDs migrate (`classic` → `dark`, `ocean` → `midnight`, `meadow` → `solar`). No backend, account or onboarding contract changed.
- **Release documentation**: regenerated architecture/README metrics, `CODE_STATS.md`, `docs/releases/metrics-v1.0.2.md` and the ten showcase screenshots (including dedicated mobile portrait and landscape captures) with reproducible tooling. The showcase pipeline now verifies the cold-start blue theme, waits for artwork, checks portrait and landscape battle geometry, and checks summary layout after viewport changes. README, site and organisation profile facades now share a validated image manifest, and the update flow refreshes the cache-busted org profile through a PR.
- **Pages restyled onto the token system** (`#66`): Team Builder, Pokédex, Battle Arena and Account pages moved to the Tailwind token layer (new surfaces, elevation and motion tokens).
- **`AccountStore` now talks to the server** (`#58`): same interface as before, but persistence swapped from IndexedDB to the `/api/v1/account` HTTP API with a bearer token mirrored in `localStorage` for rehydration.
- **Offline cache refreshed for the full Dex**: Service Worker and image-preload cache bumped from `pbs-offline-v3` to `pbs-offline-v4`; `useBootstrap` ignores an IndexedDB catalog smaller than the bundled snapshot, and landing copy/fallbacks moved from 151 to 1,025 species.
- **Dev launcher defaults to React** (`#57`): `python dev.py` starts PokéAPI + FastAPI + React; Streamlit is opt-in via `--with-streamlit`.

### Fixed

- **Pokédex progressive-reveal E2E flake** (`#23`): the smoke test now waits for the card count and reveal-button geometry to settle, then clicks the still-attached button in the same page task. This avoids racing the IntersectionObserver, which could reveal the final page, intercept the pointer and unmount the button mid-click; the final 1,025-species/tracker and compact-grid assertions are unchanged.
- **Flaky forced-switch Streamlit AppTest** (`#22`): the forced-switch test now calls `at.run(timeout=15)` instead of the 3-second AppTest default; the main-battle test and all assertions are unchanged.
- **Account header overflow** (`#67`) on narrow viewports.
- **Forced monolith re-publish** (`#56`, `#59`, `#61`) now removes the stale release and tag before recreating them, and includes a smoke check.

## [1.0.1] - 2026-12-20

Major platform, AI, UX, and release-factory upgrade (`61,566` effective SLOC across `357` files).

### Added

- **PUCT Move + Switch MCTS Coach** (`frontend/src/battle/engine/mcts.ts`): calibrated sigmoid win-probability curve, deeper `maxDepth = 4` rollouts, and root evaluation of both usable moves and reserve switches (including forced switches).
- **Offline-First Trainer Hub & Progression**: IndexedDB trainer accounts (`accountStore.ts`, `trainerProfile.ts`), GitHub-style header dropdown (`AccountDropdown.tsx`), full-page profile hub (`AccountPage.tsx`) with customizable avatar/banner/bio/titles and RPG points, and `pokemonbuilder.app`-inspired 6-slot saved team deck cards (`SavedTeamDeckCard.tsx`).
- **4-Step Setup Wizard & Squad Vault**: focused wizard (`Mode → AI → Your Team → AI Squad`), dedicated `SquadVaultModal.tsx` with viewport-safe hover detail cards (stats, rating, ability, nature, moves), and `LoadingVisualizer.tsx` pipeline widget.
- **Battle Summary Side MVPs**: independent `YOUR MVP` and `ENEMY MVP` badges and KPI cards (`battleStats.ts`, `BattleSummaryPanel.tsx`).
- **Cross-Engine Parity & Decoupling**: shared `parity_vectors.json` executed by both pytest and Vitest; decoupled `engineTypes.ts` and `engineField.ts` from `battleEngine.ts`.
- **Automated Release Factory**: green-PR auto-merge workflow (`auto-merge.yml`), post-merge `main` CI/Docker dispatch, pre-release effective SLOC reporter (`scripts/code_metrics.py`), and `scripts/release.ps1` / `scripts/test_release_smoke.ps1`.
- **Responsive & Media Audits**: `audit_all_pages.mjs` and `audit_upgraded_ui.mjs` covering Desktop (`1440×900`, `1280×720`) and Mobile (`390×844`).

### Fixed

- Throttled background image preload concurrency (`4/4/4/3`) and added `loading="lazy" decoding="async"` on Pokédex cards to eliminate HTTP/1.1 socket contention.
- Added missing `docker tag "$IMAGE:$TAG" "$IMAGE:latest"` prior to pushing `:latest` in `publish-monolith.yml`.
- Relocated `parity_vectors.json` inside `frontend/` so Docker frontend builds typecheck cleanly while keeping `tests/` excluded from `.dockerignore`.

## [1.0.0] - 2026-12-01

First stable release (`pokemon-battle-sim-stable`).

### Added

- Single-player, turn-based Pokémon battle engine reproducing Generation 1–5
  mechanics (speed order, STAB, 18-type chart, critical hits, Generation 5+
  damage formula).
- Full implementation of all 937 moves with observable effects.
- React + TypeScript frontend and FastAPI backend over a shared battle engine.
- Legacy Streamlit UI.
- Team builder with type-coverage analysis and scoring.
- Bilingual (Chinese/English) UI.
- Theming and unified UI redesign.
- Containerised deployment (`docker-compose.yml`) and a single-image monolith
  build (`deploy/monolith/`).

## [pokemon-data-v1] - 2026-12-15

Data snapshot release pinning the PokéAPI database dump used by the monolith
image, referenced by its SHA-256 checksum in `deploy/monolith/pokemon_data.sha256`.

[Unreleased]: https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/compare/v1.0.2...HEAD
[1.0.2]: https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/v1.0.2
[1.0.1]: https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/v1.0.1
[1.0.0]: https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/v1.0
[pokemon-data-v1]: https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/pokemon-data-v1

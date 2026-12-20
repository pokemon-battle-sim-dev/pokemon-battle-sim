# Changelog

All notable changes to this project are documented in this file. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/compare/v1.0...HEAD
[1.0.0]: https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/v1.0
[pokemon-data-v1]: https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/pokemon-data-v1

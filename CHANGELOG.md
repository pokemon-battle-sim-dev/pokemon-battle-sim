# Changelog

All notable changes to this project are documented in this file. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Rebranded the repository from a course project to a standalone open-source
  project.
- Removed course-specific references from the documentation (`README.md`,
  `ARCHITECTURE.md`).
- Removed the per-file `AI-GENERATED` markers and the `AI_USAGE.md` document.

### Added

- Open-source governance documents: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`,
  `SECURITY.md`, `CHANGELOG.md`, and `THIRD_PARTY_NOTICES.md`.
- Private vulnerability reporting enabled on the repository.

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

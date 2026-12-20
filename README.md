# Pokémon Battle Simulator

**An independent full-stack Pokémon battle simulation platform** — a reusable Python battle engine, a React + TypeScript web interface, and a locally deployed PokéAPI data source.

[![CI](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/ci.yml/badge.svg)](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/ci.yml)
[![Docker & CD Verify](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/docker.yml/badge.svg)](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/docker.yml)
[![GitHub Pages](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/pages.yml/badge.svg)](https://pokemon-battle-sim-dev.github.io/pokemon-battle-sim/)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

The project **began as a two-week course project** and has been continuously engineered into an independent full-stack battle simulation platform — reproducing Generation 1–5+ turn-based mechanics (speed-based turn order, the Generation 5+ damage formula, an 18-type effectiveness chart, status conditions, stat-stage changes, Protect variants, entry hazards, Transform, and weather/terrain/field effects) rather than a simplified approximation. It is built and maintained by **Yichen Wu**.

| | |
|---|---|
| **Portfolio Site** | [GitHub Pages Showcase](https://pokemon-battle-sim-dev.github.io/pokemon-battle-sim/) |
| **Architecture** | [ARCHITECTURE.md](./ARCHITECTURE.md) |
| **Deployment** | [DEPLOYMENT.md](./DEPLOYMENT.md) · [K3s / Helm Demo](./deploy/k8s/README.md) |
| **Testing** | [Simulation Correctness](#simulation-correctness--test-strategy) |
| **Releases** | [Releases page](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases) |

### Portfolio At a Glance

| Dimension | Highlights |
|---|---|
| **Core Engine** | 7 decoupled acyclic Python modules (`battle_constants`, `battle_transform`, `battle_helpers`, `battle_switching`, `battle_status_moves`, `battle_end_of_turn`, `battle`); 937 cataloged moves; non-item single-battle mechanics covered |
| **Browser-First Runtime** | Pure TS local battle engine locked to Python via shared parity vectors (`parity_vectors.json`), seeded PRNG, pre-baked full National Dex catalog (1,025 species · 937 moves · 18-type chart, ~1.9 MB) + IndexedDB cache, 4,100 local visual assets (artwork, thumbnails, front/back sprites; throttled `4/4/4/3` concurrency), and Service Worker (`pbs-offline-v4`) |
| **Tactical AI & Coach** | 5 pre-battle AI tiers (`easy` / `normal` / `hard` / `expert` / `mcts`); upgraded **PUCT Simultaneous-Move MCTS** with calibrated sigmoid win-rate deltas ranking **both Moves and Reserve Switches** (including forced switches) |
| **UX & Trainer Hub** | 4-Step Setup Wizard, **dedicated Squad Vault** with hover stat/moveset cards, **GitHub-style Trainer Hub** (customizable avatar/banner/bio, RPG points & unlockable titles, `pokemonbuilder.app`-inspired 6-slot team decks), unified zero-scroll Desktop + Mobile Arena, **Your MVP + Enemy MVP** summary screen; **Neon Sticker** design-token refresh (Tailwind + CSS variables), interactive 18×18 Type Chart, Ditto boot splash & mascot, first-run onboarding, and trainer journey badges |
| **Quality & Release Factory** | pytest (`734`) + Vitest (`302`) + automated 27-check responsive & image-decode audits + `cd-verify` smoke tests (BuildKit layer-cached images) + **green-PR auto-merge** + **post-merge `main` CI dispatch** + **pre-release effective SLOC tracking** (`scripts/code_metrics.py`) + release-only `publish-monolith.yml` & K3s/Helm charts |

### Origin & Evolution

| Stage | Milestone |
|---|---|
| **Weeks 1–2 (Course Project)** | Single-repo Python + Streamlit prototype wired to a local PokéAPI Docker stack |
| **Full-Stack Refactor** | Extracted pure engine + session layer → FastAPI OpenAPI backend → React + TypeScript SPA with `BattleEvent` playback |
| **Engine & Local Runtime** | Decoupled 3,153-line `battle.py` into 7 acyclic modules; completed non-item single-battle move mechanics; built offline-ready browser runtime with IndexedDB + Service Worker |
| **AI, UX & Cloud-Native** | Added 5-tier AI + MCTS Coach Mode, customizable opponent squads, zero-scroll arena, automated `cd-verify` CI/CD, GitHub Pages showcase, and K3s/Helm demo manifests |
| **v1.0.1 Platform Release** | Added offline-first Trainer Hub & Squad Vault hover cards, 4-step Setup Wizard, sigmoid Move+Switch MCTS Coach, Enemy MVP summary, shared parity vectors, green-PR auto-merge + post-merge `main` CI, and automated pre-release SLOC reporting (`61,566` effective SLOC) |
| **Design System, Accounts & Full Dex (Unreleased)** | Re-skinned the client onto the **Neon Sticker** Tailwind design-token layer, added the Type Chart page, Ditto mascot/boot splash, first-run onboarding and journey badges, moved trainer accounts to a real SQLite + JWT backend (cross-device sync), landed the full 1,025-species National Dex with local artwork/sprites, and added BuildKit layer caching to CI image builds |

---

## Product Preview

All screenshots are captured from the live React + TypeScript client on the current `main` build, rendered against the bundled static catalog and preloaded local artwork & sprites.

### Overview & Featured Matchup

<p align="center">
  <img src="docs/assets/screenshot-landing.png" alt="Landing overview with player-facing hero, featured matchup preview, and Ditto tip" width="100%">
</p>

### Team Builder & Interactive Pokédex

| Team Builder & Defensive Coverage | Interactive 1025-Species Pokédex |
|---|---|
| <img src="docs/assets/screenshot-team-builder.png" alt="Team Builder showing a three-Pokémon squad, team rating, and live defensive type-coverage matrix" width="100%"> | <img src="docs/assets/screenshot-pokedex.png" alt="Interactive National Dex Pokédex with type filters and base stat totals" width="100%"> |

### Unified Zero-Scroll Battle Arena — Desktop & Mobile

Both **Online** and **Local** battles render the exact same shared `<BattleArenaShell />` with a dedicated 2×2 battlefield grid (mathematically zero HUD/sprite overlap) and locked `100dvh` viewport (zero vertical scrolling during combat).

<table>
  <tr>
    <th align="center" width="76%">Desktop Arena (1280×720 · Zero Scroll · MCTS Coach)</th>
    <th align="center" width="24%">Mobile Arena (390×844)</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/assets/screenshot-battle.png" alt="Redesigned zero-scroll desktop battle arena with MCTS Coach win-rate bar and move deltas" width="100%"></td>
    <td align="center"><img src="docs/assets/screenshot-battle-mobile.png" alt="Dedicated zero-scroll mobile battle arena with symmetric HUD cards and touch-friendly moves" width="100%"></td>
  </tr>
</table>

### Post-Battle Summary & Full Combat Record

The scrollable settlement screen aggregates total damage dealt, damage taken, highest single-hit damage (with move name), KOs, MVP/KO badges, remaining HP bars, and a filterable turn-by-turn event record (`All` / `Damage & KOs` / `Status & Stats` / `Switches`).

<p align="center">
  <img src="docs/assets/screenshot-battle-summary.png" alt="Post-battle summary screen showing per-Pokémon damage stats, MVP badge, and filterable battle log" width="100%">
</p>

---

## Engineering Highlights

The project is a **full-stack software engineering project built around a mechanism simulation engine**, not a game prototype. Five areas carry the engineering substance.

### A. Battle Engine Design

**Challenge** — Reproduce faithful turn-based Pokémon mechanics without coupling the rules to any one interface.

**Design decision** — Implement every game rule exactly once in a standalone Python engine (`src/`) with no UI or web-framework imports. A thin session layer (`src/session/`) adds battle lifecycle (state machine, event recording, turn sequencing) and delegates all rule decisions to the engine.

**Implementation** — `battle.py` resolves the entire turn (speed order → accuracy → damage → status → KO/switch) and returns an ordered event list; `damage.py` owns the damage formula and type chart; `effects.py` owns accuracy, status, and end-of-turn effects; `battle_events.py` records events observably without mutating state.

**Verification** — Exercised through pytest (mechanics, correctness, API) and reusable sweeps (`scripts/verify_all_moves.py`, `scripts/verify_status_effects.py`).

### B. Backend Architecture

**Challenge** — Expose the battle engine over HTTP for a stateless frontend while keeping concurrent battles independent.

**Design decision** — A layered backend (`src/server/`) with FastAPI routes, Pydantic request/response schemas, an in-memory session registry, and one `asyncio.Lock` per battle. The frontend holds only presentation state; all game state lives server-side, keyed by `battle_id`. Durable trainer data is kept separately from ephemeral battles.

**Implementation** — `session_manager.py` keeps independent sessions guarded by per-battle locks; `dto.py` converts internal state into frontend-friendly JSON; `schemas.py` defines the API contract, mirrored by `frontend/src/types.ts`. Trainer accounts (`routes/accounts.py`) are stored in SQLite (`account_db.py`, path overridable via `ACCOUNT_DB_PATH`) with PBKDF2-HMAC-SHA256 password hashes and stdlib HS256 JWTs (`auth.py`, 30-day tokens signed with `JWT_SECRET`); saved Pokémon, saved teams and battle history are scoped per user, capped (100 Pokémon / 50 teams / 50 battles), and therefore survive restarts and sync across devices.

**Verification** — API and serialization tests assert the contract end-to-end, including the full event-response schema (volatile-status and substitute-HP snapshots).

### C. Simulation Correctness

**Challenge** — Implement and verify a large, rule-heavy simulation without silently diverging from official mechanics.

**Design decision** — Encode the rules from authoritative references (Smogon's Pokémon Showdown and damage calculator), and keep *catalog coverage* distinct from *behavioral correctness*.

**Implementation** — The full 937-move catalog is grouped into 14 behavioral classes, and every move produces an observable effect. The 18-type chart, damage formula (per-step floor rounding, STAB, critical hits, stat-stage multipliers), status durations, and residual damage are verified against the official charts.

**Verification** — Dedicated suites cover the damage formula, type effectiveness, status/stat stages, and move execution. See [Simulation Correctness & Test Strategy](#simulation-correctness--test-strategy).

### D. Frontend Engineering

**Challenge** — Build a responsive, bilingual, themeable team-builder and battle client that never re-implements game rules.

**Design decision** — A React + TypeScript SPA organized as *pages → components → hooks → store → api client*, with battle playback driven by replaying backend event lists rather than re-simulating.

**Implementation** — A drag-and-drop team builder (`@dnd-kit`), a rule-based type-coverage scoring panel (offensive coverage, shared weaknesses, resistances, species recommendations), a Chinese/English i18n layer, and the **Neon Sticker** design system: Tailwind CSS mapped onto semantic CSS variables in `frontend/src/index.css` (colors, type scale, radii, elevation, motion). Tailwind's preflight is disabled so the legacy stylesheets keep working while pages migrate; the default `classic` theme renders the dark token set and `light` switches to the light one. New pages include the interactive 18×18 Type Chart (`Type Chart` in the top navigation); first-run onboarding and journey badges are tracked per device in `localStorage`. "Normal" speed is a pure playback of backend events, so client and server can never disagree on an outcome.

**Verification** — `tsc --noEmit` type checking, a Vite production build, and 302 Vitest tests covering the scoring algorithm, local engine parity, type chart, journeys, onboarding, mascot and theming.

### E. DevOps & Deployment

**Challenge** — Make a six-service stack reproducible across environments and distributable as a single artifact.

**Design decision** — Docker Compose for the full stack, plus a single-image monolith that bundles database, cache, PokéAPI, backend, and frontend with game data baked in.

**Implementation** — `docker-compose.yml` (db/cache/pokeapi/backend/frontend/streamlit) for development and deployment; `deploy/monolith/` for a one-command `docker load` + `docker run` distribution; GitHub Actions for CI, Docker builds, and monolith release publishing. Docker builds use BuildKit layer caching (GitHub Actions cache for backend/frontend images, registry cache for the monolith) and keep `npm ci` in a layer independent of source changes, so `cd-verify` restores a warm cache instead of rebuilding cold.

**Verification** — CI runs backend pytest, frontend build + Vitest, and Docker image builds on every push; the monolith workflow publishes a pinned-data release.

---

## System Architecture

```mermaid
flowchart LR
    classDef client fill:#1f2b3a,stroke:#3d5afe,stroke-width:2px,color:#eaf1f8;
    classDef server fill:#243447,stroke:#00c8a0,stroke-width:2px,color:#eaf1f8;
    classDef core   fill:#2a1f3d,stroke:#b388ff,stroke-width:2px,color:#f3ecff;
    classDef data   fill:#1d2a24,stroke:#66bb6a,stroke-width:2px,color:#e6f4ea;

    subgraph Client["🌐 Client"]
        direction TB
        React["⚛️ React + TypeScript<br/><i>primary UI</i>"]
        Streamlit["🧪 Streamlit<br/><i>legacy UI</i>"]
        class React,Streamlit client;
    end

    subgraph Server["🔌 FastAPI Backend · src/server"]
        direction TB
        Routes["Routes + Pydantic Schemas"]
        SessionMgr["Session Manager<br/><i>per-battle asyncio lock</i>"]
        class Routes,SessionMgr server;
    end

    subgraph Core["⚙️ Domain · src + src/session"]
        direction TB
        BattleSession["BattleSession<br/><i>lifecycle · events · switches</i>"]
        Engine["Battle Engine<br/>battle.py · damage.py · effects.py"]
        class BattleSession,Engine core;
    end

    subgraph Data["🗄️ Data"]
        direction TB
        Api["api.py<br/><i>PokéAPI client</i>"]
        PokeAPI[["Local PokéAPI<br/>Django + PostgreSQL + Redis"]]
        AccountsDB[("SQLite<br/>accounts · teams · history")]
        Catalog[["Pre-baked catalog + local assets<br/>1,025 species"]]
        class Api,PokeAPI,AccountsDB,Catalog data;
    end

    React -->|"HTTP /api/v1"| Routes
    Streamlit -->|"direct"| BattleSession
    Routes --> SessionMgr --> BattleSession --> Engine
    Engine -->|"reads"| Api --> PokeAPI
    Routes --> AccountsDB
    Catalog -->|"bundled in build"| React
```

The backend is layered with a strict dependency direction — **engine → session → server → (legacy) UI** — and the engine never imports the server or any UI. The React app holds presentation state only: battle state lives in a per-battle server session (or in the browser-first local engine for offline battles), while trainer accounts, saved teams and battle history are persisted server-side in SQLite. The Streamlit app is a legacy auxiliary client and reuses the same engine and session layers. Pokémon/move data originates in the local PokéAPI, passes through `src/api.py` (the single data-access boundary), and is pre-baked into the catalog and local asset sets shipped with the frontend. Full module-level detail is in [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Features

- **Data layer** — Searchable full National Dex (1,025 species, Generations 1–9; 937 moves; 18-type chart). The catalog is pre-baked from the local PokéAPI into `frontend/public/data/catalog.json` and shipped with the app, together with local artwork, thumbnails and Gen-5 front/back sprites for every species (4,100 files synced by `scripts/sync_pokemon_assets.py`). IndexedDB and the Service Worker cache (`pbs-offline-v4`) keep everything available offline; stale smaller caches from older builds are ignored.
- **Pokémon builder** — Guided recommendations, manual move browsing, one-click random builds, nature/IV-like stat variation, custom nicknames.
- **Team building** — Party size 1–6, a build pool, drag-to-reorder, and a rule-based **type-coverage analysis** (0–100 score, grade badge, 18-type grid, shared-weakness/resist chips, species recommendations with exact score gain).
- **Turn-based combat** — Speed-based turn order with priority and Trick Room; STAB; the 18-type chart (including Fairy); critical hits; accuracy checks; the official Generation 5+ damage formula.
- **Status & stat mechanics** — burn, poison, paralysis, sleep, freeze, confusion, flinch; end-of-turn residual damage; stat stages capped at ±6.
- **Battle presentation** — Live activity feed, collapsible full log, normal/fast playback, end screen with replay.
- **Internationalization** — Chinese/English UI toggle (default English); Pokémon/move/ability data names stay in English.
- **Type Chart page** — interactive 18×18 attacking (rows) × defending (columns) matrix showing `0`, `½`, `×2` or neutral for every pairing; hovering or selecting a row header highlights that type's offensive row and defensive column. Reachable from the top navigation as the `Type Chart` view.
- **Ditto mascot & boot splash** — a reusable inline-SVG Ditto (`idle`, `happy`, `think`, `celebrate` moods) greets first-time visitors on a short boot splash that plays once per device (~2 s, click to skip, honours `prefers-reduced-motion`), and reappears in onboarding.
- **First-run onboarding** — a three-step modal (welcome → choose your starter → summary) shown once per device on the landing page; finishing it stores the chosen starter locally and opens the Team Builder with that starter pre-selected.
- **Trainer journey badges** — four badges on the landing page (first steps, type master, battler, trainer) unlocked by on-device facts: finishing onboarding, viewing the Type Chart, playing a battle and having an account. Progress is stored per device in `localStorage`, not on the account.
- **Trainer accounts** — register/login against the FastAPI backend (`/api/v1/auth/register`, `/api/v1/auth/login`); the UI shows register/login errors inline. Saved Pokémon, saved teams (including duplicate/rename/delete) and battle history are stored per user in SQLite, so they survive backend restarts and sync across devices. Passwords are hashed with PBKDF2-HMAC-SHA256; sessions use HS256 JWT bearer tokens valid for 30 days, mirrored to `localStorage` for rehydration.
- **Theming & design tokens** — Tailwind CSS mapped onto semantic CSS variables (`--color-*`, type scale, radii, elevation, motion) in `frontend/src/index.css` with the **Neon Sticker** palette; the default `classic` theme renders the dark token set and `light` switches to the light set. The classic/light/ocean/meadow theme cycler and the bilingual toggle are retained in the header.
- **Transform (Ditto)** — Copies the target's form with a `species`/`name` split, morph-flash effect, and "Transformed" badge.
- **PP & abilities** — PP tracking with auto-Struggle on depletion; Levitate immunity and Blaze/Torrent/Overgrow/Swarm low-HP boosts.

---

## Simulation Correctness & Test Strategy

The project catalogs **937 moves** (14 behavioral categories) and verifies them in layers. *Catalog size, executable behavior, and dedicated condition-specific tests are distinct concepts* — this section keeps them separate.

### Moves by category

| Category | Count | Category | Count |
|---|---:|---|---:|
| damage | 479 | ailment | 34 |
| unique | 116 | damage-raise | 28 |
| damage-ailment | 84 | heal | 14 |
| net-good-stats | 74 | damage-heal | 11 |
| damage-lower | 52 | ohko | 4 |
| field-effect | 35 | swagger | 4 |
| | | force-switch | 2 |

Category manifests live under `move_categories/` (one JSON per category).

### Verification layers

1. **Damage formula** — per-step floor rounding, STAB, type effectiveness, critical hits, stat-stage multipliers.
2. **Type effectiveness** — the 18-type chart matches the official chart exactly (including Fairy).
3. **Status & stat stages** — durations and residual damage (burn 1/16, poison 1/8, confusion 2–5 turns, trap 4–5 turns, etc.) and the ±6 stage caps.
4. **Move execution** — every move produces an observable effect (HP change, status, stat stage, or volatile state) rather than doing nothing.
5. **Backend API & session** — endpoint contracts, serialization, and battle lifecycle.
6. **Frontend algorithms** — Vitest unit tests for the type-coverage scoring engine.

### Known gaps — condition-dependent branches

**64 moves** implement logic that depends on held items, abilities, or field conditions (weather/terrain/entry hazards/screens). Their *base form* resolves correctly and is covered by the general move sweep, but their **condition-dependent branches** lack dedicated tests:

- **Held-item interactions (20)** — acrobatics, belch, bestow, bug-bite, corrosive-gas, covet, embargo, fling, incinerate, knock-off, magic-room, natural-gift, pluck, poltergeist, recycle, stuff-cheeks, switcheroo, teatime, thief, trick
- **Ability interactions (8)** — core-enforcer, doodle, entrainment, gastro-acid, role-play, simple-beam, skill-swap, worry-seed
- **Field/weather/terrain (36)** — aurora-veil, blizzard, court-change, defog, electric-terrain, grassy-terrain, gravity, hail, hurricane, light-screen, magnet-rise, mist, misty-terrain, moonlight, morning-sun, nature-power, psychic-terrain, rain-dance, rapid-spin, reflect, safeguard, sandstorm, shadow-sky, shore-up, solar-beam, spikes, stealth-rock, sticky-web, sunny-day, synthesis, tailwind, thunder, toxic-spikes, trick-room, weather-ball, wonder-room

These mechanics are **implemented**, not unsupported — they simply lack dedicated condition-specific tests at this time.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Backend | Python 3.12, FastAPI, Pydantic |
| Battle Engine | Python (`src/` + `src/session/`) |
| Frontend | React, TypeScript, Vite, Tailwind CSS (design tokens on CSS variables) |
| Backend persistence | SQLite (`account_db.py`) + HS256 JWT auth (stdlib) for trainer accounts |
| Data | Locally deployed PokéAPI (Django + PostgreSQL + Redis); pre-baked catalog and local artwork/sprites bundled with the frontend |
| Testing | pytest (backend), Vitest (frontend) |
| Deployment | Docker, Docker Compose, nginx, single-image monolith |
| CI/CD | GitHub Actions |

The **primary** interface is the React + TypeScript SPA over FastAPI. Streamlit is retained as a legacy/auxiliary client that reuses the same engine.

---

## Quick Start

### Option A — Single-image distribution (recommended for sharing)

A turnkey one-container build that bundles database, cache, PokéAPI, backend, and frontend with game data baked in. Download a release or build locally, then:

```bash
docker load -i pokemon-battle-sim-stable.tar
docker run -d --name pokemon -p 80:80 pokemon-battle-sim:stable
# open http://localhost
```

See [DEPLOYMENT.md](./DEPLOYMENT.md) and the [Releases page](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases).

### Option B — Docker Compose

Runs the whole stack (db/cache/pokeapi/backend/frontend/streamlit) with only Docker + Docker Compose:

```bash
docker compose up -d --build
# React game:  http://localhost/
# Streamlit:   http://localhost:8501
docker compose stop   # stop (data volumes are kept)
```

### Option C — Local development (`python dev.py`)

The one-command launcher starts the PokéAPI container, FastAPI and the React dev server together (the legacy Streamlit UI is skipped by default):

```bash
python dev.py                      # PokéAPI + FastAPI + React
python dev.py --skip pokeapi       # PokéAPI already running
python dev.py --skip pokeapi --skip fastapi   # React only
python dev.py --with-streamlit     # also start the legacy Streamlit UI (:8501)
python dev.py --reload             # FastAPI hot reload
```

Service addresses: PokéAPI `http://localhost/api/v2`, FastAPI `http://127.0.0.1:8001`, React `http://localhost:5173`, Streamlit `http://localhost:8501` (only with `--with-streamlit`). Logs go to `logs/`; press `Ctrl+C` to stop everything.

**Prerequisites** — the `pokemon-battle` conda environment (or an equivalent venv with `requirements.txt` installed), Node.js for React, and Docker for PokéAPI. `dev.py` auto-locates the conda environment and starts PokéAPI from the sibling `../pokeapi` directory if it isn't running.

> Full environment setup (conda vs. venv, dependency installation, PokéAPI seeding) is documented below under **Setup**.

---

## Deployment

Three deployment paths are supported:

1. **Single-image monolith** (`deploy/monolith/`) — one container, data baked in, distributed as a `.tar`. Recommended for sharing.
2. **Docker Compose** (`docker-compose.yml`) — six services, reuses the official PokéAPI data volumes.
3. **GitHub Releases** — a software release (`v1.0`) and a separate data-snapshot release (`pokemon-data-v1`).

Environment variables (database credentials, PokéAPI source directory, host ports) are documented in `.env.example`. Detailed steps, data-volume switching, and public sharing via Cloudflare Tunnel are in [DEPLOYMENT.md](./DEPLOYMENT.md).

---

## Setup (development environment)

### 1) Clone

```bash
git clone https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim.git
cd pokemon-battle-sim
```

### 2) Create the environment

```bash
# Option A — conda (recommended)
conda env create -f environment.yml
conda activate pokemon-battle

# Option B — venv
python -m venv .venv
# Windows: .venv\Scripts\activate   |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

### 3) Install Node.js (for the React frontend)

```bash
cd frontend && npm install && cd ..
```

### 4) (Optional) Start the local PokéAPI

The React client ships with a pre-baked catalog and local artwork/sprites, so playing in the browser does not require a running PokéAPI. A locally deployed PokéAPI at `http://localhost/api/v2` (override with `POKEAPI_BASE_URL`) is still used by the backend's catalog builds, the legacy Streamlit UI, the full test suite and the scripts that regenerate `catalog.json` / local assets (`scripts/export_static_catalog.py`, `scripts/sync_pokemon_assets.py`).

```bash
git clone https://github.com/PokeAPI/pokeapi.git ../pokeapi
cd ../pokeapi
docker compose up -d --build
docker compose exec -T app python manage.py migrate
docker compose exec -T app python manage.py shell --settings=config.docker_compose \
  --command "from data.v2.build import build_all; build_all()"
```

Verify at `http://localhost/api/v2/pokemon/bulbasaur/`. Then run `python dev.py` from the project root.

---

## Running the Tests

```bash
# Full suite (requires local PokéAPI)
RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest tests/ -q

# Offline unit tests only
python -m pytest tests/test_battle_mechanics.py tests/test_correctness.py -q

# Backend unit tests with coverage
python -m pytest tests/ -q --cov=src --cov-branch --cov-report=term-missing

# Frontend lint, unit tests with coverage, and type-checked production build
cd frontend && npm run lint
cd frontend && npm run test:coverage
cd frontend && npm run build
```

Verification sweeps (independent of pytest):

```bash
python scripts/verify_all_moves.py       # every move executes without "not implemented"
python scripts/verify_status_effects.py  # every ailment move applies its status
```

---

## Project Structure

| Path | Purpose |
|---|---|
| `src/` | Battle engine (damage, effects, battle flow, models, RNG, PokéAPI client) |
| `src/session/` | UI-agnostic battle lifecycle (`BattleSession`, opponent AI, switch handling) |
| `src/server/` | FastAPI app, Pydantic schemas, DTOs, session manager, planning service, routes, trainer-account SQLite store (`account_db.py`) and JWT auth (`auth.py`) |
| `src/assets/` | Local artwork (`pokemon_webp/`), thumbnails (`pokemon_thumbnails/`) and Gen-5 front/back sprites (`pokemon_sprites/`) for all 1,025 species |
| `src/ui/` | Legacy Streamlit UI |
| `frontend/` | React + TypeScript SPA (pages, components, hooks, store, api client, utils); Tailwind design tokens in `src/index.css` + `tailwind.config.js`; bundled catalog and copied assets under `public/` |
| `tests/` | pytest suite (mechanics, correctness, API, serialization) |
| `scripts/` | Verification sweeps (`verify_all_moves.py`, `verify_status_effects.py`), catalog/asset generators (`export_static_catalog.py`, `sync_pokemon_assets.py`), `release.ps1`, `test_release_smoke.ps1`, and `code_metrics.py` |
| `move_categories/` | Per-category move manifests (JSON) |
| `deploy/` | nginx config + single-image monolith build |
| `docs/` | API/contract docs, local-runtime notes, and the [team workflow](./docs/team-workflow.md) |

Module-level explanations are in [ARCHITECTURE.md](./ARCHITECTURE.md). Code-volume metrics are in [CODE_STATS.md](./CODE_STATS.md).

---

## Documentation

| Document | Purpose |
|---|---|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Layering, module responsibilities, API contract, data flow, design principles |
| [API documentation](./docs/api/README.md) | HTTP contract, endpoint reference, battle event protocol, error handling |
| [Local runtime](./docs/local-runtime.md) | Browser-first offline battle runtime (engine, data store, status) |
| [Team workflow](./docs/team-workflow.md) | How the team splits roles, assigns tasks, ships PRs/CI, and manages deadlines and cost |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Single-image, Docker Compose, and release deployment |
| [CODE_STATS.md](./CODE_STATS.md) | Per-language / per-module line-of-code metrics |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Development environment, testing, and PR process |
| [SECURITY.md](./SECURITY.md) | Vulnerability reporting |
| [CHANGELOG.md](./CHANGELOG.md) | Release history |
| [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) | Community standards |
| [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) | Third-party software, data, and reference attributions |

---

## Known Limitations & Roadmap

- **Battle format** — single-player, party-based battles against an AI opponent (1–6 Pokémon per side).
- **Held items & bag** — the battle bag is not yet functional; held-item interactions are implemented but partially untested (see the 20 held-item moves above).
- **Condition-dependent branches** — 64 moves (held-item/ability/field-condition) await dedicated condition-specific tests.
- **Session persistence** — battles live in memory (single worker) and are lost on restart; only trainer accounts, saved Pokémon/teams and battle history are persisted (SQLite). A finished battle is recorded to history, an in-progress one is not resumable.
- **Account secret & scope** — JWTs are signed with `JWT_SECRET`; when unset the backend falls back to a development key, so production deployments must set their own. Accounts are username/password only (no email, OAuth or password reset yet).
- **Per-device progress** — onboarding choices, the boot-splash "seen" flag and journey badges live in `localStorage`; they are not synced to the account or across devices.
- **Theming** — the Tailwind token layer is complete for `classic` (dark) and `light`; `ocean` and `meadow` remain selectable but legacy pages follow the new dark/light tokens. Some legacy screen regions are still on the pre-design-system stylesheets while pages are migrated.
- **Legacy Streamlit UI** — maintained as an auxiliary client, not the primary interface.

Roadmap focuses on condition-specific test coverage, battle bag/held-item completion, session persistence, and finishing the documentation pass on FastAPI route docstrings / OpenAPI descriptions (deferred while `src/server/*.py` was being changed).

---

## References, License & Credits

The battle system is developed with reference to the mechanics of the following open-source projects (no code is copied):

- **[Pokémon Showdown](https://github.com/smogon/pokemon-showdown)** — turn resolution, move execution, abilities, status, stat changes.
- **[Pokémon Damage Calculator](https://github.com/smogon/damage-calc)** — damage formulas and generation-specific mechanics.

This project is licensed under the [Apache License 2.0](./LICENSE).

Pokémon and all related names, sprites, and trademarks are the property of Nintendo, Game Freak, and The Pokémon Company. This is a non-commercial fan project and is **not affiliated with, endorsed by, or sponsored by** any of those companies or by Smogon. Third-party software, data, and references are listed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

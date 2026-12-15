# Pokémon Battle Simulator

[![CI](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/ci.yml/badge.svg)](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/ci.yml)
[![Docker Build](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/docker.yml/badge.svg)](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/docker.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

A single-player Pokémon battle simulator built with **Python** (FastAPI + Streamlit), a **React** frontend, and a locally deployed **PokéAPI**.

---

## Table of Contents

1. [Description](#description)
2. [Development History](#development-history)
3. [Features](#features)
4. [Project Structure](#project-structure)
5. [File Overview](#file-overview)
6. [Code Metrics](#code-metrics)
7. [Core Modules](#core-modules)
8. [Move Implementation & Test Coverage](#move-implementation--test-coverage)
9. [Setup](#setup)
10. [Running the App](#running-the-app)
11. [Deployment (Docker Compose)](#deployment-docker-compose)
12. [Running the Tests](#running-the-tests)
13. [References](#references)
14. [Documentation](#documentation)
15. [Roadmap & Known Limitations](#roadmap--known-limitations)
16. [Contributing](#contributing)
17. [License & Credits](#license--credits)

---

## Description

The Pokémon Battle Simulator is a single-player turn-based battle game that reproduces Generation 1–5 battle mechanics as faithfully as a hobby project can. The player composes a Pokémon by choosing its species, ability, characteristic, and up to four moves, saves it to a build pool, and assembles a party of 1–6 Pokémon (with drag-to-reorder and custom nicknames). The opponent then fields a randomly generated party of the same size, and the two sides battle one Pokémon at a time, auto-switching to the next party member when one faints.

The game is backed by a locally deployed PokéAPI, from which all Pokémon and move data (the original 151 species plus the full 937-move set) is fetched and cached on first visit. Battles implement real mechanics — speed-based turn order, physical/special/status moves, STAB, an 18-type effectiveness chart, critical hits, the official Generation 5+ damage formula, and a wide range of status/stat effects — rather than a simplified approximation.

The project has two user interfaces over a shared battle engine: the original **Streamlit** app and a newer **React** single-page app that talks to a **FastAPI** backend. A one-command launcher (`dev.py`) starts the PokéAPI container, the FastAPI server, the Streamlit app, and the React dev server together.

The fetch pool defaults to 24 workers and can be adjusted with `POKEAPI_FETCH_WORKERS` (1–32).

Companion documents: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) explains how the
project is structured and how the layers communicate, while
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) is a step-by-step guide for deploying the
packaged single-image build on a fresh machine. See the
[documentation index](#documentation) for the full set.

---

## Development History

The project grew in stages, from a single-player prototype into a containerised web app with two frontends over one shared battle engine.

| Stage | What it added |
|---|---|
| **v1 — core simulator** | The battle engine (`src/`): speed-based turn order, the Generation 5+ damage formula, the 18-type effectiveness chart, status/stat mechanics, and the original Streamlit UI, all fed by a locally deployed PokéAPI. |
| **v2 — deeper mechanics** | PP tracking with automatic Struggle on depletion, ability interactions (Levitate, Blaze/Torrent/Overgrow/Swarm), and a per-move detail panel. |
| **v3 — visuals** | Pokémon sprites rendered from PokéAPI official artwork / front sprites. |
| **web client** | A React + TypeScript single-page app and a FastAPI backend. The engine was extracted into a UI-agnostic session layer (`src/session/`) so the Streamlit and React frontends share the same battle core. |
| **containerised deployment** | A one-command `docker-compose.yml` running six services (Postgres, Redis, PokéAPI, FastAPI, nginx-served React, and the legacy Streamlit UI), needing only Docker on the host. |
| **public sharing & performance** | Cloudflare Tunnel for no-domain public URLs, nginx immutable caching, frontend image preloading, and WebP conversion that cut the sprite payload from ~20.9 MB to ~3.1 MB. |
| **single-image distribution** | A monolithic Docker image (`deploy/monolith/`) bundling every service with the game data baked in, distributed as a single `.tar` archive for a one-command deployment on a fresh machine (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)). |
| **i18n (bilingual UI)** | Chinese/English UI switching (default English) via a top-right language toggle. The React frontend localizes labels, types, statuses, stats, weather and terrain with `react-i18next`, and the backend threads a `lang` parameter through the session layer to localize battle meta-text and move-recommendation reasons. Pokémon / move / ability data names deliberately stay in English. |
| **team analysis & scoring** | A type-coverage engine (ported from pokemonbuilder.app) that computes a 0–100 team score from offensive coverage, shared weaknesses and resistances, with a grade badge, an 18-type coverage grid, shared-weakness / resist chips, and species recommendations that show exactly how much score each suggested Pokémon would add. |
| **theming** | Four selectable themes (naval / classic / light / ocean / meadow) applied via CSS custom properties with `data-theme`, persisted to `localStorage`, with the "naval" deep-sea palette as the default. |
| **unified UI redesign** | A full re-skin and layout rework of all three pages (landing, team builder, battle) to a unified "deep naval + glassmorphism + gold accent" design language — a v3 landing hero with a live battle preview and metrics strip, a two-column team builder with a sticky analysis panel, and an "arena pro" battle screen with fighter HUDs, command grid and a live battle feed — while keeping every feature (drag-to-build, Pokédex, bilingual UI, Transform effect) intact. |
| **Transform (Ditto) support** | Ditto's `Transform` copies the target's form for the rest of the battle (name stays "Ditto", sprite stays the copied species via a `species` vs `name` split on the backend DTO), with a morph-flash effect and a "↯ Transformed → target" badge. |
| **full theme coverage** | Every component's surfaces, gradients and gold accents were lifted from hardcoded hex values into theme tokens (`--panel-grad` / `--card-grad` / `--arena-grad` / `--hero-grad` / `--hud-grad` / `--surface*` / `--gold*`), so switching the theme now recolours the *entire* UI — landing hero, team cards, battle arena, HUDs, analysis panel and the build editor — not just the base background. |
| **build editor redesign** | The Pokémon build modal was rebuilt as a large two-column editor in the naval design language: a left profile sidebar (circular artwork, name, type pills, computed weakness icons, ability / nature / move-set summary, removable selected-move list) and a right editor with **Build** / **Stats** tabs, a full-width species picker while choosing, and a fixed footer with save/cancel. All values are theme-variable driven so it recolours with the four themes. |
| **battle feed & log UX** | The live battle feed sits in a fixed-height (300px) sidebar that scrolls when events overflow; the full battle log is a collapsible panel at the page bottom with its own fixed-height scroll area. The recent-activity feed and the full log swapped places so live events stay beside the arena while the complete history expands at the bottom. |

Two principles held across every stage: the PokéAPI remains the single source of truth (the UI never re-implements game rules), and the battle engine stays separate from presentation so any client can reuse it.

---

## Features

- **Data layer**
  - Pokémon and move data loaded from the configured PokéAPI on first visit
  - Searchable first-generation Pokédex with locally cached images and battle data
  - Persistent cache for Pokémon profiles and referenced move metadata
- **Pokémon builder**
  - Guided recommendations, advanced manual selection, and one-click random builds
  - Species selection, random IV-like stat variation, and nature-like stat preference
  - Custom nicknames for each Pokémon
- **Team building & party battles**
  - Choose a party size of 1–6 Pokémon
  - A build pool stores every Pokémon you have built; drag-to-reorder both the pool and the party
  - The opponent fields a random party matching your party size, and both sides auto-switch to the next member on knockout
- **Turn-based combat**
  - Player selects a move each turn; opponent selects a random move
  - Speed-based turn order (with priority and Trick Room support)
- **Damage system**
  - Physical / special / status move handling
  - STAB (Same-Type Attack Bonus)
  - Full 18-type effectiveness chart (including Fairy)
  - Critical hits and random damage factor
  - Accuracy checks and misses
  - Official Generation 5+ damage formula with per-step floor rounding
- **Status & stat mechanics**
  - burn, poison, paralysis, sleep, freeze, confusion, flinch, and more
  - End-of-turn residual damage (burn 1/16, poison 1/8)
  - Paralysis speed penalty and action-skip chance
  - Stat-stage changes (capped at ±6) and their damage/accuracy multipliers
- **Battle presentation**
  - Battle log with turn summaries and healing/drain feedback
  - End screen with winner and a replay option
- **Internationalization (i18n)**
  - Chinese/English UI switching via a top-right language toggle, defaulting to English
  - Frontend labels, type names, statuses, stats, weather, terrain and move classes localized with `react-i18next`
  - Backend battle meta-text (faint / switch-in / turn end / battle end) and move-recommendation reasons localized through a `lang` parameter threaded into the session layer
  - Pokémon / move / ability data names stay in English (PokéAPI data names are not translated)
- **Team analysis & scoring**
  - Live 0–100 team score from offensive coverage, shared weaknesses and defensive resistances
  - Letter grade badge (A/B/C/D) and an 18-type coverage grid (resisted / neutral / unresisted / critical)
  - Shared-weakness and resist chips, plus species recommendations showing each suggestion's exact score gain
- **Theming**
  - Four selectable themes (naval / classic / light / ocean / meadow) with `data-theme` + CSS custom properties, persisted to `localStorage`
  - The "naval" deep-sea + gold palette is the default
  - Every surface, gradient and accent is a theme token, so switching themes recolours the **entire** UI (landing hero, team cards, battle arena, HUDs, analysis panel, build editor) — not just the page background
- **Unified UI redesign**
  - v3 landing hero with a live battle preview (Pokémon stand-ins, VS badge) and a real-data metrics strip (Pokémon count / move count / sprite count)
  - Two-column team builder: drag-to-reorder team cards and a build pool on the left, a sticky coverage-analysis panel on the right
  - "Arena pro" battle screen: fighter HUD health cards, stage sprites, command grid (Fight / Bag / Pokémon / Run), a live recent-activity feed, and a collapsible full battle log
- **Build editor**
  - Large two-column modal: profile sidebar (circular artwork, name, type pills, computed weakness icons, ability/nature/summary, removable selected-move list) plus an editor with **Build** (guided styles + move recommendations, or manual browse/search/filter) and **Stats** (nickname, ability, nature, IV randomisation, custom stats, live stat preview) tabs
  - A full-width species picker (search / type / sort) while choosing, and a fixed footer with save / cancel
  - Fully theme-variable driven, so it follows the four themes
- **Battle feed & log**
  - Live recent-activity feed in a fixed-height (300px) sidebar that scrolls on overflow
  - Collapsible full battle log at the page bottom with its own fixed-height scroll area
  - The live feed and the full log are positioned so events stay visible beside the arena while the complete history expands below
- **Transform (Ditto) support**
  - Ditto's `Transform` copies the target's form for the rest of the battle; the name stays "Ditto" while the sprite renders the copied species (a `species` vs `name` split keeps the identity separate from the form)
  - A morph-flash effect plays on transform, with a "↯ Transformed → target" badge next to the name
- **v2 bonus**
  - PP tracking and depletion, with auto-Struggle when all moves hit 0 PP
  - Ability interactions (Levitate ground immunity; Blaze/Torrent/Overgrow/Swarm low-HP boost)
  - Move detail panel showing exact move metadata and effect text from PokéAPI
- **v3 bonus**
  - Pokémon sprite images rendered from PokéAPI official artwork / front_default

---

## Project Structure

```
pokemon-battle-sim/
├── app.py                     # Streamlit entry point (screen routing)
├── dev.py                     # One-command launcher (PokéAPI + FastAPI + Streamlit + React)
├── requirements.txt           # pip dependencies
├── environment.yml            # conda environment definition
├── docs/                      # ARCHITECTURE / DEVELOPMENT / DEPLOYMENT / GAME_MECHANICS / AI_USAGE / CODE_STATS
├── docker-compose.yml         # One-command containerised deployment (db/cache/pokeapi/backend/frontend/streamlit)
├── backend/Dockerfile         # FastAPI + Streamlit backend image
├── frontend/Dockerfile        # React build + nginx image
├── deploy/nginx.conf          # nginx reverse proxy (React SPA + /api → backend)
├── deploy/monolith/           # Single-image build (Dockerfile + entrypoint + supervisord + data dump)
├── .dockerignore              # Docker build exclusions
├── .env.example               # Deployment environment variables
├── src/                       # Python backend (engine + session + server + Streamlit UI)
│   ├── api.py                 # PokéAPI client: fetch + parse Pokémon/move data
│   ├── models.py              # Typed dataclasses (Move, PokemonBattleData, BattleState, ...)
│   ├── damage.py              # Damage formula, type chart, stat-stage multipliers
│   ├── effects.py             # Accuracy checks, status application, turn-end effects
│   ├── battle.py              # Core turn resolution and battle flow
│   ├── battle_events.py       # Observational battle-event recorder (normal-speed playback)
│   ├── party.py               # Per-side party and persistent HP
│   ├── rng.py                 # Scoped, thread-safe RNG injection
│   ├── state.py               # Streamlit session-state init/reset
│   ├── utils.py               # Utility helpers
│   ├── i18n.py                # Battle-text localization (en/zh) + language normalization
│   ├── session/               # Streamlit-free battle lifecycle layer
│   │   ├── battle_session.py  # BattleSession (HP, log, events, knockouts, switches)
│   │   ├── ai.py              # Opponent move selection
│   │   ├── factory.py         # Session construction / state transfer
│   │   ├── party.py           # Party serialization helpers
│   │   └── switch.py          # Forced-switch handling
│   ├── server/                # FastAPI backend
│   │   ├── app.py             # App entry point + error handlers
│   │   ├── schemas.py         # Pydantic request/response models
│   │   ├── dto.py             # Data-transfer-object helpers
│   │   ├── session_manager.py # In-memory registry + per-battle asyncio.Lock
│   │   ├── planning.py        # Move recommendation & stat-preview service
│   │   └── routes/            # battles.py / pokedex.py HTTP routes
│   ├── ui/                    # Streamlit UI layer
│   │   ├── cache.py           # Caching helpers
│   │   ├── components.py      # Reusable UI components
│   │   ├── layout.py          # Layout / style
│   │   ├── presentation.py    # Battle-event presentation
│   │   ├── sprites.py         # Sprite-source selection and rendering
│   │   ├── sortable.py        # Drag-to-reorder list (custom component wrapper)
│   │   └── screens/           # landing / init / battle / battle_log / result / developer
│   ├── scripts/               # Standalone diagnostics (API / sprite checks, downloads)
│   └── assets/                # Locally cached Pokémon sprites (git-ignored)
├── frontend/                  # React + TypeScript single-page app
│   ├── src/                   # pages / components / hooks / store / utils / api / i18n
│   ├── scripts/               # asset copy + verification scripts (.mjs)
│   └── vite.config.ts         # Vite dev-server config (proxies /api → FastAPI)
├── tests/                     # Automated test suite (see below)
├── scripts/                   # Verification scripts (all-moves / status-effects sweeps)
└── move_categories/           # One JSON manifest per move category
```

---

## File Overview

| File | Purpose |
|---|---|
| `app.py` | Streamlit entry point and screen routing |
| `dev.py` | One-command launcher for all services |
| `requirements.txt` / `environment.yml` | Python / conda dependencies |
| `docs/ARCHITECTURE.md` | Project architecture: layering, component wiring, data flow, design principles |
| `docs/DEPLOYMENT.md` | Guide for the packaged single-image build |
| `docs/CODE_STATS.md` | Code-metrics report (SCC counts: per-language / per-module LOC) |
| `docs/DEVELOPMENT.md` | Contributor development guide (setup, commands, testing) |
| `docs/GAME_MECHANICS.md` | Battle rules & coverage model |
| `docs/AI_USAGE.md` | AI-assisted development disclosure |
| `docker-compose.yml` | One-command containerised deployment (6 services) |
| `backend/Dockerfile` | Backend image (FastAPI + Streamlit, single worker) |
| `frontend/Dockerfile` | Frontend image (React build served by nginx) |
| `deploy/nginx.conf` | nginx reverse proxy (React SPA + `/api` → backend) |
| `deploy/monolith/*` | Single-image build files (Dockerfile, entrypoint, supervisord, gunicorn cap) |
| `.dockerignore` / `.env.example` | Docker build exclusions / deployment env template |
| `src/api.py` | PokéAPI client: fetch + parse Pokémon and move data |
| `src/models.py` | Typed dataclasses (`Move`, `PokemonBattleData`, `BattleState`, …) |
| `src/damage.py` | Damage formula, type chart, stat-stage multipliers |
| `src/effects.py` | Accuracy checks, status application, turn-end effects |
| `src/battle.py` | Core turn resolution and battle flow |
| `src/battle_events.py` | Battle-event recorder (normal-speed playback) |
| `src/party.py` / `src/rng.py` / `src/state.py` | Party/HP model, scoped RNG, Streamlit session state |
| `src/i18n.py` | Battle-text localization (`t`/`reason`/`normalize_lang`), en + zh dictionaries |
| `src/session/*.py` | Streamlit-free battle lifecycle (`BattleSession`, opponent AI, factory, switch) |
| `src/server/*.py` | FastAPI app, Pydantic schemas, DTOs, session manager, planning service |
| `src/server/routes/*.py` | Battle and Pokédex HTTP routes |
| `src/ui/*.py` | Streamlit UI (cache, components, layout, presentation, sprites, sortable, screens) |
| `src/scripts/*.py` | Standalone diagnostics (API audit, sprite checks, downloads) |
| `frontend/src/*` | React app (pages, components, hooks, store, utils, API client) |
| `frontend/src/i18n/*` | i18n init + en/zh dictionaries + language toggle (`react-i18next`) |
| `frontend/vite.config.ts` | Vite dev-server config (proxies `/api` → FastAPI) |
| `frontend/scripts/*.mjs` | Asset copy + verification scripts |
| `tests/*.py` | Automated test suite (mechanics, per-category, correctness, API) |
| `scripts/verify_*.py` | Verification sweeps (all-moves, status-effects) |
| `move_categories/*.json` | Per-category move manifests |
| `README.md` | This document |

---

## Code Metrics

Code volume is measured with [SCC (Sloc Cloc and Code)](https://github.com/boyter/scc). The full **v1.0** breakdown (per language and per module) lives in [`docs/CODE_STATS.md`](docs/CODE_STATS.md).

**Install** (optional — a Windows binary is already vendored at `.tools/scc.exe`, which is git-ignored):

```bash
scoop install scc        # or: choco install scc
```

**Run** from the project root:

```bash
scc --exclude-dir=node_modules,dist,__pycache__,.pytest_cache,.workbuddy,logs,screenshots,deploy,.tools \
    --exclude-ext=png,webp,jpg,jpeg,map,pyc,tar,gz .
```

The **`Code`** column in the output is the effective lines of code (comments and blank lines excluded).

---

## Core Modules

| Module | Responsibility |
|---|---|
| `src/api.py` | Talks to the local PokéAPI (`POKEAPI_BASE_URL`), fetches Pokémon and move data, and parses it into the typed models. Also detects charge moves, multi-hit accuracy moves, and infers stat-change targets. |
| `src/models.py` | `Move`, `Stats`, `PokemonBattleData`, `ReservePokemon`, and `BattleState` dataclasses that represent all battle state. |
| `src/damage.py` | The 18-type effectiveness chart, stat-stage multipliers, ability attack boosts, and the official damage formula. |
| `src/effects.py` | Accuracy rolls, ailment application (with type immunities), stat-change application, and end-of-turn status damage. |
| `src/battle.py` | `_perform_attack` (damaging moves), `_perform_special_status_move` (status moves with state), `execute_turn` (speed order), and `apply_end_of_turn_effects` (residuals, weather, terrain, delayed strikes). |

---

## Move Implementation & Test Coverage

All **937** moves exposed by the local PokéAPI are implemented with real battle functionality and are covered by the automated test suite (`tests/`). Every move produces an observable effect (HP change, status condition, stat-stage change, or volatile state) rather than silently doing nothing.

### Moves by category

| Category | Count | Description |
|---|---|---|
| `damage` | 479 | Standard damaging moves |
| `unique` | 116 | Special / one-of-a-kind mechanics (Transform, Sketch, etc.) |
| `damage-ailment` | 84 | Damaging moves with a status-infliction chance |
| `net-good-stats` | 74 | Net-positive stat changes |
| `damage-lower` | 52 | Damaging moves that lower a stat |
| `damage-raise` | 28 | Damaging moves that raise a stat |
| `field-effect` | 35 | Field/terrain/weather and screen effects |
| `ailment` | 34 | Pure status-infliction moves |
| `heal` | 14 | Recovery moves |
| `damage-heal` | 11 | Draining / life-stealing moves |
| `ohko` | 4 | One-hit KO moves |
| `swagger` | 4 | Confusion + stat-boost moves |
| `force-switch` | 2 | Forced-switch moves (Roar, Whirlwind) |
| **Total** | **937** | |

The full category manifests are stored per category as JSON files under `move_categories/` (format: `{"category", "count", "moves"}`).

### Test coverage

The test suite verifies, for every implemented move:
- that it produces an observable change (HP, status, stat stages, or volatile state);
- that its damage follows the official Generation 5+ damage formula (per-step floor rounding, STAB, type effectiveness, critical hits, and stat-stage multipliers);
- that status durations and residual damage are correct (burn 1/16, poison 1/8, confusion 2–5 turns, trap 4–5 turns, perish-song 3 turns, yawn 1 turn, sleep/freeze/paralysis probabilities);
- that the 18-type effectiveness chart matches the official chart exactly (including Fairy).

### Known gaps — ability, item, and field-condition interactions

**Not yet covered by dedicated tests:** 64 moves implement logic that depends on abilities, held items, or field conditions (weather/terrain/entry hazards/screens), but their behavior *under those specific conditions* has not been verified by dedicated tests yet:

- **Held-item interactions (20):** acrobatics, belch, bestow, bug-bite, corrosive-gas, covet, embargo, fling, incinerate, knock-off, magic-room, natural-gift, pluck, poltergeist, recycle, stuff-cheeks, switcheroo, teatime, thief, trick
- **Ability interactions (8):** core-enforcer, doodle, entrainment, gastro-acid, role-play, simple-beam, skill-swap, worry-seed
- **Field/weather/terrain (36):** aurora-veil, blizzard, court-change, defog, electric-terrain, grassy-terrain, gravity, hail, hurricane, light-screen, magnet-rise, mist, misty-terrain, moonlight, morning-sun, nature-power, psychic-terrain, rain-dance, rapid-spin, reflect, safeguard, sandstorm, shadow-sky, shore-up, solar-beam, spikes, stealth-rock, sticky-web, sunny-day, synthesis, tailwind, thunder, toxic-spikes, trick-room, weather-ball, wonder-room

These 64 moves still resolve correctly in their base form (and are covered by the general move sweep), but their condition-dependent branches are outside the current test scope.

---

## Setup

### 1) Clone / download the project

```bash
git clone https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim.git
cd pokemon-battle-sim
```

### 2) Create and activate the environment

You can use **conda** (recommended, matches the `pokemon-battle` environment this project was developed in) or a plain **venv**.

```bash
# Option A — conda
conda env create -f environment.yml
conda activate pokemon-battle

# Option B — venv
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate
```

### 3) Install dependencies

Conda already installs them from `requirements.txt` via `environment.yml`. For venv:

```bash
pip install -r requirements.txt
```

Dependencies:
- `streamlit` (UI)
- `fastapi`, `uvicorn`, `pydantic` (backend API)
- `httpx`, `requests` (HTTP / data access)
- `python-dotenv` (config), `Pillow` (image processing), `pyarrow` (dataframes)
- `pytest` (tests)

### 4) Install Node.js (for the React frontend)

```bash
cd frontend
npm install
cd ..
```

### 5) Start the local PokéAPI

The app reads game data from a locally deployed PokéAPI at `http://localhost/api/v2` (override with the `POKEAPI_BASE_URL` environment variable).

```bash
git clone https://github.com/PokeAPI/pokeapi.git
cd pokeapi
docker compose down -v
docker compose up -d --build
docker compose -f docker-compose.yml -f docker-compose-dev.yml up -d
docker compose exec -T app python manage.py migrate
docker compose exec -T app python manage.py shell --settings=config.docker_compose --command "from data.v2.build import build_all; print('IMPORT_OK'); build_all(); print('BUILD_ALL_DONE')"
```

Verify the API is up at:
- http://localhost/api/v2/
- http://localhost/api/v2/pokemon/bulbasaur/

---

## Running the App

### One-command launch (recommended)

```bash
python dev.py
```

`dev.py` starts every service at once, so you don't need to open multiple terminals. It automatically:

- Detects and starts the local PokéAPI container (Docker Compose, in the sibling `../pokeapi` directory).
- Launches FastAPI (`127.0.0.1:8001`) and Streamlit (`localhost:8501`) using the `pokemon-battle` conda environment.
- Starts the React frontend (`localhost:5173`, auto-copying the local image assets).
- Runs health checks and prints every service address; each service's logs are written to `logs/`.
- Stops all services when you press `Ctrl+C`.

Optional flags:

```bash
python dev.py --skip pokeapi     # skip PokéAPI (assume it is already running)
python dev.py --skip streamlit   # React only, do not start Streamlit
python dev.py --reload           # FastAPI --reload (backend edits apply automatically)
```

Service addresses:

| Service | Address |
|---|---|
| PokéAPI | http://localhost/api/v2 |
| FastAPI | http://127.0.0.1:8001 (interactive docs at `/docs`) |
| Streamlit | http://localhost:8501 |
| React | http://localhost:5173 |

> Prerequisites: the `pokemon-battle` conda environment must exist (`conda create -n pokemon-battle python=3.12` and install `requirements.txt`), and Node.js must be installed for React. If the PokéAPI container isn't deployed yet, `dev.py` attempts to run `docker compose up -d` in the `../pokeapi` directory.

### Manual launch (each service separately)

```bash
# Streamlit
streamlit run app.py

# FastAPI
python -m uvicorn src.server.app:app --host 127.0.0.1 --port 8001

# React
cd frontend && npm run dev
```

> **Note:** Streamlit caches imported modules. After editing `src/` files, restart the app for changes to take effect.

---

## Deployment (Docker Compose)

Besides the development workflow above, the project ships a one-command
**containerised deployment** (`docker-compose.yml`) that runs the whole app as a
single stack: database, cache, PokéAPI, FastAPI backend, React frontend (served
by nginx) and the legacy Streamlit UI. It needs only **Docker + Docker Compose**
on the host — no conda environment or Node.js.

> **Single-image distribution.** For a turnkey, one-container build that bundles
> the database, cache, PokéAPI, backend and frontend into a single image with the
> game data baked in (so the target machine needs no PokéAPI import and no
> Streamlit), see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) and the build files under
> `deploy/monolith/`. This is the recommended way to distribute the game as a
> single `docker load` + `docker run`.

### Development stack vs. containerised stack

| | Development (`python dev.py`) | Containerised (`docker compose`) |
|---|---|---|
| Start command | `python dev.py` | `docker compose up -d --build` |
| Runtime required | conda env + Node.js + Docker | Docker only |
| Units | 4 independent processes | 6 containers |
| React | Vite dev server (`:5173`, hot reload) | static build served by nginx |
| Entry point | separate ports (80 / 8001 / 8501 / 5173) | single port `80` (+ Streamlit `8501`) |
| Best for | day-to-day development / debugging | deployment, sharing with others |

### Container images

| Image | Source | Service | Purpose |
|---|---|---|---|
| `postgres:18.4-alpine3.24` | Docker Hub | `db` | PokéAPI database |
| `redis:8.6.4-alpine` | Docker Hub | `cache` | PokéAPI cache |
| `pokeapi/pokeapi:master` | Docker Hub | `pokeapi` | PokéAPI Django app |
| `pokemon-battle-sim-backend` | local build (`backend/Dockerfile`) | `backend` | FastAPI API (**single worker**) |
| `pokemon-battle-sim-frontend` | local build (`frontend/Dockerfile`) | `frontend` | React build + nginx reverse proxy |
| `pokemon-battle-sim-streamlit` | local build (reuses `backend/Dockerfile`) | `streamlit` | legacy Streamlit UI |

### Start / stop the containerised stack

```bash
# build + start everything
docker compose up -d --build

# check status / logs
docker compose ps
docker compose logs -f backend

# stop (containers only — data volumes are kept)
docker compose stop
```

Service addresses:

| Service | Address |
|---|---|
| React game | http://localhost/ |
| FastAPI API | http://localhost/api/v1/... |
| Streamlit (legacy) | http://localhost:8501 |

### Data volumes & switching between the two stacks

The containerised stack **reuses the official PokéAPI data volumes**
(`pokeapi_pg_data`, `pokeapi_redis_data`), so the game data imported once stays
available — no re-import. Because both stacks share those volumes and port 80,
**the official PokéAPI stack and the containerised stack cannot run at the same
time**. To switch:

```bash
# switch FROM the official PokéAPI stack TO the containerised stack
cd ../pokeapi && docker compose stop
# (optional) stop auto-restart so it won't relaunch on a Docker/OS restart:
docker update --restart=no pokeapi-db-1 pokeapi-cache-1 pokeapi-app-1 pokeapi-web-1 pokeapi-graphql-engine-1
cd ../pokemon-battle-sim && docker compose up -d --build

# switch back
cd ../pokemon-battle-sim && docker compose stop
cd ../pokeapi && docker compose start
```

`docker compose stop` only stops containers — it never deletes the data volumes,
so switching back and forth is always safe.

### Sharing publicly (Cloudflare Tunnel)

To let other players open the game from any network — no public IP,
no router port-forwarding — use
[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/).

**Quick share (no domain required).** One command gives a temporary public URL:

```bash
cloudflared tunnel --url http://localhost
```

This prints a random `https://<random>.trycloudflare.com` URL (HTTPS included)
that anyone can open while the command is running. It needs **no account, no
domain and no credit card**.

Limitations of the quick tunnel (per the Cloudflare docs):

| Limit | Meaning |
|---|---|
| URL changes every run | restarting the command issues a **new** random URL to share again |
| 200 in-flight requests | fine for a small class demo; may return `429` under heavy load |
| no SSE support | not used by this project (plain HTTP/JSON), so no impact |
| no uptime / SLA | can occasionally drop; just re-run the command |
| only while the terminal is open | closing the terminal, sleep or reboot stops the tunnel |

For a **stable, permanent URL** (fixed `game.your-domain.com`, auto-restart,
higher limits), register a domain, add it to a free Cloudflare account and run a
*named* tunnel (`cloudflared tunnel create` → `cloudflared tunnel route dns` →
`cloudflared tunnel run`). The quick tunnel is the fastest way to demo the
project; the named tunnel is the upgrade path when a fixed address is needed.

---

## Running the Tests

```bash
# Full suite (all categories + correctness tests; requires local PokéAPI)
RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest tests/ -q

# Offline unit tests only (no PokéAPI needed)
python -m pytest tests/test_battle_mechanics.py tests/test_correctness.py -q

# Move correctness / status / type-chart verification
python -m pytest tests/test_correctness.py -v
```

Verification scripts (independent of pytest):

```bash
# Sweep every indexed move and assert it executes without falling back to "not implemented"
python scripts/verify_all_moves.py

# Sweep all ailment moves and assert they actually apply their status effect
python scripts/verify_status_effects.py
```

---

## References

The battle system is developed with reference to the mechanics and battle simulation behavior of the following open-source projects maintained by the Smogon community:

- **[Pokémon Showdown](https://github.com/smogon/pokemon-showdown)** — Primary reference for battle mechanics: turn resolution, move execution, abilities, status conditions, stat changes, and battle-state transitions.
- **[Pokémon Damage Calculator](https://github.com/smogon/damage-calc)** — Reference for damage formulas and generation-specific mechanics.
- **[Smogon](https://github.com/smogon)** — Competitive Pokémon resources that inform the design and implementation of the battle system.

This project implements its own battle system for a single-player Pokémon Battle Simulator. These projects serve as references for understanding and reproducing Pokémon battle mechanics; this project is not affiliated with or endorsed by Smogon or Pokémon Showdown.

---

## Documentation

| Document | Contents |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Layering, module responsibilities, Import/Runtime/Data relationships, known issues |
| [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) | Contributor setup, dev launcher, running services, testing |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Monolith image, GHCR, Docker Compose, Cloudflare Tunnel |
| [`docs/GAME_MECHANICS.md`](docs/GAME_MECHANICS.md) | Battle rules and the coverage model (catalog / implementation / test / limitations) |
| [`docs/AI_USAGE.md`](docs/AI_USAGE.md) | AI-assisted development disclosure |
| [`docs/CODE_STATS.md`](docs/CODE_STATS.md) | Code-metrics report (SCC) |

---

## Roadmap & known limitations

The simulator reproduces Gen 1–5 mechanics with the Gen 5+ damage formula and an
18-type chart. **937 moves** are catalogued and each resolves to a real,
observable effect. A further **64 moves** implement condition-dependent logic
(ability / held-item / field interactions) whose branches are *not yet covered by
dedicated tests* — see
[`docs/GAME_MECHANICS.md`](docs/GAME_MECHANICS.md#10-test-coverage--known-limitations)
for the full list and the precise meaning of "coverage".

Planned directions are recorded as known issues in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#11-known-issues--refactoring-directions).

---

## Contributing

Contributions are welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the
development workflow and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) for community
guidelines. Please report security issues privately — see
[`SECURITY.md`](SECURITY.md).

---

## License & credits

This project is licensed under the [Apache License 2.0](./LICENSE).

Originally created by **Yichen Wu**.

Pokémon and Pokémon character names are trademarks of Nintendo. This is an
unofficial, non-commercial fan project and is **not affiliated with, endorsed,
or sponsored by Nintendo, Creatures Inc., GAME FREAK inc., or The Pokémon
Company**. Game data (Pokémon names, moves, stats) is sourced from the community
[PokéAPI](https://pokeapi.co/). Third-party attribution is collected in
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

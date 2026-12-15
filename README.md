# Pokémon Battle Simulator

[![CI](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/ci.yml/badge.svg)](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/ci.yml)
[![Docker Build](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/docker.yml/badge.svg)](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/docker.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](./LICENSE)

A single-player Pokémon battle simulator built with **Python** (FastAPI + Streamlit), a **React** frontend, and a locally deployed **PokéAPI**.

---

## Table of Contents

1. [Description](#description)
2. [Development History](#development-history)
3. [Features](#features)
4. [Project Structure](#project-structure)
5. [Code Metrics](#code-metrics)
6. [Core Modules](#core-modules)
7. [Move Implementation & Test Coverage](#move-implementation--test-coverage)
8. [Setup](#setup)
9. [Running the App](#running-the-app)
10. [Deployment (Docker Compose)](#deployment-docker-compose)
11. [Running the Tests](#running-the-tests)
12. [Documentation](#documentation)
13. [Roadmap & Known Limitations](#roadmap--known-limitations)
14. [Contributing](#contributing)
15. [References](#references)
16. [License & Credits](#license--credits)

---

## Description

The Pokémon Battle Simulator is a single-player turn-based battle game that reproduces Generation 1–5 battle mechanics as faithfully as a hobby project can. The player composes a Pokémon by choosing its species, ability, characteristic, and up to four moves, saves it to a build pool, and assembles a party of 1–6 Pokémon (with drag-to-reorder and custom nicknames). The opponent then fields a randomly generated party of the same size, and the two sides battle one Pokémon at a time, auto-switching to the next party member when one faints.

The game is backed by a locally deployed PokéAPI, from which all Pokémon and move data (the original 151 species plus the full 937-move set) is fetched and cached on first visit. Battles implement real mechanics — speed-based turn order, physical/special/status moves, STAB, an 18-type effectiveness chart, critical hits, the official Generation 5+ damage formula, and a wide range of status/stat effects — rather than a simplified approximation.

The project has two user interfaces over a shared battle engine: the original **Streamlit** app and a newer **React** single-page app that talks to a **FastAPI** backend. A one-command launcher (`dev.py`) starts the PokéAPI container, the FastAPI server, the Streamlit app, and the React dev server together.

The fetch pool defaults to 24 workers and can be adjusted with `POKEAPI_FETCH_WORKERS` (1–32).

Companion documents: [`ARCHITECTURE.md`](./ARCHITECTURE.md) explains how the
project is structured and how the layers communicate, while
[`DEPLOYMENT.md`](./DEPLOYMENT.md) is a step-by-step guide for deploying the
packaged single-image build on a fresh machine.

---

## Development History

Originally created by Yichen Wu as a single-player battle simulator, the project grew from a prototype battle engine into a containerised web app with two frontends (React and the legacy Streamlit) over one shared battle engine. Along the way it gained deeper battle mechanics, a React + TypeScript single-page app with a FastAPI backend, a bilingual (Chinese/English) UI, team analysis and scoring, four selectable themes, Ditto's `Transform`, and a unified "deep naval" redesign. Two principles held throughout: the PokéAPI remains the single source of truth (the UI never re-implements game rules), and the battle engine stays separate from presentation so any client can reuse it.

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
├── app.py                 # Streamlit entry point (legacy UI)
├── dev.py                 # One-command launcher (all services)
├── src/                   # Python backend: engine, session layer, FastAPI server, Streamlit UI
│   ├── battle.py          # Core turn resolution and battle flow
│   ├── damage.py          # Damage formula, type chart, stat-stage multipliers
│   ├── effects.py         # Accuracy checks, status application, turn-end effects
│   ├── session/           # Streamlit-free battle lifecycle layer
│   ├── server/            # FastAPI backend (routes, schemas, session manager, planning)
│   └── ui/                # Streamlit UI layer
├── frontend/              # React + TypeScript single-page app (Vite)
├── tests/                 # Automated test suite (pytest)
├── scripts/               # Verification sweeps (all-moves, status-effects)
├── move_categories/       # Per-category move manifests
├── deploy/                # nginx config + single-image monolith build
├── backend/Dockerfile     # FastAPI + Streamlit backend image
├── frontend/Dockerfile    # React build + nginx image
└── docker-compose.yml     # One-command containerised deployment (6 services)
```

Full module-level detail lives in [ARCHITECTURE.md](./ARCHITECTURE.md); a per-language
and per-module line count lives in [CODE_STATS.md](./CODE_STATS.md).

---

## Code Metrics

Code volume is measured with [SCC (Sloc Cloc and Code)](https://github.com/boyter/scc). The full **v1.0** breakdown (per language and per module) lives in [`CODE_STATS.md`](CODE_STATS.md).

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
> Streamlit), see [`DEPLOYMENT.md`](./DEPLOYMENT.md) and the build files under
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

To let others open the game from any network — no public IP,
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

## Documentation

- **[ARCHITECTURE.md](./ARCHITECTURE.md)** — architecture, layering, wiring, and data flow
- **[DEPLOYMENT.md](./DEPLOYMENT.md)** — single-image build and deployment guide
- **[CODE_STATS.md](./CODE_STATS.md)** — per-language / per-module code metrics
- **[CONTRIBUTING.md](./CONTRIBUTING.md)** — how to contribute
- **[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)** — community standards
- **[SECURITY.md](./SECURITY.md)** — reporting security issues
- **[CHANGELOG.md](./CHANGELOG.md)** — release history
- **[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)** — third-party software, data, and references

---

## Roadmap & Known Limitations

- **Move coverage:** all 937 moves exposed by the local PokéAPI are catalogued and produce an observable effect in battle; a further 64 ability/item/field-condition interaction moves still need dedicated condition-specific tests (see [Move Implementation & Test Coverage](#move-implementation--test-coverage)).
- **Battle format:** party-based single battles (1–6 Pokémon per side); doubles, held items, and in-battle Bag use are not yet supported.
- **Interfaces:** the Streamlit app is a legacy auxiliary interface; the React + FastAPI app is the primary client.

---

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](./CONTRIBUTING.md) for the development setup and pull-request process, and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) for community standards. Report bugs or request features through GitHub Issues (templates are provided).

---

## References

The battle system is developed with reference to the mechanics and battle simulation behavior of the following open-source projects maintained by the Smogon community:

- **[Pokémon Showdown](https://github.com/smogon/pokemon-showdown)** — Primary reference for battle mechanics: turn resolution, move execution, abilities, status conditions, stat changes, and battle-state transitions.
- **[Pokémon Damage Calculator](https://github.com/smogon/damage-calc)** — Reference for damage formulas and generation-specific mechanics.
- **[Smogon](https://github.com/smogon)** — Competitive Pokémon resources that inform the design and implementation of the battle system.

This project implements its own battle system for a single-player Pokémon Battle Simulator. These projects serve as references for understanding and reproducing Pokémon battle mechanics; this project is not affiliated with or endorsed by Smogon or Pokémon Showdown.

---

## License & Credits

This project is licensed under the [Apache License 2.0](./LICENSE).

Third-party software, data, and references are listed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

Pokémon and all related names, sprites, and trademarks are the property of Nintendo, Game Freak, and The Pokémon Company. This is a non-commercial fan project and is not affiliated with, endorsed by, or sponsored by any of those companies.

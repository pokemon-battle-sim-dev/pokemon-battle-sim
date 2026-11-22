# Pokémon Battle Simulator

A single-player Pokémon battle simulator built with **Python** and **Streamlit**, backed by a locally deployed **PokéAPI**.

## Project Team Info

- **Member(s):** Yichen Wu
- **Project Number:** 2
- **Repo URL:** _(add your repository link here once created)_

---

## Table of Contents

1. [Overview](#overview)
2. [Features](#features)
3. [Project Structure](#project-structure)
4. [File Overview](#file-overview)
5. [Core Modules](#core-modules)
6. [Move Implementation & Test Coverage](#move-implementation--test-coverage)
7. [Setup](#setup)
8. [Running the App](#running-the-app)
9. [Running the Tests](#running-the-tests)
10. [References](#references)
11. [AI Acknowledgement](#ai-acknowledgement)

---

## Overview

The player composes a Pokémon by choosing its species, ability, characteristic, and up to four moves, saves it to a build pool, and assembles a party of 1–6 Pokémon (with drag-to-reorder and custom nicknames). The opponent then fields a randomly generated party of the same size, and the two sides battle one Pokémon at a time, auto-switching to the next party member when one faints.

On first visit, Pokémon and move data for the first 151 species is loaded concurrently from the local PokéAPI and cached on disk and in memory. The start screen includes a searchable Pokédex with local images, base stats, abilities, types, type matchups, and the full learnable-move list (power, accuracy, PP, and effect metadata). Battles reuse the cached snapshot instead of fetching Pokémon and move details again.

The fetch pool defaults to 24 workers and can be adjusted with `POKEAPI_FETCH_WORKERS` (1–32).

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
├── src/
│   ├── api.py                 # PokéAPI client: fetch + parse Pokémon/move data
│   ├── models.py              # Typed dataclasses (Move, PokemonBattleData, BattleState, ...)
│   ├── damage.py              # Damage formula, type chart, stat-stage multipliers
│   ├── effects.py             # Accuracy checks, status application, turn-end effects
│   ├── battle.py              # Core turn resolution and battle flow
│   ├── state.py               # Streamlit session-state init/reset
│   ├── utils.py               # Reserved utility helpers
│   ├── ui/                    # Streamlit UI layer
│   │   ├── cache.py           # Caching helpers
│   │   ├── components.py      # Reusable UI components
│   │   ├── layout.py          # Layout / style
│   │   ├── sprites.py         # Sprite-source selection and rendering
│   │   ├── sortable.py        # Drag-to-reorder list (custom component wrapper)
│   │   ├── sortable_component/ # Self-contained drag-to-reorder frontend
│   │   └── screens/           # landing / init / battle / battle_log / result / developer
│   ├── scripts/               # Standalone diagnostics (API / sprite checks, downloads)
│   └── assets/pokemon/        # Locally cached Pokémon sprites (git-ignored)
├── tests/                     # Automated test suite (see below)
├── scripts/                   # Verification scripts (all-moves / status-effects sweeps)
└── move_categories/           # One JSON manifest per move category
```

---

## File Overview

| File | Responsible | Purpose |
|---|---|---|
| `app.py` | Yichen Wu | Streamlit entry point and screen routing |
| `src/api.py` | Yichen Wu | PokéAPI client: fetch + parse Pokémon and move data |
| `src/models.py` | Yichen Wu | Typed dataclasses (`Move`, `PokemonBattleData`, `BattleState`, …) |
| `src/damage.py` | Yichen Wu | Damage formula, type chart, stat-stage multipliers |
| `src/effects.py` | Yichen Wu | Accuracy checks, status application, turn-end effects |
| `src/battle.py` | Yichen Wu | Core turn resolution and battle flow |
| `src/state.py` | Yichen Wu | Streamlit session-state init/reset |
| `src/utils.py` | Yichen Wu | Reserved utility helpers |
| `src/ui/*.py` | Yichen Wu | Streamlit UI (cache, components, layout, sprites, sortable, screens) |
| `src/scripts/*.py` | Yichen Wu | Standalone diagnostics (API audit, sprite checks, downloads) |
| `tests/*.py` | Yichen Wu | Automated test suite (mechanics, per-category, correctness) |
| `scripts/verify_*.py` | Yichen Wu | Verification sweeps (all-moves, status-effects) |
| `move_categories/*.json` | Yichen Wu | Per-category move manifests |
| `requirements.txt` | Yichen Wu | Python dependencies |
| `README.md` | Yichen Wu | This document |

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

Place the files in a folder, e.g. `pokemon-battle-sim/`.

### 2) Create and activate a virtual environment (recommended)

```bash
python -m venv .venv

# Windows:
.venv\Scripts\activate

# macOS / Linux:
source .venv/bin/activate
```

### 3) Install dependencies

```bash
pip install -r requirements.txt
```

Dependencies:
- `streamlit` (1.37.x)
- `requests`
- `python-dotenv`

### 4) Start the local PokéAPI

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

### 一键启动（推荐）

```bash
python dev.py
```

`dev.py` 会一次性启动全部服务，无需手动开多个终端。它会自动：

- 检测并启动本地 PokéAPI 容器（Docker Compose，项目目录旁 `../pokeapi`）。
- 用 conda 环境 `pokemon-battle` 启动 FastAPI（`127.0.0.1:8001`）和 Streamlit（`localhost:8501`）。
- 启动 React 前端（`localhost:5173`，自动拷贝本地图片资源）。
- 做健康检查并打印所有服务地址；每个服务的日志写入 `logs/`。
- 按 `Ctrl+C` 停止所有服务。

可选参数：

```bash
python dev.py --skip pokeapi     # 跳过 PokéAPI（假设它已在运行）
python dev.py --skip streamlit   # 只用 React 版，不启动 Streamlit
python dev.py --reload           # FastAPI 加 --reload（改后端代码自动生效）
```

服务地址：

| 服务 | 地址 |
|---|---|
| PokéAPI | http://localhost/api/v2 |
| FastAPI | http://127.0.0.1:8001（交互文档 `/docs`） |
| Streamlit | http://localhost:8501 |
| React | http://localhost:5173 |

> 前提：已创建 conda 环境 `pokemon-battle`（`conda create -n pokemon-battle python=3.12` 并安装 `requirements.txt`），且已安装 Node.js（用于 React）。PokéAPI 容器若未部署，`dev.py` 会尝试在 `../pokeapi` 目录执行 `docker compose up -d`。

### 手动启动（各服务分开）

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

## AI Acknowledgement

**Member:** Yichen Wu

I used AI assistance (WorkBuddy, an AI coding assistant) throughout this project primarily to learn and accelerate implementation. My workflow was:

1. **Design & requirements** — I defined the feature scope (single-player battle simulator, the move categories, and the testing criteria) and made the design decisions myself. I used the assistant to brainstorm and validate approaches.

2. **Implementation** — I used AI to help generate boilerplate and to work through unfamiliar mechanics (e.g. the exact Generation 5+ damage formula, type-chart edge cases, and specific move effects). Files with core engine logic (`src/api.py`, `src/battle.py`, `src/damage.py`, `src/effects.py`, `src/models.py`, `src/utils.py`) are marked with an `AI-GENERATED FILE` header comment. The Streamlit UI (`src/ui/`) and tests were also developed with AI assistance.

3. **Learning & verification** — I did not rely on AI blindly. For each generated piece I reviewed the code, ran the full test suite, cross-checked game rules against official references (Bulbapedia, Smogon), and fixed bugs the assistant surfaced (e.g. the draining-move heal logic and the damage-formula rounding).

4. **Testing** — I used AI to help generate the extensive test suite (222 tests) and to verify the 937 moves against the official type chart and damage formula.

This process helped me learn the Pokémon battle mechanics and Python/Streamlit patterns more deeply, while keeping me responsible for the final correctness and quality of the project.

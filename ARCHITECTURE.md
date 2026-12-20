# Architecture

This document explains **how the Pokémon Battle Simulator is structured**, how the
frontend and backend talk to each other, how the individual components are wired
together, and the design principles behind the code. It is a companion to the
`README.md` (setup & features).

---

## 1. High-level architecture

The project is a **layered, three-tier application**:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  CLIENT (browser)                                                            │
│  React single-page app (Vite + TypeScript)                                   │
│  pages → components → hooks → store → api client                             │
└───────────────────────────────┬─────────────────────────────────────────────┘
                                 │  HTTP (JSON) — /api/v1/...
                                 ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  APPLICATION SERVER                                                          │
│  FastAPI (src/server) — REST API + DTO layer + per-battle concurrency        │
│  routes → dto/schemas → session manager → battle session → engine            │
└───────────────────────────────┬─────────────────────────────────────────────┘
                                 │  HTTP (JSON) — POKEAPI_BASE_URL
                                 ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  DATA SOURCE                                                                 │
│  Local PokéAPI (Django) + PostgreSQL + Redis                                 │
│  real-time Pokémon / move / ability data                                     │
└─────────────────────────────────────────────────────────────────────────────┘
```

Three things worth calling out up front:

1. **The React frontend is stateless** — it holds only presentation state. All
   game state lives in the backend, keyed by a `battle_id`.
2. **The game engine knows nothing about HTTP or React** — the battle rules are
   implemented once, in `src/`, and every UI (React, Streamlit, tests) goes
   through the same engine.
3. **The backend fetches Pokémon data live from a local PokéAPI** — it does not
   bake game data into the code (see §6).

---

## 2. Layered architecture (Python backend)

The backend is split into four layers with a strict dependency direction:
**`src` (engine) → `src/session` → `src/server` → `src/ui`**. Upper layers may
import lower layers; the engine never imports the server or any UI.

| Layer | Directory | Responsibility | Depends on |
|---|---|---|---|
| **Engine** | `src/` | Game rules: damage formula, type chart, status, move resolution | `requests`, `src.models` |
| **Session** | `src/session/` | Streamlit-free battle lifecycle: HP/log/events/knockouts/switches | `src` |
| **Server** | `src/server/` | FastAPI app, routes, DTOs, concurrency, recommendation service | `src.session` |
| **UI (legacy)** | `src/ui/` | Streamlit screens and helpers | `src`, `src.session` |

The key architectural decision: **the battle engine and session layer have no UI
or web-framework imports.** This is what let the project move from Streamlit to
React without touching a single game rule — only the UI layer changed.

### 2.1 Engine layer (`src/`)

| Module | Responsibility |
|---|---|
| `src/battle.py` | Core turn resolution, damage application, end-of-turn effects, switch flow |
| `src/damage.py` | Damage formula (Gen 5+), 18-type chart, stat-stage multipliers |
| `src/effects.py` | Accuracy checks, status application, residual/end-of-turn effects |
| `src/models.py` | Typed dataclasses: `Move`, `PokemonBattleData`, `Stats`, `BattleState` |
| `src/battle_events.py` | Observational `EventRecorder` that records events *without* mutating state (powers normal-speed playback) |
| `src/party.py` | Per-side party and persistent HP/PP across switches |
| `src/rng.py` | Scoped, thread-safe RNG injection for deterministic tests |
| `src/api.py` | PokéAPI data-access layer (fetch, parse, cache) — the *single* entry point to game data |
| `src/state.py` | Streamlit session-state init/reset (legacy UI) |

### 2.2 Session layer (`src/session/`)

| Module | Responsibility |
|---|---|
| `src/session/battle_session.py` | `BattleSession` — the battle lifecycle manager. Owns HP/log/event stream/knockouts/switches and exposes `submit_move`, `submit_switch`, `get_available_actions`, `get_events`, `get_result` |
| `src/session/ai.py` | Opponent move selection |
| `src/session/factory.py` | `BattleSessionFactory` — creates/restores sessions and injects shared read-only dependencies (Metronome catalog) |
| `src/session/switch.py` | Forced-switch handling after a knockout |
| `src/session/party.py` | Party serialization helpers |

`BattleSession` is the contract the server speaks to. It delegates **all** rule
decisions to the engine — it adds lifecycle (state machine, event recording,
turn sequencing) but never re-implements a damage formula or type matchup.

### 2.3 Server layer (`src/server/`)

| Module | Responsibility |
|---|---|
| `src/server/app.py` | `create_app()` factory: FastAPI app, CORS, health check, uniform 500 handler |
| `src/server/schemas.py` | Pydantic request/response models (the API contract) |
| `src/server/dto.py` | Converts internal `PokemonBattleData`/sessions into frontend-friendly JSON (incl. `species`/`transformed_into` for Transform) |
| `src/server/session_manager.py` | `BattleSessionManager` — in-memory registry + one `asyncio.Lock` per battle |
| `src/server/planning.py` | Move-recommendation and stat-preview service |
| `src/server/routes/battles.py` | Battle HTTP routes |
| `src/server/routes/pokedex.py` | Pokédex / recommend / stats routes + disk cache |

### 2.4 Legacy Streamlit UI (`src/ui/`)

Kept as an optional alternative frontend (`streamlit run app.py`, port 8501).
It uses the same engine and session layers, so both UIs play by identical rules.

---

## 3. Frontend structure (React)

The React app (`frontend/`) is organized as **pages → components → hooks →
store → api client → utils**:

```
frontend/src/
├── App.tsx                    # top-level page router (hash-based)
├── main.tsx                   # React entry point
├── pages/                     # Landing / TeamBuilder / Pokedex / Battle
├── components/
│   ├── battle/                # battle cards, HP bars, selectors, log
│   ├── team/                  # builder, drag-and-drop cards, drop zone
│   ├── pokedex/               # Pokédex detail view
│   ├── MoveTooltip.tsx        # shared move hover card
│   ├── StatBars.tsx           # base-stat bars
│   └── StatusChips.tsx        # status/volatile-status chips
├── hooks/                     # useBootstrap / useBattle / useImagePreload / useTeamDrag
├── store/teamBuilder.tsx      # team + pool state (React Context + sessionStorage)
├── api/client.ts              # typed HTTP client for the FastAPI
├── utils/                     # format.ts / pokemonAssets.ts / presentation.ts
└── types.ts                   # shared TypeScript interfaces (mirror the DTOs)
```

### 3.1 Page flow

`App.tsx` is a minimal hash-based router with four pages:

```
landing ──(data ready)──▶ team ──(build team)──▶ battle   (#/battle/<id>)
   │                        │
   │                        └──▶ pokedex ──(choose species)──▶ team
   └── (image preload, non-blocking)
```

- **`LandingPage`** — waits for the Pokédex catalog to load (and preloads images),
  then offers "Start".
- **`TeamBuilderPage`** — build a party from a pool; drag-and-drop reorder.
- **`PokedexPage`** — browse/search all 1025 species with local images.
- **`BattlePage`** — runs the fight (normal or fast playback).

### 3.2 State management

The only global state is the **team builder** (`store/teamBuilder.tsx`), provided
via `TeamBuilderProvider` at the app root and persisted to `sessionStorage` under
`pokemon-battle:team-builder:v1`. Battle state is **not** stored in React — it
lives in the backend and is fetched/replayed through `useBattle`.

### 3.3 Key hooks

| Hook | Responsibility |
|---|---|
| `useBootstrap` | Initializes the Pokédex cache (POST initialize → poll status → GET catalog) |
| `useBattle` | Polls battle state/events and drives normal/fast playback |
| `useImagePreload` | Preloads all Pokémon images after the catalog is ready (non-blocking) |
| `useTeamDrag` | drag-and-drop logic (built on `@dnd-kit`) |

---

## 4. How the frontend and backend connect

### 4.1 Development (two processes)

```
React (Vite dev server, :5173)
   │  browser fetches /api/v1/...
   │  Vite proxies /api → http://127.0.0.1:8001  (frontend/vite.config.ts)
   ▼
FastAPI (:8001)
```

The frontend's HTTP client (`api/client.ts`) uses a relative base path
`/api/v1`, so the same code works in dev (Vite proxy) and production (nginx)
with zero configuration.

### 4.2 Production (Docker Compose, one entry point)

```
browser
   │  http://localhost/  (port 80)
   ▼
nginx (frontend container)
   ├── /            → React static files (SPA fallback to index.html)
   ├── /api/        → proxy_pass http://backend:8001
   └── /pokemon*/   → immutable static image assets
        │
        ▼
FastAPI (backend container, :8001)
        │  POKEAPI_BASE_URL=http://pokeapi/api/v2
        ▼
PokéAPI (Django, container) ── PostgreSQL + Redis
```

The container topology is defined in `docker-compose.yml` (six services:
`db`, `cache`, `pokeapi`, `backend`, `frontend`, `streamlit`).

### 4.3 API contract (REST, JSON)

All endpoints live under `/api/v1`:

| Method | Path | Purpose |
|---|---|---|
| GET | `/pokedex` | Full catalog (names, moves, type chart, abilities) |
| POST | `/pokedex/cache/initialize` | Build the server-side catalog cache |
| GET | `/pokedex/cache/status` | Cache build progress |
| POST | `/pokemon/build` | Build a Pokémon with chosen ability/nature/moves/IVs |
| POST | `/pokemon/recommend` | Recommend moves + ability for a species |
| POST | `/pokemon/stats` | Preview final stats for a nature/IV combo |
| POST | `/battles` | Create a battle (returns `battle_id`) |
| GET | `/battles/{id}` | Full battle-state snapshot |
| PATCH | `/battles/{id}/mode` | Switch fast/normal playback |
| POST | `/battles/{id}/moves` | Submit a move for the turn |
| POST | `/battles/{id}/switch` | Switch to another party member |
| GET | `/battles/{id}/events` | Battle events (optionally `?after_sequence=`) |
| GET | `/battles/{id}/result` | Final result summary |
| DELETE | `/battles/{id}` | Discard the battle |

Errors use a uniform envelope: `{"detail": {"code": "...", "message": "..."}}`
(e.g. `BATTLE_NOT_FOUND`, `SWITCH_REQUIRED`, `NO_PP`, `INVALID_MOVE`).

---

## 5. Request flow: one turn

The end-to-end path of a single turn shows how the layers cooperate:

```
User clicks "Thunderbolt"
   │  frontend/src/components/battle/MoveSelector.tsx
   │  useBattle.submitMove(moveIndex)
   │  api.submitMove(battleId, moveIndex)  →  POST /api/v1/battles/{id}/moves
   ▼
routes/battles.py  submit_move()
   │  acquire per-battle asyncio.Lock
   │  pre-validate PP / available actions
   │  BattleSession.submit_move(move_index)
   ▼
src/session/battle_session.py
   │  orchestrates the turn, records events via EventRecorder
   │  delegates all rules to the engine
   ▼
src/battle.py  (+ damage.py / effects.py)
   │  pick order by speed → accuracy → damage formula → status → KO/switch
   ▼
returns TurnResult { events, logs, needs_switch, winner, ... }
   │  dto.turn_result_dict(...)  →  JSON response
   ▼
frontend useBattle  →  replays events (normal) or applies result (fast)
```

Key point: **the engine resolves the *entire* turn in one call and returns an
ordered event list.** The frontend's "normal" speed is purely a *playback* of
that event list — it never re-simulates anything, so the frontend and backend
can never disagree on the outcome.

---

## 6. Data flow: PokéAPI → catalog → frontend

```
PokéAPI (Django)
   │  src/api.py fetches species/moves/abilities (concurrent, 24 workers)
   ▼
server-side catalog (in-memory) + disk cache (~/.pokemon_battle_sim_pokedex.json)
   │  routes/pokedex.py  (POST /pokedex/cache/initialize builds it once)
   ▼
GET /pokedex  →  frontend PokedexCatalog
   │  useBootstrap stores it in React state
   ▼
pages (Landing / TeamBuilder / Pokedex / Battle) + useImagePreload
```

- **Data** (species, moves, abilities, type chart, base stats) is fetched live
  from the local PokéAPI, cached server-side on disk and in memory, then sent to
  the frontend as one catalog.
- **Images** are static assets served by nginx (`/pokemon_webp/`,
  `/pokemon_thumbnails/`). They are preloaded in the background and cached by the
  browser via `Cache-Control: immutable`.

The data-access layer is `src/api.py`, the **single** place that knows the
PokéAPI URL (`POKEAPI_BASE_URL`, default `http://localhost/api/v2`). Switching
between the local dev stack and the containerised stack is just an environment
variable change — no engine code changes.

---

## 7. Design principles

1. **Rules live in exactly one place.** Damage, type matchups, status, and
   move effects are implemented only in `src/`. `BattleSession` adds lifecycle;
   the server adds HTTP; the frontend adds presentation. No UI re-implements a
   game rule, which keeps every frontend consistent and testable.

2. **Separate the rules from how they are displayed.** The engine returns an
   ordered list of *events*; the frontend decides whether to play them one at a
   time (normal) or apply them instantly (fast). Playback speed is a pure
   presentation choice and cannot change the outcome.

3. **Observability without side effects.** `src/battle_events.py`'s recorder is
   strictly observational — it captures what happened (HP deltas, status, stat
   stages, faints) without mutating state. This is what makes event replay safe.

4. **One data-access boundary.** Everything reads Pokémon data through
   `src/api.py`, so the source (local PokéAPI vs. a different endpoint) can be
   swapped without touching game logic.

5. **Concurrency safety for multiple users.** `BattleSessionManager` keeps an
   in-memory registry of independent sessions, each guarded by its own
   `asyncio.Lock`. Two players' battles never share mutable state. This is why
   the backend must run as a **single worker** (sessions are in memory).

6. **Thin, typed contracts.** Pydantic `schemas.py` on the server and
   `frontend/src/types.ts` on the client mirror the same shapes, so a breaking
   change to the DTO is caught at compile time on both sides.

7. **Deterministic and testable.** `src/rng.py` injects the RNG, so tests can
   seed it and assert exact outcomes (583 tests cover the mechanics).

---

## 8. Key design decisions & trade-offs

| Decision | Rationale | Trade-off |
|---|---|---|
| Sessions in memory, single worker | Simple, no DB, safe per-battle locks | Battles are lost on restart (acceptable for a game) |
| Live PokéAPI fetch + server cache | Fulfils "real-time local PokéAPI" requirement, no baked-in data | First cache build takes a moment; needs the data source up |
| Event-list playback for speed modes | One source of truth, frontend can't diverge | None for correctness; "normal" is a UI-only replay |
| React Context only for team builder | Battle state is server-authoritative, not client state | Cross-tab battle persistence is not implemented |
| `@dnd-kit` for drag-and-drop | Robust, accessible DnD with pointer-collision control | Extra dependency vs. hand-rolled DnD |
| Docker Compose with an external data volume | Reuses the already-imported PokéAPI database | New-stack and old-stack must not run simultaneously (shared volume) |

---

## 9. Where to look for each concern

| If you want to… | Look at |
|---|---|
| Change a game rule (damage, type, status) | `src/damage.py`, `src/effects.py`, `src/battle.py` |
| Add a new HTTP endpoint | `src/server/routes/*.py`, `src/server/schemas.py` |
| Change the JSON the frontend sees | `src/server/dto.py` |
| Change how a battle plays out on screen | `frontend/src/hooks/useBattle.ts`, `frontend/src/components/battle/*` |
| Change team-building UX | `frontend/src/pages/TeamBuilderPage.tsx`, `frontend/src/store/teamBuilder.tsx` |
| Change the data source / add caching | `src/api.py`, `src/server/routes/pokedex.py` |
| Add an image or change image handling | `frontend/src/utils/pokemonAssets.ts`, `deploy/nginx.conf` |

---

## 10. v1.0.1 Platform Additions

| Subsystem | Key Modules | Design Notes |
|---|---|---|
| **Browser-first local engine** | `frontend/src/battle/engine/{battleEngine,engineTypes,engineField,damage,typeChart}.ts` | Mirrors Python engine rules offline with seeded PRNG and zero network calls |
| **Cross-engine parity contract** | `frontend/src/battle/engine/parity_vectors.json`, `parityVectors.test.ts`, `tests/test_engine_parity_vectors.py` | Single JSON fixture executed by both pytest and Vitest; co-located in `frontend/` so Docker builds stay lean |
| **PUCT Move + Switch MCTS Coach** | `frontend/src/battle/engine/mcts.ts`, `BattleArenaShell.tsx`, `ActionSelector.tsx`, `MoveSelector.tsx`, `SwitchSelector.tsx` | Calibrated sigmoid win-probability curve (`k=4.8`), `maxDepth=4`, root evaluation of both usable moves and reserve switches (including forced switches) |
| **Offline-first Trainer Hub & Vault** | `data/accountStore.ts`, `utils/trainerProfile.ts`, `AccountDropdown.tsx`, `AccountPage.tsx`, `SavedTeamDeckCard.tsx`, `SquadVaultModal.tsx` | IndexedDB salted SHA-256 accounts, RPG points & unlockable titles, GitHub-style dropdown, 6-slot team deck cards, and hover stat/moveset popovers |
| **4-Step Setup Wizard & Pipeline Viz** | `pages/TeamBuilderPage.tsx`, `components/team/wizard/*.tsx`, `components/landing/LoadingVisualizer.tsx` | Focused Mode → AI → Player Team → AI Squad flow; weighted 5-stage offline loading visualizer |
| **Post-Battle Summary Side MVPs** | `utils/battleStats.ts`, `components/battle/BattleSummaryPanel.tsx` | Computes independent `YOUR MVP` and `ENEMY MVP` badges strictly from the ordered `BattleEvent` stream |
| **Automated Release Factory** | `.github/workflows/{auto-merge,ci,docker,publish-monolith}.yml`, `scripts/{code_metrics.py,release.ps1}` | Auto-merges green PRs, explicitly dispatches post-merge `main` CI/Docker verification, records effective SLOC before every `v*` monolith release |

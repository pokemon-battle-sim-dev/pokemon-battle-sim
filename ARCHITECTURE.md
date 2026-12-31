# Architecture

This document explains how the Pokémon Battle Simulator is structured: its two
battle runtimes, how the React client and FastAPI backend divide responsibility,
how data is persisted, and which trade-offs shaped the design. It is a companion
to [README.md](./README.md) (setup, features and test commands) and
[docs/api/README.md](./docs/api/README.md) (the HTTP contract in detail).

---

## 1. System at a glance

The project is no longer a single "stateless client + server engine" stack. It
has two rule implementations and three ways to run a battle:

| Mode | Who resolves turns | State and persistence |
|---|---|---|
| **Local battle** (or Champion / Daily / Mimic in the browser) | TypeScript engine in `frontend/src/battle/engine/` | Browser-local battle state, IndexedDB (`useBootstrap` skips redundant `/api/v1/pokedex` downloads), and `localStorage`; no backend session |
| **Online AI battle** | Authoritative Python engine behind FastAPI | In-memory `BattleSession` with a per-battle lock |
| **PvP (Phase 1 backend)** | Authoritative Python engine behind FastAPI | Lobby + session snapshot in PvP SQLite, restored lazily |

The Python and TypeScript engines are independent implementations, but they run
the same parity fixtures (`frontend/src/battle/engine/parity_vectors.json`) from
both pytest and Vitest. That is the guard against rule drift.

```mermaid
flowchart LR
    classDef client fill:#1f2b3a,stroke:#3d5afe,stroke-width:2px,color:#eaf1f8;
    classDef server fill:#243447,stroke:#00c8a0,stroke-width:2px,color:#eaf1f8;
    classDef core fill:#2a1f3d,stroke:#b388ff,stroke-width:2px,color:#f3ecff;
    classDef data fill:#1d2a24,stroke:#66bb6a,stroke-width:2px,color:#e6f4ea;
    classDef dev fill:#332b1d,stroke:#e0a84f,stroke-width:2px,color:#fff4df;

    subgraph Client["Client · frontend/"]
        direction TB
        React["React + TypeScript UI"]
        TSEngine["TypeScript engine<br/>local + Daily Challenge + MCTS tier"]
        Browser[("IndexedDB / localStorage<br/>catalog · progress · daily · teams")]
        Streamlit["Streamlit<br/>legacy UI"]
        class React,TSEngine,Browser,Streamlit client;
    end

    subgraph Server["FastAPI backend · src/server"]
        Routes["REST routes + Pydantic schemas"]
        SessionMgr["BattleSessionManager<br/>per-battle lock · PvP lazy restore"]
        Observability["Request IDs · access logs · GZipMiddleware · /health"]
        class Routes,SessionMgr,Observability server;
    end

    subgraph Domain["Rules and lifecycle · src + src/session"]
        BattleSession["BattleSession<br/>lifecycle · events · PvP turn parking"]
        Engine["Python engine<br/>battle.py · damage.py · effects.py"]
        class BattleSession,Engine core;
    end

    subgraph Storage["Data"]
        AccountDB[("SQLite<br/>accounts · saved Pokémon/teams · history")]
        PvpDB[("SQLite<br/>PvP lobbies · session snapshots")]
        Api["src/api.py<br/>PokéAPI client"]
        PokeAPI[["Local PokéAPI<br/>Django + PostgreSQL + Redis"]]
        Catalog[["Pre-baked catalog + learnsets + local assets"]]
        class AccountDB,PvpDB,Api,PokeAPI,Catalog data;
    end

    subgraph Dev["Developer tooling"]
        Rag["tools/rag CLI"]
        DKU["DKU gateway :3443<br/>Qwen3-Embedding-8B · Qwen3-Reranker-8B"]
        class Rag,DKU dev;
    end

    React -->|"HTTP /api/v1"| Routes
    React --> TSEngine --> Browser
    Catalog -->|"bundled in build"| Browser
    Streamlit -->|"direct"| BattleSession
    Routes --> SessionMgr --> BattleSession --> Engine
    SessionMgr --> PvpDB
    Routes --> AccountDB
    Engine -->|"catalog builds"| Api --> PokeAPI
    Api --> Catalog
    Rag -->|"embed + rerank"| DKU
```

Three properties are worth calling out up front:

1. **Rules are separate from transport.** Neither the Python engine nor
   `BattleSession` imports FastAPI, React or Streamlit. The TypeScript engine is
   similarly standalone and runs without a network.
2. **Client state is not a mirror of one server session.** The React app owns
   presentation state, local battles, Daily Challenge progress and browser
   preferences, while online battle state comes from server snapshots/events.
   Trainer data is server-backed through the account API.
3. **Persistence is deliberately split.** Accounts, PvP rooms and browser-local
   progress have different lifetimes and live in different stores. Nothing in the
   game engine knows about any of them.

---

## 2. Runtime and deployment topology

### 2.1 Development

```text
React (Vite, :5173) ── /api/* proxy ──▶ FastAPI (:8001) ──▶ PokéAPI (:80/api/v2)
       │
       └── browser-local engine + pre-baked catalog/assets (no network needed)
```

The frontend HTTP client uses the relative base `/api/v1`, so the same client
works behind the Vite proxy in development and nginx in production. Built-in
FastAPI documentation is available at `/docs` and `/redoc`, with the machine
contract at `/openapi.json`.

### 2.2 Production Compose

```text
browser ──▶ nginx / frontend container (:80 · gzip level 6 · HTTP/1.1 keepalive)
              ├── /            React static files (SPA fallback)
              ├── /api/        proxy to backend:8001 (FastAPI + GZipMiddleware)
              └── /pokemon*/   local artwork, thumbnails, sprites (1-year immutable cache)
                                   │
                                   ▼
                          FastAPI backend (:8001)
                                   │ POKEAPI_BASE_URL
                                   ▼
                          PokéAPI (Django) ── PostgreSQL + Redis
```

`docker-compose.yml` defines six services: `db`, `cache`, `pokeapi`, `backend`,
`frontend` and the legacy `streamlit` UI. The single-image monolith under
`deploy/monolith/` bundles the same stack with game data baked in.

### 2.3 PWA and offline behaviour

The client ships a pre-baked catalog, local artwork/thumbnails/sprites and a
Service Worker cache (`pbs-offline-v4`). A player can browse the Pokédex, build a
team and run local or Daily Challenge battles without a running backend or local
PokéAPI. Sign-in, account sync and server battles still require the backend.

---

## 3. Python backend

### 3.1 Dependency direction

```text
src/ (engine)  →  src/session  →  src/server  →  src/ui (legacy Streamlit)
src/session/ai.py (tactical AI) ──▶ engine types/actions
```

Upper layers may import lower layers. The engine never imports the session
server, or UI layers. This is why the project could replace Streamlit with
React without changing a rule, and why the same engine can power local parity
tests and server sessions.

### 3.2 Engine (`src/`)

| Module | Responsibility |
|---|---|
| `src/battle.py` | Turn order, action resolution, damage application, end-of-turn flow, switching |
| `src/battle_constants.py`, `battle_helpers.py`, `battle_switching.py`, `battle_status_moves.py`, `battle_end_of_turn.py`, `battle_transform.py` | Decoupled rule groups split out of the original engine: constants, helpers, switch-in effects, status/volatile moves, residuals, Transform |
| `src/damage.py` | Generation 5+ damage formula, 18-type chart, stat-stage multipliers |
| `src/effects.py` | Accuracy, status application, residual and end-of-turn effects |
| `src/models.py` | Typed `Move`, `PokemonBattleData`, `Stats`, `BattleState` and related models |
| `src/battle_events.py` | Observational `EventRecorder`: captures ordered events and sequence numbers without changing rules |
| `src/party.py`, `src/rng.py` | Party/HP/PP state and injectable seeded RNG |
| `src/api.py` | The single PokéAPI access boundary; fetches, parses and caches species/move/ability data |
| `src/state.py` | Streamlit session-state helpers (legacy UI only) |

The engine resolves an entire turn (or one seat's parked PvP choice) and emits an
ordered event list. Recorded events are the source for the client's log, banner
animations, post-battle summary and battle recap.

### 3.3 Session (`src/session/`)

| Module | Responsibility |
|---|---|
| `src/session/battle_session.py` | `BattleSession`: lifecycle state machine, HP/log/event stream, forced switches, action validation and turn resolution; PvP seat validation, parking and per-seat available actions |
| `src/session/ai.py`, `src/session/mcts.py` | `ai.py` selects opponent moves/switches across the five difficulty tiers and dispatches the MCTS tier to `mcts.py`, the Python PUCT simultaneous-move search |
| `src/session/factory.py` | `BattleSessionFactory`: creates/restores sessions and injects shared read-only dependencies into both runtime snapshots and persisted PvP payloads |
| `src/session/switch.py`, `src/session/party.py` | Forced-switch handling and party serialization |

`BattleSession` adds lifecycle but delegates all battle rules to `src/`. It also
owns the PvP-specific turn protocol: host/guest choices are validated per seat,
parked until both are owed, or resolved together when both are present. The
server exposes seat-relative `available_actions`; canonical state still uses the
engine's `player`/`opponent` seat names. The full PvP contract and its current
gaps are recorded in the Phase 1 PvP API contract analysis note.

### 3.4 Server (`src/server/`)

| Module | Responsibility |
|---|---|
| `src/server/app.py` | `create_app()` FastAPI app: CORS, routers, static/health handling, observability wiring, startup database initialization |
| `src/server/schemas.py` | Pydantic request/response models, including account, battle, events and Phase 1 PvP lobby shapes |
| `src/server/dto.py` | Converts engine/session objects into frontend JSON (`session_state_dict`, `turn_result_dict`, team/event serializers) |
| `src/server/session_manager.py` | `BattleSessionManager`: in-memory session registry, one `asyncio.Lock` per battle, PvP persistence and lazy rehydration, participant/seat lookup |
| `src/server/routes/battles.py` | Core battle endpoints for AI and PvP sessions; optional bearer auth for AI, mandatory participant authorization for PvP |
| `src/server/routes/pokedex.py` | Catalog endpoints, builds, recommendations, stat previews and disk cache |
| `src/server/routes/accounts.py` | Register/login and per-user saved Pokémon/team/battle endpoints |
| `src/server/routes/pvp.py` | Invite-lobby create/get/join; joining creates the session and claims the lobby atomically |
| `src/server/account_db.py`, `src/server/auth.py` | Account SQLite store and PBKDF2-HMAC-SHA256 password hashing; HS256 JWTs (30-day lifetime) signed from `JWT_SECRET` |
| `src/server/pvp_db.py` | Separate PvP SQLite store (`PVP_DB_PATH`) for lobbies and session snapshots with atomic lobby claim |
| `src/server/observability.py` | Request-ID context/filter, request validation, structured access-log line and correlation with app loggers |
| `src/server/planning.py` | Move-recommendation and stat-preview service |

### 3.5 Accounts, authorization and persistence

- **Accounts:** `POST /api/v1/auth/register` and `POST /api/v1/auth/login` return
  a JWT and public account profile. Protected routes take a bearer token and
  resolve the user from it. The account SQLite database is configurable with
  `ACCOUNT_DB_PATH`; saved Pokémon, teams and battle history are scoped by user
  and capped at 100 Pokémon, 50 teams and 50 battles. In the Docker Compose and
  monolith deployments the account, PvP and Battle Tower databases live on the
  `/data` volume (`/data/accounts.db`, `/data/pvp.db`, `/data/tower.db`).
- **Battle history:** finished AI/local outcomes may be posted to
  `POST /api/v1/account/battles` with a summary snapshot. History is a list of
  summaries, not a replay archive with seeds/actions.
- **PvP lobby:** a host creates a lobby with its team; a guest joins with its
  team. Codes are six characters generated server-side, and the join claim is an
  atomic conditional SQLite update. Lobby responses expose identifiers and
  status, not team lists.
- **PvP sessions:** `BattleSessionManager.save_session()` writes a PvP session
  snapshot through `pvp_db`; `_hydrate()` restores it on demand, rebuilding the
  session and its lock and recovering host/guest participant mapping. Only PvP
  sessions are persisted to this store.
- **Concurrency:** all mutations for a battle happen while holding that battle's
  `asyncio.Lock`. Persistence is synchronous SQLite work and assumes the backend
  runs as a single worker; it is not a distributed locking or matchmaking layer.
- **PvP API scope (Phase 1):** lobby create/get/join plus the existing turn
  endpoints (`moves`, `switch`, `events`, state, result, delete) are in place.
  The dedicated PvP frontend is shipped in the React client (invite-code lobby,
  visual team picker, host/guest match view). Poll response shape,
  reconnect/presence rules and remaining gaps are specified in the Phase 1 PvP
  API contract analysis note.

### 3.6 Observability

`RequestObservabilityMiddleware` accepts a valid incoming `X-Request-Id` (up to
64 safe characters) or generates one, stores it in a context variable, and
echoes it on every response — including CORS preflights and errors. A logging
filter injects `request_id` into app log records, and one structured
access-log line per request records method, path, status, duration and request
ID.

`GET /health` is intentionally outside `/api/v1`. It returns HTTP 200 with a
`HealthResponse`: `status` (`ok` or `degraded`), API `version`, process
`uptime_seconds`, `request_count`, a SQLite ping result
(`database.status` and `latency_ms`), and the count of in-memory
`battle_sessions`. A failed database ping yields `degraded` rather than a 500.

---

## 4. Frontend

### 4.1 Organisation

The React SPA is organised as **pages → components → hooks → stores/data →
api client → utilities**:

```text
frontend/src/
├── App.tsx                     # top-level view/navigation state
├── pages/                      # Landing, TeamBuilder, Pokedex, TypeChart,
│                               # Battle (online), LocalBattle, DailyChallenge, Account
├── components/
│   ├── battle/                 # arena shell, selectors, HP bars, log, summary
│   ├── team/                   # builder cards, wizard, coverage, drag/drop
│   ├── pokedex/                # detail view, filters
│   └── landing/, account/, ... # onboarding, badges, trainer hub, daily UI
├── battle/engine/              # TypeScript engine: battleEngine, damage,
│                               # moveEffects, typeChart, ai, mcts, rng, teamSetup,
│                               # parity_vectors.json + co-located Vitest suites
├── hooks/                      # useBattle, useBattlePlayback, useBattleAnimations,
│                               # useBootstrap, useDeviceMode, useImagePreload, ...
├── store/                      # teamBuilder.tsx (sessionStorage), account.tsx
├── data/                       # localStore.ts (IndexedDB + fallback),
│                               # accountStore.ts (HTTP-backed account facade)
├── api/client.ts               # typed fetch client; in-memory JWT mirrored in localStorage
├── utils/                      # typeCoverage, teamRating, trainerProfile, dailyChallenge,
│                               # dailyShare, levelData, battleRecap, battleStats, ...
├── index.css                   # Tailwind + semantic design tokens (Neon Sticker)
└── types.ts                    # TypeScript mirrors of server/event shapes
```

### 4.2 Browser-local runtime

`frontend/src/battle/engine/battleEngine.ts` mirrors the Python rules with a
seeded PRNG and no network calls. `ai.ts` selects opponent actions for the five
difficulty tiers; `mcts.ts` implements the PUCT simultaneous-move tree search
(default tier budget 96 iterations and `maxDepth` 2, with calibrated
win-probability scoring). `LocalBattlePage.tsx` composes the engine, playback,
animation and `localStore` (IndexedDB, with an in-memory fallback for tests and
unavailable browsers).

`parity_vectors.json` is bundled with the frontend and executed by
`parityVectors.test.ts` and `tests/test_engine_parity_vectors.py`; other
co-located tests cover individual rule groups, MCTS behaviour, AI and tuning.
The TypeScript engine is intentionally independent of the Python code: fixture
parity plus focused tests, not shared source generation, is the drift guard.

### 4.3 Daily Challenge, levels, recap and export

- **Daily Challenge** (`utils/dailyChallenge.ts`, `dailyBattle.ts`,
  `dailyChallengeConstants.ts`, `pages/DailyChallengePage.tsx`): the day key
  deterministically selects a boss and a battle seed across six tiers (T0–T5).
  State (attempts, streaks, rewards) persists in `localStorage` under
  `pbs.dailyChallenge.v1`. Clearing a tier pays rewards once; later attempts are
  practice replays. `utils/dailyShare.ts` uses the Web Share API where available
  and falls back to clipboard text.
- **Static levels** (`utils/levelData.ts`, `offlineBuilder.ts`, `teamRating.ts`):
  learnsets and growth data are bundled from
  `frontend/public/data/learnset.json` (exported by `scripts/export_level_data.py`).
  Level is a builder property (Lv.1–100) that scales stats and gates which moves
  are legal; team rating normalizes for level. There is no EV/IV editor and no
  experience-grind system.
- **Battle recap** (`utils/battleRecap.ts`, used by the battle end screen):
  derives biggest hit, first knockout and decisive turn from the ordered event
  stream, without re-simulating. `utils/battleStats.ts` separately computes the
  post-battle MVPs.
- **Showdown export** (`utils/trainerProfile.ts`): serialises a saved team as a
  Showdown paste with legal nature names and only fields the builder knows; it
  does not invent EV/IV spreads. Import is not implemented yet.

### 4.4 State, design system and internationalisation

- `store/teamBuilder.tsx` is the builder context, persisted to `sessionStorage`
  under `pokemon-battle:team-builder:v1`.
- `data/accountStore.ts` preserves the previous account-store interface but talks
  to the accounts API. The JWT is held in `api/client.ts` module state and
  mirrored to `localStorage` under `pokemon-battle:auth-token` for reload
  rehydration. Saved team decks can load into the team builder or produce a
  Showdown export.
- Onboarding choices, boot-splash state, journey badges and Daily Challenge
  progress are browser-local and not synced to the account.
- Tailwind CSS is mapped to semantic CSS variables in `frontend/src/index.css`
  (Neon Sticker tokens: color, type, radius, elevation, motion). Six paired
  CSS-variable themes are selectable: dark `dark` (purple), `eclipse` and
  `midnight` (blue), and light `daybreak`, `light` and `solar`. Logged-out
  visitors and newly created accounts default to blue `midnight`, mirrored on
  bare `:root` so the first paint is blue before JavaScript runs. An explicit
  or persisted choice wins, including purple `dark`; legacy stored IDs migrate
  (`classic` → `dark`, `ocean` → `midnight`, `meadow` → `solar`). Preflight is
  disabled so migrated token pages and older stylesheets coexist during the
  migration.
- i18n is a Chinese/English toggle (default English) for interface copy; Pokémon,
  move and ability names stay in English. Daily-challenge copy is maintained in
  its own English/Chinese module.

### 4.5 Browser API surface and testing hooks

`api/client.ts` uses `/api/v1` relative URLs and exposes typed calls for auth,
account data, Pokédex/catalog, battles, and PvP lobbies. Online battle replay is
driven by `useBattle` + `useBattlePlayback`: normal speed plays recorded events;
fast mode jumps the cursor forward. The browser never recomputes an online turn.
Vitest covers the engine and utilities; Playwright runs a deterministic smoke
against a mocked API and a production preview.

---

## 5. HTTP contract

All application endpoints are under `/api/v1`; `/health`, `/openapi.json`,
`/docs` and `/redoc` sit at the root. Bearer tokens are `Authorization: Bearer
<jwt>`. Domain errors raised by routes use the uniform body
`{"detail": {"code": "...", "message": "..."}}` (for example `BATTLE_NOT_FOUND`,
`SWITCH_REQUIRED`, `NO_PP`, `INVALID_MOVE`, `NOT_YOUR_TURN`).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | — | Create account, return JWT + profile (201) |
| POST | `/auth/login` | — | Sign in, return JWT + profile |
| GET / PATCH | `/account` | Bearer | Read / update profile and saved data |
| POST | `/account/pokemon` | Bearer | Save a Pokémon (201) |
| DELETE | `/account/pokemon/{pokemon_id}` | Bearer | Delete a saved Pokémon |
| POST | `/account/teams` | Bearer | Save a team (201) |
| PATCH | `/account/teams/{team_id}` | Bearer | Rename/update a team |
| POST | `/account/teams/{team_id}/duplicate` | Bearer | Duplicate a team (201) |
| DELETE | `/account/teams/{team_id}` | Bearer | Delete a team |
| POST | `/account/battles` | Bearer | Append a battle summary to history (201) |
| GET | `/pokedex` | — | Full pre-baked catalog in API shape |
| POST | `/pokedex/cache/initialize` | — | Rebuild server-side PokéAPI cache |
| GET | `/pokedex/cache/status` | — | Cache build progress |
| POST | `/pokemon/build` | — | Build a battle Pokémon from species, level, ability, nature, moves and IV randomization |
| POST | `/pokemon/recommend` | — | Recommend ability/moves for a species |
| POST | `/pokemon/stats` | — | Preview stats for a species/nature/IV configuration |
| POST | `/battles` | — | Create an AI battle (201, returns `battle_id`) |
| GET | `/battles/{id}` | optional / PvP Bearer | State snapshot; PvP requires a participant |
| PATCH | `/battles/{id}/mode` | optional / PvP Bearer | Switch fast/normal playback |
| POST | `/battles/{id}/moves` | optional / PvP Bearer | Submit a move; PvP parks until both seats are ready |
| POST | `/battles/{id}/switch` | optional / PvP Bearer | Submit a switch |
| GET | `/battles/{id}/events?after_sequence=N` | optional / PvP Bearer | Ordered events, optionally after sequence N |
| GET | `/battles/{id}/result` | optional / PvP Bearer | Final result summary |
| DELETE | `/battles/{id}` | optional / PvP Bearer | Discard the session (and persisted PvP snapshot) |
| POST | `/pvp/lobbies` | Bearer | Host creates an invite lobby with its team (201) |
| GET | `/pvp/lobbies/{code}` | Bearer participant | Read lobby status (no team lists) |
| POST | `/pvp/lobbies/{code}/join` | Bearer | Guest joins with its team; creates the PvP session |

The OpenAPI document is generated by FastAPI and is the machine source for exact
request/response fields. PvP turn submission currently reuses the battle routes
and `TurnActionResponse` rather than a separate PvP poll DTO; the Phase 1
contract and known limitations are recorded separately in the PvP API contract
analysis note.

---

## 6. Request flows

### 6.1 Online AI turn

```text
Move/switch selected in React
  └─ api.post /api/v1/battles/{id}/moves or /switch
       └─ routes/battles.py acquires this battle's asyncio.Lock
            └─ BattleSession validates and resolves the full turn
                 └─ Python engine computes order, accuracy, damage, status, KOs
            └─ response: TurnActionResponse { turn, logs, events, winner, needs_switch, status }
  └─ useBattle updates state and replays ordered events at normal or fast speed
```

The server resolves the entire turn in one call. Playback speed only changes how
the resulting events are shown. The same event list feeds log rendering, summary
statistics and the battle recap strip.

### 6.2 PvP turn (Phase 1)

```text
Host/guest submit their own action for their seat
  └─ route authorizes the JWT as a participant in that battle
  └─ BattleSession validates that seat's move/switch and parks it in pending state
       ├─ other seat still owed → state shows the parked side and waiting sides
       └─ both seats ready → engine resolves once, events receive sequence numbers
  └─ manager.save_session() persists the PvP snapshot
  └─ clients fetch state/events; the server exposes each seat's available actions
```

The server uses canonical `player`/`opponent` seats; participants must never
submit the other seat's action. Phase 1 deliberately keeps PvP scoped to lobby
creation/join and turn synchronization. Lobby presence, a dedicated polled PvP
DTO, forfeit/resign, active-match listing and reconnect UX are not implemented
yet and must not be assumed by the frontend contract.

### 6.3 Local and Daily Challenge turn

```text
Action selected → TypeScript engine validates/resolves → ordered BattleEvent[]
  → playback/animation → localStore summary (IndexedDB) for local battles
  → Daily Challenge applies rewards/attempts to localStorage state
```

No backend session is created. Daily bosses and seeds are reproducible from the
date key and tier, and local result sharing is generated from the resulting
summary/recap rather than from server data.

---

## 7. Data flow and static catalog

```text
Local PokéAPI (Django)
  └─ src/api.py: fetch/parse/cache species, moves, abilities, type chart
       └─ scripts/export_static_catalog.py → frontend/public/data/catalog.json
       └─ scripts/export_level_data.py     → frontend/public/data/learnset.json
       └─ scripts/sync_pokemon_assets.py    → local artwork/thumbnails/sprites (4,100 files)
  └─ server routes/pokedex.py: in-memory + disk cache (`POKEDEX_CACHE_PATH`; defaults to ~/.pokemon_battle_sim_pokedex.json, containers use /data/.pokemon_battle_sim_pokedex.json)
```

The React app loads the bundled catalog and learnsets and caches data in
IndexedDB; assets are served locally with long-lived caching and preloaded in
the background. The backend still accepts a live local PokéAPI for catalog
rebuilds, API cache refresh and opt-in live sweeps, but the browser's local
battle mode has no runtime dependency on it.

---

## 8. Quality, CI/CD and developer tooling

### 8.1 Test strategy

| Layer | Tooling | What it protects |
|---|---|---|
| Python rules | pytest (`tests/`) | damage formula, type chart, statuses, move execution, switch/Transform behaviour |
| Python session/server | pytest | battle lifecycle, API/serialization contracts, accounts, PvP lobbies/turns/restore, observability/health |
| Cross-runtime | pytest + Vitest on `parity_vectors.json` | drift between Python and TypeScript rules |
| TypeScript engine | Vitest (`battle/engine/*.test.ts`) | local battles, AI, MCTS, tuning, move effects, type chart |
| Frontend utilities/UI | Vitest | coverage/rating, level data, Daily Challenge, recap/share, journey, theming, components |
| Browser | Playwright Chromium | production-bundle smoke with mocked API on desktop and mobile |

At the final v1.0.2 source tree (`9cf621a`) the repository collects 1,001 pytest
tests (957 passed, 44 skipped on 2026-12-25) and passes 1,125 Vitest tests
across 103 files; these counts drift as the suite grows. Coverage is collected
(`--cov=src --cov-branch` for backend, v8 coverage for frontend), summarised in
CI and uploaded as artifacts, but is not currently threshold-gated.

### 8.2 CI/CD pipelines

- **`ci.yml`** — backend pytest + coverage; frontend ESLint (zero-warning
  baseline), type-check/build, Vitest + coverage; Playwright Chromium smoke
  against the production build. Coverage reports and Playwright artifacts are
  uploaded.
- **`docker.yml`** — builds backend and frontend images, then runs the
  compose/runtime verification (`cd-verify`: health, OpenAPI, nginx proxy and a
  real battle creation).
- **`auto-merge.yml`** — for eligible non-draft same-repository PRs, requires the
  expected checks and every observed check run to be green, squash-merges, and
  explicitly dispatches CI/Docker on `main` for post-merge verification.
- **`branch-hygiene.yml`** — scheduled/manual pruning of branches whose PRs are
  merged or closed, plus stale branch cleanup.
- **`cd-deploy.yml`**, **`publish-monolith.yml`**, **`pages.yml`** — production
  deployment dispatch, pinned-data monolith release publishing, and the GitHub
  Pages showcase.

### 8.3 RAG semantic-search tool

`tools/rag/rag.py` is a development-only CLI, not an application dependency:

```bash
python tools/rag/rag.py index <paths>   # chunk + embed into tools/rag/store/index.json
python tools/rag/rag.py list            # model, dimension and chunk summary
python tools/rag/rag.py query "<text>"  # cosine candidates → rerank → top results
```

It uses the DKU OpenAI-compatible gateway at
`https://aichat.dukekunshan.edu.cn:3443` (not the web frontend on port 443):
`/v1/embeddings` with Qwen3-Embedding-8B (4096 dimensions) and `/v1/rerank`
with Qwen3-Reranker-8B. The API key comes from `DKU_API_Key` in the environment,
falling back to the Windows `HKCU\Environment` registry value. Dependencies are
limited to the Python standard library plus NumPy. The JSON index is local and
must be rebuilt when repository text changes; see
[tools/rag/README.md](./tools/rag/README.md) for commands and troubleshooting.

---

## 9. Design principles and trade-offs

1. **Rules do not know about transport.** Python rules are isolated from
   session/server/UI; TypeScript rules are isolated from React and the network.
   Session lifecycle, DTO mapping and HTTP are separate concerns.
2. **Playback is purely observational.** Event recording never mutates battle
   state, so online replay, summaries, recap statistics and the log all read one
   ordered stream without risking a different outcome.
3. **Parity is enforced by fixtures, not by sharing source.** Two runtimes allow
   offline play while keeping an authoritative server; shared parity vectors
   make rule drift visible in both test suites. The trade-off is duplicate
   implementation and a fixture-maintenance burden when adding mechanics.
4. **Server-authoritative only where it must be.** Local and daily battles need
   no backend, while online and PvP turns are validated and resolved by the
   Python session under a per-battle lock. The trade-off is two runtime paths to
   test and document.
5. **Separate persistence by lifetime.** Account data is durable, PvP lobbies
   and snapshots must survive a restart, local progress belongs to a browser
   profile, and AI battle sessions are intentionally ephemeral. This avoids
   imposing one storage model on unrelated data.
6. **Thin typed contracts.** Pydantic schemas and `frontend/src/types.ts` mirror
   request/response/event shapes. Generated clients are not adopted; the
   OpenAPI document remains the machine contract and drift is checked by API
   tests and TypeScript compilation.
7. **Determinism for testing and daily fairness.** Injectable RNGs, seeded
   engines, date-derived daily seeds and explicit parity fixtures make outcomes
   reproducible. MCTS remains bounded by an iteration/depth budget rather than a
   wall-clock-only limit.
8. **Observability as a default.** Request IDs propagate through logs and every
   response (including errors); `/health` exposes cheap, current process/database
   facts rather than requiring a separate monitoring stack for a small app.

### Known architectural boundaries

| Boundary | Current state | Consequence |
|---|---|---|
| Single backend worker | In-memory AI sessions + per-battle `asyncio.Lock`; PvP restore is single-process SQLite | Not a horizontally scaled matchmaking service; do not run multiple workers against the same PvP state without a shared coordination layer |
| PvP Phase 1 | Invite-code lobbies, visual team picker and two-human match view are shipped; canonical seat state with a PvP contract still being finalized | No ranked matchmaking, presence, forfeit, active-match listing or PvP history yet |
| Battle history | Summaries/snapshots are stored, but seeds and full action history are not a replay archive | No deterministic replay viewer from history yet |
| Levels and training | Static Lv.1–100 setter, learnset gating, no EV/IV editor or XP grind | Team ratings normalize by level; competitive spread customization is out of scope |
| Coverage | Reports and artifacts only | Quality gates are currently lint, build, tests and E2E, not coverage percentages |
| Browser progress | Onboarding, journey badges and Daily Challenge state are per-device | Not synced across devices/accounts |
| Legacy surfaces | Streamlit UI and some legacy stylesheets remain | New work targets the React token system; legacy surfaces are maintained, not the primary path |

---

## 10. Where to look

| If you want to… | Start at |
|---|---|
| Change a Python rule (damage, type, status) | `src/battle.py`, `src/damage.py`, `src/effects.py` |
| Change a TypeScript rule or AI | `frontend/src/battle/engine/{battleEngine,damage,moveEffects,typeChart,ai,mcts}.ts` and co-located tests; Python MCTS lives in `src/session/mcts.py` |
| Change an HTTP endpoint or payload | `src/server/routes/*.py`, `src/server/schemas.py`, `src/server/dto.py` |
| Change online turn/PvP lifecycle | `src/session/battle_session.py`, `src/server/session_manager.py`, `src/server/pvp_db.py` |
| Change account persistence/auth | `src/server/routes/accounts.py`, `account_db.py`, `auth.py`, `frontend/src/data/accountStore.ts` |
| Change online battle UI/replay | `frontend/src/pages/BattlePage.tsx`, `hooks/useBattle*.ts`, `components/battle/`, `store/` |
| Change local battle, Daily Challenge, levels or recap | `pages/LocalBattlePage.tsx`, `pages/DailyChallengePage.tsx`, `battle/engine/`, `utils/{dailyChallenge,dailyBattle,levelData,battleRecap}.ts` |
| Change team building or export | `pages/TeamBuilderPage.tsx`, `store/teamBuilder.tsx`, `utils/teamCoverage.ts`, `utils/trainerProfile.ts` |
| Change catalog/learnset data or assets | `src/api.py`, `scripts/export_static_catalog.py`, `scripts/export_level_data.py`, `scripts/sync_pokemon_assets.py`, `frontend/public/data/` |
| Change observability or health | `src/server/observability.py`, `src/server/app.py`, `src/server/schemas.py` |
| Change the RAG tool | `tools/rag/rag.py`, `tools/rag/README.md`, `tools/rag/test_rag.py` |
| Change CI/CD or release automation | `.github/workflows/{ci,docker,auto-merge,branch-hygiene,auto-pr,cd-deploy,publish-monolith}.yml` |

<!-- BEGIN AUTO-GENERATED INVENTORY (scripts/refresh_generated_docs.py) -->
> Generated from source commit `5b551b66f71107107ec12d74969f142a58c8280e` by `scripts/refresh_generated_docs.py` for release `snapshot`. Counts use the metrics scan (Git-tracked text/code files; generated assets and builds excluded), so they are comparable with the summary below. Hand-written sections of this document are unaffected.

| Area | Files | Lines |
|---|---:|---:|
| `src` | 63 | 18,983 |
| `src/server` | 20 | 5,545 |
| `src/session` | 7 | 1,861 |
| `frontend/src` | 360 | 107,841 |
| `frontend/src/battle` | 39 | 9,600 |
| `frontend/src/pages` | 40 | 17,891 |
| `frontend/src/store` | 7 | 1,199 |
| `scripts` | 22 | 4,529 |
| `.github/workflows` | 10 | 1,653 |
| `deploy` | 36 | 2,530 |
| `tools` | 3 | 2,232 |
| `docs` | 31 | 4,456 |

- **Total files**: **676** · **Total lines**: **176,758** · **Effective SLOC**: **150,421**
- **Application code**: 102,162 SLOC / 380 files · **Test code**: 34,047 SLOC / 195 files · **Docs & config**: 14,212 lines / 101 files
<!-- END AUTO-GENERATED INVENTORY -->

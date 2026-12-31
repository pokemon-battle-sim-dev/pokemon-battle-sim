# Pokémon Battle Simulator

**An independent full-stack Pokémon battle simulation platform** — a dual-runtime Python + TypeScript battle engine, a React web client that can also play offline, a FastAPI backend, and a locally deployed PokéAPI data source.

[![CI](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/ci.yml/badge.svg)](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/ci.yml)
[![Docker & CD Verify](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/docker.yml/badge.svg)](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/docker.yml)
[![GitHub Pages](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/actions/workflows/pages.yml/badge.svg)](https://pokemon-battle-sim-dev.github.io/pokemon-battle-sim/)
[![License](https://img.shields.io/badge/License-PolyForm_Noncommercial_1.0.0-blue.svg)](./LICENSE)

> **Open-Core Showcase**: This public branch showcases the Python battle engine, FastAPI backend, cross-engine parity suite, K3s/Helm manifests, CI/CD workflows, and curated frontend slices (`BattleArenaShell`, `useBattlePlayback`, `battle/engine`, design tokens). Full product UI pages and MCTS tuning weights live in the private repository. See **[OPEN_CORE.md](./OPEN_CORE.md)** and the turnkey **[Release v1.0.2](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/v1.0.2)**.


The project **began as a two-week course project** and has been continuously engineered into an independent full-stack battle simulation platform — reproducing Generation 1–5+ turn-based mechanics (speed-based turn order, the Generation 5+ damage formula, an 18-type effectiveness chart, status conditions, stat-stage changes, Protect variants, entry hazards, Transform, and weather/terrain/field effects) rather than a simplified approximation. The rules ship twice: a Python engine behind FastAPI and a TypeScript engine that runs in the browser, tied together by shared parity vectors. It is built and maintained by **Yichen Wu**.

| | |
|---|---|
| **Portfolio Site** | [GitHub Pages Showcase](https://pokemon-battle-sim-dev.github.io/pokemon-battle-sim/) |
| **Architecture** | [ARCHITECTURE.md](./ARCHITECTURE.md) |
| **Deployment** | [DEPLOYMENT.md](./DEPLOYMENT.md) · [Public Deployment Plan](./docs/public-deployment-plan.md) · [K3s / Helm Demo](./deploy/k8s/README.md) |
| **Testing** | [Simulation Correctness](#simulation-correctness--test-strategy) |
| **Releases** | [Releases page](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases) |

### Portfolio At a Glance

| Dimension | Highlights |
|---|---|
| **Core Engine** | Dual runtime: 7 decoupled acyclic Python rules modules (`battle_constants`, `battle_transform`, `battle_helpers`, `battle_switching`, `battle_status_moves`, `battle_end_of_turn`, `battle`) plus a TypeScript browser engine locked to Python by shared parity vectors; 1,025 species, 937 moves, 18-type chart |
| **Browser-First Runtime** | Pure TS local battle engine with seeded PRNG, pre-baked National Dex catalog (`1,862.9 KB` → `249.8 KB` gzip, `-86.6%`) + IndexedDB-first skip-redownload bootstrap, 4,100 local visual assets (deferred idle warmup + throttled progress), and Service Worker (`pbs-offline-v4`) |
| **Modes, AI & Progression** | 5 AI tiers (`easy` / `normal` / `hard` / `expert` / `mcts`); tuned PUCT Move+Switch MCTS Coach; **Battle Tower** endless climb (Floor-1 team lock, Home progress tracker, settlement persistence & battle history); **Champion Challenge** (5 League Champions); **Daily Challenge** & **Daily Mimic Puzzle**; **Pokémon Pool**, **Forum & Meta**, **Quiz**, **PokéPuzzle**, **Gym Guide**, **Type Chart**, **Damage Calc**, **Tier List**, and **Guides**; continuous Lv.1–100 builder |
| **Accounts, Security & Multiplayer** | Cloudflare-hardened SQLite + PBKDF2 (`100k` iter, max-128-char DoS guard) + HS256 JWT accounts (`token_version` revocation via `/auth/change-password`, `/auth/logout-all`, `DELETE /account`); `CF-Connecting-IP` sliding-window rate limits + 5-failure brute-force lockout (`429 Retry-After`); Nginx `limit_req`; `CORS_ORIGINS`; `no-store` CDN isolation; Friends + Invite-Code **PvP** (`#/pvp`) + **Online PvE** squad-size parity |
| **Quality & Release Factory** | CI runs pytest (`1,001` tests: 957 passed, 44 skipped at the final v1.0.2 tree) and Vitest (`1,125` tests across 103 files) with coverage reports, ESLint, type-checked production builds, Playwright E2E, Docker image builds (`cd-verify` runtime smoke test); green-PR auto-merge, post-merge `main` CI dispatch, pre-release SLOC tracking (`147,179` effective SLOC at v1.0.2), and React-default monolith |

### Quick Launch Latest (`v1.0.2`)

Deploy the full turnkey stack (PostgreSQL + Redis + PokéAPI + FastAPI + React + Nginx) in 3 commands (see **[DEPLOYMENT.md](./DEPLOYMENT.md)** for Windows PowerShell, `docker compose`, K3s, and Cloudflare Tunnel instructions):

```bash
docker pull ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.2
printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 32)" > .env
docker run -d --name pokemon --restart always -p 80:80 \
  --env-file .env -v pokemon-battle-sim-data:/data \
  ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.2
```

### Origin & Evolution

| Stage | Milestone |
|---|---|
| **Weeks 1–2 (Course Project)** | Single-repo Python + Streamlit prototype wired to a local PokéAPI Docker stack |
| **Full-Stack Refactor** | Extracted pure engine + session layer → FastAPI OpenAPI backend → React + TypeScript SPA with `BattleEvent` playback |
| **Engine & Local Runtime** | Decoupled 3,153-line `battle.py` into 7 acyclic modules; completed non-item single-battle move mechanics; built offline-ready browser runtime with IndexedDB + Service Worker |
| **AI, UX & Cloud-Native** | Added 5-tier AI + MCTS Coach Mode, customizable opponent squads, zero-scroll arena, automated `cd-verify` CI/CD, GitHub Pages showcase, and K3s/Helm demo manifests |
| **v1.0.1 Platform Release** | Added offline-first Trainer Hub & Squad Vault hover cards, 4-step Setup Wizard, sigmoid Move+Switch MCTS Coach, Enemy MVP summary, shared parity vectors, green-PR auto-merge + post-merge `main` CI, and automated pre-release SLOC reporting (`61,566` effective SLOC) |
| **Design System, Accounts & Full Dex** | Re-skinned the client onto the **Neon Sticker** Tailwind design-token layer, added the Type Chart page, Ditto mascot/boot splash, first-run onboarding and journey badges, moved trainer accounts to a real SQLite + JWT backend (cross-device sync), landed the full 1,025-species National Dex with local artwork/sprites, and added BuildKit layer caching to CI image builds |
| **Game Depth & Multiplayer** | Tuned the MCTS AI tier; added Daily Challenge (six boss tiers, streak rewards, practice replays), a static Lv.1–100 level system with learnset-gated moves and level-normalized ratings, a post-battle recap strip, shareable daily results, corrected Showdown export (legal natures, no invented EV/IV), and the PvP Phase 1 backend (invite-code lobbies, two-human turns, SQLite persistence) |
| **Reliability & Developer Experience** | Added request IDs, structured access logs and a deep `/health` check; expanded CI with coverage reporting, ESLint, Playwright E2E, CD compose/runtime verification, auto-merge and branch hygiene; added a local RAG semantic-search tool for the repository; refreshed this README and [ARCHITECTURE.md](./ARCHITECTURE.md) |
| **v1.0.2 Platform Release** | Shipped **Battle Tower** (Floor-1 team lock, Home progress badge, battle-summary recording & floor settlement persistence), **Champion Challenge** (5 League Champions), **Daily Mimic Puzzle**, **Pokémon Pool**, **Forum & Meta**, **PvP frontend**, **Online PvE** squad-size parity, nginx + FastAPI `gzip` compression (`-86.6%` on `catalog.json`) + IndexedDB skip-redownload bootstrap, classic Pokéball party indicators, single-scroll switch deck, and continuous Lv.1–100 stat scaling. The refreshed re-release makes the blue **Midnight** theme the default for logged-out and newly created accounts, stabilizes the progressive-reveal E2E smoke, and relaxes the forced-switch Streamlit AppTest timeout (`1,125` Vitest tests across 103 files) |

---

## Product Preview

The ten images below were regenerated on 2026-12-25 from the refreshed v1.0.2 tree (`42b727d`) with `frontend/scripts/capture_showcase.mjs`, against the production bundle, bundled catalog and local artwork. They are cold, logged-out visits on the default blue **Midnight** theme and include dedicated mobile arena captures in both portrait (390×844) and landscape (844×390). Captures contain live data: the greeting, featured Daily content, Tier List daily pool and Quick Starter/build rolls can differ by day or run. Pokémon Pool shows its signed-out empty state because the capture has no account or backend.

### Overview & Featured Matchup

<p align="center">
  <img src="docs/assets/screenshot-landing.png" alt="Overview dashboard in the default blue theme with trainer greeting, featured Champion Challenge, Battle Tower, Daily Mimic and activity cards" width="100%">
</p>

### Team Builder & Interactive Pokédex

| Team Builder & Defensive Coverage | Interactive 1025-Species Pokédex |
|---|---|
| <img src="docs/assets/screenshot-team-builder.png" alt="Team Builder showing a three-Pokémon squad, team rating, and live defensive type-coverage matrix" width="100%"> | <img src="docs/assets/screenshot-pokedex.png" alt="Interactive National Dex Pokédex with type filters and base stat totals" width="100%"> |

### Unified Zero-Scroll Battle Arena — Desktop & Mobile

Both **Online** and **Local** battles render the exact same shared `<BattleArenaShell />` with a dedicated 2×2 battlefield grid (mathematically zero HUD/sprite overlap) and locked `100dvh` viewport (zero vertical scrolling during combat).

<table>
  <tr>
    <th align="center" width="76%">Desktop Arena (1280×720 · Zero Scroll · Coach on)</th>
    <th align="center" width="24%">Mobile Arena — Portrait (390×844)</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/assets/screenshot-battle.png" alt="Default-blue zero-scroll local desktop battle arena with Forretress against Sharpedo, HP cards and Coach-annotated moves" width="100%"></td>
    <td align="center"><img src="docs/assets/screenshot-battle-mobile.png" alt="Portrait zero-scroll mobile battle arena with symmetric HUD cards and touch-friendly move controls" width="100%"></td>
  </tr>
  <tr>
    <th align="center" colspan="2">Mobile Arena — Landscape (844×390 · Zero Scroll)</th>
  </tr>
  <tr>
    <td align="center" colspan="2"><img src="docs/assets/screenshot-battle-mobile-landscape.png" alt="Landscape zero-scroll mobile battle arena with a wide 2×2 battlefield, symmetric HUD cards and touch-friendly move controls" width="100%"></td>
  </tr>
</table>

### Post-Battle Summary & Full Combat Record

The scrollable settlement screen aggregates total damage dealt, damage taken, highest single-hit damage (with move name), KOs, MVP/KO badges, remaining HP bars, and a filterable turn-by-turn event record (`All` / `Damage & KOs` / `Status & Stats` / `Switches`).

<p align="center">
  <img src="docs/assets/screenshot-battle-summary.png" alt="Post-battle summary screen showing per-Pokémon damage stats, MVP badge, and filterable battle log" width="100%">
</p>

### Champion Challenge, Pokémon Pool & Tier List Lab

The v1.0.2 client expands the platform beyond standard battles into progression and roster management: **Champion Challenge** (5 iconic League Champions scaled to your lineup), **Pokémon Pool** (grouped custom favorites ready to build or rank when signed in; the cold logged-out capture shows its sign-in empty state), and **Tier List Lab** (drag-and-drop S–D ranking, starting from a date-seeded daily themed pool or a free build).

<p align="center">
  <img src="docs/assets/screenshot-champion.png" alt="Champion Challenge gauntlet featuring Cynthia, Lance, Steven Stone, Red, and Leon" width="100%">
</p>

| Pokémon Pool (signed-out capture) | Interactive Tier List Lab |
|---|---|
| <img src="docs/assets/screenshot-pool.png" alt="Pokémon Pool in the default blue theme showing the signed-out empty state" width="100%"> | <img src="docs/assets/screenshot-tierlist.png" alt="Tier List Lab in the default blue theme showing today's themed pool and an unranked board" width="100%"> |

---

## Engineering Highlights

The project is a **full-stack software engineering project built around a mechanism simulation engine**, not a game prototype. Five areas carry the engineering substance.

### A. Battle Engine Design

**Challenge** — Reproduce faithful turn-based Pokémon mechanics without coupling the rules to any one interface.

**Design decision** — Keep the rules independent of HTTP and React in a standalone Python engine (`src/`) with no UI or web-framework imports. A thin session layer (`src/session/`) adds battle lifecycle (state machine, event recording, turn sequencing) and delegates all rule decisions to the engine. The browser-first runtime mirrors those rules in TypeScript (`frontend/src/battle/engine/`) for offline play; both implementations execute the same parity fixtures so they cannot silently drift.

**Implementation** — `battle.py` resolves the entire turn (speed order → accuracy → damage → status → KO/switch) and returns an ordered event list; `damage.py` owns the damage formula and type chart; `effects.py` owns accuracy, status, and end-of-turn effects; `battle_events.py` records events observably without mutating state.

**Verification** — Exercised through pytest (mechanics, correctness, API, cross-engine parity vectors), Vitest (TypeScript engine, parity, tuning) and reusable sweeps (`scripts/verify_all_moves.py`, `scripts/verify_status_effects.py`).

### B. Backend Architecture

**Challenge** — Expose the battle engine over HTTP while also supporting browser-local and two-human play, keeping concurrent battles independent.

**Design decision** — A layered backend (`src/server/`) with FastAPI routes, Pydantic request/response schemas, a session registry and one `asyncio.Lock` per battle. Online battles are server-authoritative, keyed by `battle_id`; local battles run in the browser's TypeScript engine. Durable trainer data lives in SQLite, and PvP lobbies/sessions are persisted so they survive a restart and are lazily rehydrated.

**Implementation** — `session_manager.py` keeps independent sessions guarded by per-battle locks and restores persisted PvP sessions on demand; `dto.py` converts internal state into frontend-friendly JSON; `schemas.py` defines the API contract, mirrored by `frontend/src/types.ts`. Trainer accounts (`routes/accounts.py`) are stored in SQLite (`account_db.py`, path overridable via `ACCOUNT_DB_PATH`) with PBKDF2-HMAC-SHA256 password hashes and stdlib HS256 JWTs (`auth.py`, 30-day tokens signed with `JWT_SECRET`); saved Pokémon, saved teams and battle history are scoped per user and capped (100 Pokémon / 50 teams / 50 battles). `pvp_db.py` stores invite lobbies and PvP session snapshots (`PVP_DB_PATH`), and `observability.py` adds request IDs and access logs. `routes/pvp.py` exposes the Phase 1 lobby endpoints; turn submission reuses the battle routes under participant authorization.

**Verification** — API and serialization tests assert the contract end-to-end, including the full event-response schema (volatile-status and substitute-HP snapshots), account persistence, PvP lobby flow, two-human session turns and PvP restore from SQLite.

### C. Simulation Correctness

**Challenge** — Implement and verify a large, rule-heavy simulation without silently diverging from official mechanics.

**Design decision** — Encode the rules from authoritative references (Smogon's Pokémon Showdown and damage calculator), and keep *catalog coverage* distinct from *behavioral correctness*.

**Implementation** — The full 937-move catalog is grouped into 14 behavioral classes, and every move produces an observable effect. The 18-type chart, damage formula (per-step floor rounding, STAB, critical hits, stat-stage multipliers), status durations, and residual damage are verified against the official charts.

**Verification** — Dedicated pytest and Vitest suites cover the damage formula, type effectiveness, status/stat stages, move execution and shared cross-engine parity vectors. See [Simulation Correctness & Test Strategy](#simulation-correctness--test-strategy).

### D. Frontend Engineering

**Challenge** — Build a responsive, bilingual, themeable team-builder and battle client that supports both offline local play and server-authoritative online play without letting UI code own either rule engine.

**Design decision** — A React + TypeScript SPA organized as *pages → components → hooks → store → api client*. Online battles replay backend event lists rather than re-simulating in components; local battles call the parity-locked TypeScript engine so they work without a backend.

**Implementation** — A drag-and-drop team builder (`@dnd-kit`), a rule-based type-coverage scoring panel (offensive coverage, shared weaknesses, resistances, species recommendations), a Chinese/English i18n layer, and the **Neon Sticker** design system: Tailwind CSS mapped onto semantic CSS variables in `frontend/src/index.css` (colors, type scale, radii, elevation, motion). Tailwind's preflight stays disabled so legacy stylesheets keep working while pages migrate. There are six themes in paired palettes: the default for logged-out and newly created accounts is the blue `midnight` palette, applied before JavaScript runs; `dark` remains the opt-in purple theme, with `eclipse`, `light`, `daybreak` and `solar` selectable. Explicit and persisted choices always win, and stored legacy IDs migrate (`classic` → `dark`, `ocean` → `midnight`, `meadow` → `solar`). Pages cover Landing/Overview, Team Builder (with Lv.1–100 editing and learnset-gated moves), Pokédex, Type Chart, Local Battle, Online Battle/PvP, Daily Challenge and the Account Hub. Local battles use `frontend/src/battle/engine/`; online battles replay backend events; first-run onboarding, journey badges and Daily Challenge progress are kept per device in `localStorage`.

**Verification** — `tsc --noEmit` type checking, a Vite production build, and 1,125 Vitest tests across 103 files passing at the final v1.0.2 tree, covering the TypeScript engine, cross-engine parity, scoring, daily challenge rewards, recap/share helpers, level data, journeys, onboarding, components and theming (including default-blue and legacy migration cases). Playwright adds a deterministic browser smoke test, including the Pokédex progressive reveal.

### E. DevOps & Deployment

**Challenge** — Make a six-service stack reproducible across environments, distributable as a single artifact, and cheap to verify on every pull request.

**Design decision** — Docker Compose for the full stack, plus a single-image monolith that bundles database, cache, PokéAPI, backend, and frontend with game data baked in.

**Implementation** — `docker-compose.yml` (db/cache/pokeapi/backend/frontend/streamlit) for development and deployment; `deploy/monolith/` for a one-command `docker load` + `docker run` distribution; GitHub Actions for CI, Docker builds and monolith release publishing. Docker builds use BuildKit layer caching (GitHub Actions cache for backend/frontend images, registry cache for the monolith) and keep `npm ci` in a layer independent of source changes, so `cd-verify` restores a warm cache instead of rebuilding cold. CI runs backend pytest with coverage XML/HTML artifacts, frontend ESLint + type-check/build + Vitest v8 coverage reports, and a Playwright Chromium E2E smoke against the production preview. `docker.yml` builds both images and runs a compose/runtime smoke test (health, OpenAPI, nginx proxy and a real battle creation). Auto-merge squash-merges green non-draft same-repo PRs once the required checks are present and every observed check is successful, then explicitly dispatches CI and Docker workflows on `main`; branch hygiene prunes branches whose PR is merged or closed. Coverage is reported and uploaded today, not threshold-gated.

**Verification** — On every push/PR, `.github/workflows/ci.yml` executes the backend, frontend and E2E jobs and `.github/workflows/docker.yml` builds both images plus the CD compose/runtime smoke; auto-merge records post-merge verification on `main`; the monolith workflow publishes a pinned-data release.

---

## System Architecture

```mermaid
flowchart LR
    classDef client fill:#1f2b3a,stroke:#3d5afe,stroke-width:2px,color:#eaf1f8;
    classDef server fill:#243447,stroke:#00c8a0,stroke-width:2px,color:#eaf1f8;
    classDef core   fill:#2a1f3d,stroke:#b388ff,stroke-width:2px,color:#f3ecff;
    classDef data   fill:#1d2a24,stroke:#66bb6a,stroke-width:2px,color:#e6f4ea;
    classDef dev    fill:#332b1d,stroke:#e0a84f,stroke-width:2px,color:#fff4df;

    subgraph Client["Client"]
        direction TB
        React["React + TypeScript UI<br/><i>primary interface</i>"]
        TSEngine["TypeScript battle engine<br/><i>local battles + MCTS tier</i>"]
        BrowserStore[("IndexedDB / localStorage<br/>catalog · progress · daily")]
        Streamlit["Streamlit<br/><i>legacy interface</i>"]
        class React,TSEngine,BrowserStore,Streamlit client;
    end

    subgraph Server["FastAPI backend · src/server"]
        direction TB
        Routes["Routes + Pydantic schemas"]
        SessionMgr["SessionManager<br/><i>per-battle lock · PvP lazy restore</i>"]
        class Routes,SessionMgr server;
    end

    subgraph Core["Domain · src + src/session"]
        direction TB
        BattleSession["BattleSession<br/><i>lifecycle · events · switches</i>"]
        Engine["Python battle engine<br/>battle.py · damage.py · effects.py"]
        class BattleSession,Engine core;
    end

    subgraph Data["Data and persistence"]
        direction TB
        Api["api.py<br/><i>PokéAPI client</i>"]
        PokeAPI[["Local PokéAPI<br/>Django + PostgreSQL + Redis"]]
        AccountDB[("SQLite<br/>accounts · teams · history")]
        PvpDB[("SQLite<br/>PvP lobbies · sessions")]
        Catalog[["Pre-baked catalog + local assets<br/>1,025 species · learnsets"]]
        class Api,PokeAPI,AccountDB,PvpDB,Catalog data;
    end

    subgraph Dev["Developer tooling"]
        Rag["RAG CLI · tools/rag"]
        DKU["DKU gateway :3443<br/>embedding + rerank"]
        class Rag,DKU dev;
    end

    React -->|"HTTP /api/v1"| Routes
    React --> TSEngine --> BrowserStore
    Catalog -->|"bundled in build"| BrowserStore
    Streamlit -->|"direct"| BattleSession
    Routes --> SessionMgr --> BattleSession --> Engine
    SessionMgr --> PvpDB
    Routes --> AccountDB
    Engine -->|"catalog builds"| Api --> PokeAPI
    Api --> Catalog
    Rag -->|"embeddings + rerank"| DKU
```

The backend keeps a strict dependency direction — **engine → session → server → (legacy) interface** — and the engine never imports the server or a UI. In local and Daily Challenge battles the React client runs the TypeScript engine and stores progress in the browser; in server battles, the session manager owns a `BattleSession` behind a per-battle lock and persists eligible PvP sessions for lazy restore. Trainer accounts, saved Pokémon/teams and battle history live in the account SQLite database; invite lobbies and PvP snapshots live in a separate PvP SQLite database. The Streamlit app remains a legacy auxiliary client that reuses the Python engine and session layers.

Pokémon/move data originates in the local PokéAPI, passes through `src/api.py`, and is pre-baked into the catalog and local asset sets shipped with the frontend (including static learnsets). The TypeScript and Python engines share parity vectors so their rules stay aligned. The RAG semantic-search CLI is a standalone developer tool — it indexes repository text into a local JSON store and calls the DKU embedding/rerank gateway; it is never imported by the product runtime. Full module-level detail is in [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Features

- **Data layer** — Searchable full National Dex (1,025 species, Generations 1–9; 937 moves; 18-type chart). The catalog is pre-baked from the local PokéAPI into `frontend/public/data/catalog.json` and shipped with the app, together with local artwork, thumbnails and Gen-5 front/back sprites for every species (4,100 files synced by `scripts/sync_pokemon_assets.py`). IndexedDB and the Service Worker cache (`pbs-offline-v4`) keep everything available offline; stale smaller caches from older builds are ignored.
- **Pokémon builder** — Guided recommendations, manual move browsing, one-click random builds, nature/IV-like stat variation, custom nicknames, and static level editing from Lv.1 to Lv.100.
- **Team building** — Party size 1–6, a build pool, drag-to-reorder, a rule-based **type-coverage analysis** (0–100 score, grade badge, 18-type grid, shared-weakness/resist chips, species recommendations with exact score gain) and a **level-normalized team rating**.
- **Turn-based combat** — Speed-based turn order with priority and Trick Room; STAB; the 18-type chart (including Fairy); critical hits; accuracy checks; the official Generation 5+ damage formula.
- **Status & stat mechanics** — burn, poison, paralysis, sleep, freeze, confusion, flinch; end-of-turn residual damage; stat stages capped at ±6.
- **Battle presentation** — Live activity feed, collapsible full log, normal/fast playback, end screen with replay, and a **battle recap strip** that highlights the biggest hit, first knockout and decisive turn.
- **Daily Challenge** — A deterministic date-seeded boss and six difficulty tiers (T0–T5), with a persisted streak, milestone rewards and practice replays after the first clear. Daily results can be shared via the Web Share API or copied to the clipboard.
- **Static level system** — Level is a builder property (Lv.1–100), not XP grinding: level scales stats, gates the moves a Pokémon can learn through `learnset.json`, and feeds a normalized team rating for fair comparisons. No EV/IV editor is fabricated.
- **Showdown export** — Saved teams can be exported in Pokémon Showdown paste format with legal nature names and only the fields the builder actually knows; no EV/IV spreads are invented. Paste/import is not implemented yet.
- **PvP (Phase 1)** — Invite-code lobbies (six-character, server-generated codes), JWT-authenticated host/guest seats, two-human turn submission through the existing battle routes, and SQLite persistence of lobbies and PvP sessions for lazy restore after a restart. The client has a dedicated PvP sidebar entry with lobby creation/joining, a visual team picker and the two-human match view.
- **Observability** — Every HTTP response carries `X-Request-Id` (an incoming valid ID is preserved, otherwise one is generated); access logs are one structured line per request with method, path, status, duration and request ID. `GET /health` is a deep check reporting API version, uptime, request count, SQLite ping/latency and live in-memory battle-session count.
- **RAG semantic search (developer tool)** — `tools/rag/rag.py` builds a local JSON index of repository chunks using the DKU OpenAI-compatible gateway on port 3443: Qwen3-Embedding-8B embeddings (4096 dimensions) and Qwen3-Reranker-8B reranking. It reads `DKU_API_Key` from the environment or the Windows `HKCU\Environment` registry, and uses only the standard library plus NumPy. It is not a runtime dependency of the app.
- **Internationalization** — Chinese/English UI toggle (default English); Pokémon/move/ability data names stay in English.
- **Type Chart page** — interactive 18×18 attacking (rows) × defending (columns) matrix showing `0`, `½`, `×2` or neutral for every pairing; hovering or selecting a row header highlights that type's offensive row and defensive column. Reachable from the top navigation as the `Type Chart` view.
- **Ditto mascot & boot splash** — a reusable inline-SVG Ditto (`idle`, `happy`, `think`, `celebrate` moods) greets first-time visitors on a short boot splash that plays once per device (~2 s, click to skip, honours `prefers-reduced-motion`), and reappears in onboarding.
- **First-run onboarding** — a three-step modal (welcome → choose your starter → summary) shown once per device on the landing page; finishing it stores the chosen starter locally and opens the Team Builder with that starter pre-selected.
- **Trainer journey badges** — four badges on the landing page (first steps, type master, battler, trainer) unlocked by on-device facts: finishing onboarding, viewing the Type Chart, playing a battle and having an account. Progress is stored per device in `localStorage`, not on the account.
- **Trainer accounts** — register/login against the FastAPI backend (`/api/v1/auth/register`, `/api/v1/auth/login`); the UI shows register/login errors inline. Saved Pokémon, saved teams (including duplicate/rename/delete) and battle history are stored per user in SQLite, so they survive backend restarts and sync across devices. Passwords are hashed with PBKDF2-HMAC-SHA256; sessions use HS256 JWT bearer tokens valid for 30 days, mirrored to `localStorage` for rehydration.
- **Theming & design tokens** — Tailwind CSS mapped onto semantic CSS variables (`--color-*`, type scale, radii, elevation, motion) in `frontend/src/index.css` with the **Neon Sticker** palette. Logged-out visitors and newly created accounts start on the blue `midnight` theme; the six selectable themes are `dark` (purple), `eclipse`, `midnight`, `daybreak`, `light` and `solar`. The compact header toggle moves within the active dark/light pair, the full chooser exposes all six, and the bilingual toggle stays available.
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
5. **Backend API & session** — endpoint contracts, serialization, battle lifecycle, account persistence, PvP lobbies/turns and PvP restore from SQLite.
6. **Frontend engine & algorithms** — Vitest suites for the TypeScript engine, type-coverage scoring, daily-challenge rules/rewards, recap/share helpers, level data, journey progress and theming.
7. **Cross-engine parity** — shared `parity_vectors.json` fixtures are executed against both the TypeScript and Python engines to catch rule drift.
8. **Browser E2E** — a deterministic Playwright Chromium smoke test exercises the production bundle against a mocked API on desktop and mobile.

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
| Battle engines | Python (`src/` + `src/session/`) and TypeScript (`frontend/src/battle/engine/`), tied together by shared parity fixtures; PUCT MCTS tier on both |
| Frontend | React, TypeScript, Vite, Tailwind CSS (design tokens on CSS variables), IndexedDB/localStorage, Service Worker PWA |
| Persistence | SQLite for trainer accounts/history (`account_db.py`) and PvP lobbies/sessions (`pvp_db.py`); HS256 JWT auth (stdlib) for accounts; browser storage for local progress |
| Data | Locally deployed PokéAPI (Django + PostgreSQL + Redis) as the build-time source; pre-baked catalog, learnsets and local artwork/sprites bundled with the frontend |
| Developer tooling | RAG CLI (`tools/rag`, Python stdlib + NumPy) calling the DKU embedding/rerank gateway |
| Testing | pytest with coverage, Vitest with v8 coverage, Playwright Chromium E2E |
| Deployment | Docker, Docker Compose, nginx, single-image monolith |
| CI/CD | GitHub Actions (CI, Docker builds, CD verify, release), auto-merge, branch hygiene |
| Observability | Request IDs, structured access logs, deep `/health` endpoint |

The **primary** interface is the React + TypeScript SPA over FastAPI. Streamlit is retained as a legacy/auxiliary client that reuses the same engine.

---

## Quick Start

### Option A — Single-image distribution (recommended for sharing)

A turnkey one-container build that bundles database, cache, PokéAPI, backend, and frontend with game data baked in. Download a release or build locally, then:

```bash
docker load -i pokemon-battle-sim-stable.tar
printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 32)" > .env
docker run -d --name pokemon -p 80:80 --env-file .env \
  -v pokemon-battle-sim-data:/data \
  pokemon-battle-sim:stable
# open http://localhost
```

`JWT_SECRET` is required (never commit `.env`); the named volume keeps accounts, PvP, Battle Tower and the Pokédex cache across container recreation.

See [DEPLOYMENT.md](./DEPLOYMENT.md) and the [Releases page](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases).

### Option B — Docker Compose

Runs the whole stack (db/cache/pokeapi/backend/frontend/streamlit) with only Docker + Docker Compose:

```bash
cp .env.example .env   # then set a strong JWT_SECRET (openssl rand -hex 32)
docker compose up -d --build
# React game:  http://localhost/
# Streamlit:   http://localhost:8501
docker compose stop   # stop (data volumes are kept)
```

### Option C — Local development (`python dev.py`)

The one-command launcher starts the PokéAPI container, FastAPI, and two React dev servers together — desktop (`:5173`) and mobile (`:5174`, LAN-bound) — while the legacy Streamlit UI is skipped by default:

```bash
python dev.py                      # PokéAPI + FastAPI + React
python dev.py --skip pokeapi       # PokéAPI already running
python dev.py --skip pokeapi,fastapi          # React only
python dev.py --with-streamlit     # also start the legacy Streamlit UI (:8501)
python dev.py --reload             # FastAPI hot reload
```

Service addresses: PokéAPI `http://localhost/api/v2`, FastAPI `http://127.0.0.1:8001`, React desktop `http://localhost:5173`, React mobile `http://localhost:5174` (also LAN-bound at `http://<PC-IP>:5174`), Streamlit `http://localhost:8501` (only with `--with-streamlit`). Logs go to `logs/`; press `Ctrl+C` to stop everything.

**Prerequisites** — the `pokemon-battle` conda environment (or an equivalent venv with `requirements.txt` installed), Node.js for React, and Docker for PokéAPI. `dev.py` auto-locates the conda environment and starts PokéAPI from the sibling `../pokeapi` directory if it isn't running.

> Full environment setup (conda vs. venv, dependency installation, PokéAPI seeding) is documented below under **Setup**.

#### Preview desktop + mobile in a browser

From a fresh checkout, `python dev.py` already serves the dev build at `http://localhost:5173`. The
helper below starts the Vite dev server itself when nothing is listening on `:5173` (and stops it on
exit), then uses the system Chrome/Edge (via `puppeteer-core`; set `CHROME_PATH` to override):

```bash
cd frontend
npm run dev:preview                         # desktop 1440x900 + mobile 390x844 (touch), side by side
npm run dev:preview -- --path "#/battle"    # open another page in both windows
```

The mobile window uses a phone user agent, touch input and a 390x844 viewport — handy for checking
the dock/More sheet and narrow layouts without leaving the desktop. Vite HMR updates both windows.
Close both windows (or press `Ctrl+C`) to stop a server the script started. Like `npm run preview`,
pass `--url <url>` if the dev server runs on another port.

To open the dev build on a **real phone**, `python dev.py` already binds the mobile server to the
LAN interface (`0.0.0.0:5174`) — open `http://<this-PC's-LAN-IP>:5174/` on the phone (same Wi-Fi;
allow Node.js through the Windows Firewall on private networks). The desktop build stays on
`http://localhost:5173`. An API-dependent flow (accounts, PvP lobby) also needs FastAPI on `:8001`,
which `python dev.py` starts by default.

#### Refresh the README screenshots

```bash
cd frontend
npm run build                               # copies local artwork, typechecks and builds dist/
node scripts/capture_showcase.mjs           # verifies geometry and writes the ten docs/assets/screenshot-*.png
node scripts/capture_showcase.mjs --out ../docs/assets   # explicit output directory
```

`capture_showcase.mjs` is the canonical showcase pipeline. It runs **headlessly** against `vite preview` over the production `dist/` (starting and stopping its own preview on port 4173), uses Puppeteer Core with the local Chrome install, leaves the theme key unset, and dismisses the first-run splash/onboarding without selecting a theme. It captures Landing/Overview, Team Builder (after Quick Starter Squad), Pokédex, Champion Challenge, Pokémon Pool, Tier List Lab, Battle Arena desktop plus mobile in portrait and landscape (Coach on, move menu open), and a finished local-battle summary at 2×. It fails unless the cold-start theme resolves to blue `midnight` and the desktop/mobile battle geometry assertions pass. The starter squad, opponent and battle result are regenerated each run; daily content and the greeting also depend on the capture date. No backend is needed. Build through `npm run build` (or run `npm run copy:assets` before a bare `npx vite build`) so local artwork is present in `dist/`.

For a **screenshot sweep of every route** (26 hash routes × English/中文 × desktop/mobile/mobile-landscape
= 156 screenshots plus a `manifest.json` and `report.md`), run:

```bash
cd frontend
npm run screenshots:traverse                 # → frontend/screenshots/traversal/
```

`screenshots:traverse` is headless (Playwright Chromium) against a production `vite preview` bundle
(it reuses an existing preview on `:4173` or starts/stops its own), stubs `/api/**` so it needs no
backend, and records every capture (status, title, page/console errors) in the manifest and report
rather than aborting on a single page. Each PNG is an element screenshot of the shell's content
scroller (`#app-content`): the shell is a fixed viewport-sized frame, so a document `fullPage`
capture would only show that frame. The script pins `--ui-scale` to 1 for deterministic typography
and covers three viewports — desktop 1440×900, mobile portrait 390×844 and mobile landscape
844×390.

The traversal is a gate: any recorded `pageerror`, `console.error`, navigation/settle failure or
failed capture fails the run (exit code 1) after every capture and artifact has been written. Only
console errors matching the explicit allowlist in the script (the preview `/api` proxy's 5xx under
`--real-api`) are listed separately and tolerated. The same traversal runs in CI
(`Screenshot traversal (desktop + mobile, en + zh)`) and uploads `screenshots-traversal` as an
artifact.

#### Ask a local AI about the codebase (AnythingLLM)

On this workstation an [AnythingLLM](https://anythingllm.com/) container runs at
<http://localhost:3001>. Open the **Pokemon Battle Simulator** workspace and ask questions about the
project's architecture, battle engine, API, CI or design docs — answers cite the source documents.
The curated docs/source set can be refreshed after edits with:

```bash
node scripts/sync_anythingllm.mjs
```

Deployment details, data location, model configuration and troubleshooting are in
[docs/anythingllm-local.md](./docs/anythingllm-local.md). API keys stay in the local AnythingLLM
data directory and are never committed to this repository.

#### Keep the public showcase in sync

README screenshots and public docs are mirrored to the open-core public repository through a
whitelist-controlled script — see [docs/sync-public.md](./docs/sync-public.md) for the whitelist,
the `node scripts/sync_public.mjs` dry-run/apply flow, and the automated CI sync. Showcase
facades on all three repositories are checked together with
`python scripts/showcase_facades.py --public ../pokemon-battle-sim --org ../.github`; the org
profile's `?v=` cache-buster is refreshed by `scripts/update_org_profile.py`, which
`scripts/update_docs.ps1` invokes automatically as part of its PR flow.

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

The React client ships with a pre-baked catalog and local artwork/sprites, so playing in the browser does not require a running PokéAPI. A locally deployed PokéAPI at `http://localhost/api/v2` (override with `POKEAPI_BASE_URL`) is still used by the backend's catalog builds, the legacy Streamlit UI, the opt-in live-API sweep tests and the scripts that regenerate `catalog.json` / local assets (`scripts/export_static_catalog.py`, `scripts/sync_pokemon_assets.py`).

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
# Backend unit/API suite with coverage (same shape as CI; no live PokéAPI needed)
python -m pytest tests/ -q --cov=src --cov-branch --cov-report=term-missing

# Opt-in live sweeps against a running local PokéAPI
RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest tests/ -q

# Frontend: lint, build (typecheck + Vite), and Vitest with coverage
cd frontend && npm run lint && npm run build && npm run test:coverage

# Browser smoke test (requires Playwright Chromium)
cd frontend && npx playwright install chromium && npm run test:e2e
```

CI uploads coverage reports and summaries for both backends/frontends but does not currently enforce a coverage percentage threshold. The suite totals and the counts quoted in this README drift as tests are added; prefer the CI run for the current numbers.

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
| `src/server/` | FastAPI app, Pydantic schemas, DTOs, session manager with PvP lazy restore, routes (including `pvp.py`), trainer-account SQLite store (`account_db.py`), PvP SQLite store (`pvp_db.py`), JWT auth (`auth.py`) and observability middleware/logging (`observability.py`) |
| `src/assets/` | Local artwork (`pokemon_webp/`), thumbnails (`pokemon_thumbnails/`) and Gen-5 front/back sprites (`pokemon_sprites/`) for all 1,025 species |
| `src/ui/` | Legacy Streamlit UI |
| `frontend/` | React + TypeScript SPA (pages, components, hooks, store, api client, utils), browser-local engine under `src/battle/engine/`, Daily Challenge/level/recap utilities, Playwright E2E specs, Tailwind design tokens in `src/index.css` + `tailwind.config.js`, bundled catalog/assets under `public/` |
| `tools/rag/` | Standalone RAG semantic-search CLI and its store directory (`index`, `list`, `query`); see [tools/rag/README.md](./tools/rag/README.md) |
| `tests/` | pytest suite (mechanics, correctness, API, serialization) |
| `scripts/` | Verification sweeps (`verify_all_moves.py`, `verify_status_effects.py`), catalog/asset generators (`export_static_catalog.py`, `sync_pokemon_assets.py`), `release.ps1`, `test_release_smoke.ps1`, and `code_metrics.py` |
| `move_categories/` | Per-category move manifests (JSON) |
| `deploy/` | nginx config + single-image monolith build |
| `docs/` | API/contract docs, local-runtime notes, and the [team workflow](./docs/team-workflow.md) |
| `.github/workflows/` | CI (pytest/coverage, frontend lint/build/Vitest/coverage, Playwright E2E), Docker image builds + CD verify, auto-merge, branch hygiene and release publishing |

Module-level explanations are in [ARCHITECTURE.md](./ARCHITECTURE.md). Code-volume metrics are in [CODE_STATS.md](./CODE_STATS.md).

---

## Documentation

| Document | Purpose |
|---|---|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Layering, module responsibilities, API contract, data flow, design principles |
| [API documentation](./docs/api/README.md) | HTTP contract, endpoint reference, battle event protocol, error handling |
| [Local runtime](./docs/local-runtime.md) | Browser-first offline battle runtime (engine, data store, status) |
| [RAG tool](./tools/rag/README.md) | Local semantic search for repository text: indexing, reranking and querying through the DKU gateway |
| [Local research assistant](./docs/anythingllm-local.md) | AnythingLLM workspace for asking cited questions about the project; refresh with `scripts/sync_anythingllm.mjs` |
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

- **Battle format** — single-battle, party-based (1–6 Pokémon per side): local/daily or AI battles plus invite-code PvP lobbies and two-human matches. There is no ranked matchmaking, leaderboard, spectator mode or PvP battle history yet, and the PvP API does not expose forfeit/active-match listing.
- **Held items & bag** — the battle bag is not yet functional; held-item interactions are implemented but partially untested (see the 20 held-item moves above).
- **Condition-dependent branches** — 64 moves (held-item/ability/field-condition) await dedicated condition-specific tests.
- **Session persistence** — AI/server battle sessions live in memory (single worker) and are lost on restart. Invite lobbies and PvP snapshots are stored in PvP SQLite and eligible PvP sessions are restored lazily, but this is a single-process design rather than a horizontally scaled matchmaking service. Trainer accounts, saved Pokémon/teams and finished battle history are persisted separately; local and daily progress stays in the browser. The Docker Compose backend and monolith image keep the account, PvP and Battle Tower SQLite files plus the Pokédex cache on the `/data` volume; plain development runs default them to the user's home directory.
- **Account secret & scope** — JWTs are signed with `JWT_SECRET`; when unset the backend falls back to a development key. The Docker Compose backend requires `JWT_SECRET` and the monolith image refuses to start when it is unset or set to the public development fallback, so production deployments must supply their own strong secret. Accounts are username/password only (no email, OAuth or password reset yet).
- **Per-device progress** — onboarding choices, the boot-splash "seen" flag, journey badges and Daily Challenge state live in browser storage; they are not synced to the trainer account or across devices. The account hub does not yet show PvP history.
- **Theming** — the six CSS-variable themes share the Tailwind token layer, with `midnight` as the default blue palette and `dark` as the opt-in purple one; some legacy screen regions still use pre-design-system stylesheets while pages migrate.
- **Legacy Streamlit UI** — maintained as an auxiliary client, not the primary interface.
- **RAG tool** — requires a valid `DKU_API_Key` and network access to the DKU gateway; it is a developer convenience, not part of the deployed app or CI, and its local index must be rebuilt when repository text changes.
- **Documentation previews** — the README screenshots are generated from the production bundle on a cold logged-out visit; refresh them with `cd frontend && npm run build && node scripts/capture_showcase.mjs` (see **Option C**). Daily content and randomized Quick Starter/battle details can differ from the committed images.

Roadmap focuses on PvP follow-ups (presence/reconnect, resign/forfeit, ranked play and history), condition-specific move coverage, battle bag/held-item completion, account-level daily progress, and keeping the API/OpenAPI descriptions current as PvP evolves.

---

## References, License & Credits

The battle system is developed with reference to the mechanics of the following open-source projects (no code is copied):

- **[Pokémon Showdown](https://github.com/smogon/pokemon-showdown)** — turn resolution, move execution, abilities, status, stat changes.
- **[Pokémon Damage Calculator](https://github.com/smogon/damage-calc)** — damage formulas and generation-specific mechanics.

This project adopts an **Open-Core** portfolio model: releases up to and including `v1.0.2` were published under the Apache License 2.0 (which remains irrevocable for those historical releases); commits and releases after `v1.0.2` are licensed under the [PolyForm Noncommercial License 1.0.0](./LICENSE) (`Required Notice: Copyright (c) 2026 Yichen Wu`). See the [Public Deployment & Open-Core Plan](./docs/public-deployment-plan.md).

Pokémon and all related names, sprites, and trademarks are the property of Nintendo, Game Freak, and The Pokémon Company. This is a non-commercial fan project and is **not affiliated with, endorsed by, or sponsored by** any of those companies or by Smogon. Third-party software, data, and references are listed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

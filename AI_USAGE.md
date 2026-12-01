# AI Usage Acknowledgement

This document records **how AI was used** to build the Pokémon Battle Simulator, in line with the course requirement that *"each function or section of code that was AI generated needs to be identified."*

## Summary

- **Member:** Yichen Wu
- **Tools used:** Codex and DeepSeek (AI coding assistants)
- **Scope of AI involvement:** essentially the entire codebase was written *with* AI assistance. I (Yichen Wu) defined the product scope, the feature list, the move-category taxonomy, the testing criteria, and made all design decisions; the AI helped generate the code, explain unfamiliar mechanics, and draft tests and documentation, which I then reviewed and verified.
- **How the two tools were used:** I used **Codex** primarily for in-editor code generation, refactoring, and multi-file changes (building the FastAPI/React stack, wiring components, and containerising the app), and **DeepSeek** for reasoning through difficult mechanics and debugging — for example working out the Generation 5+ damage formula, the type-chart edge cases, the forced-switch flow, and diagnosing why certain moves resolved with no effect.

## How code is marked

Every source file carries an explicit marker at the top so that AI involvement is visible in the code itself, not only in this document:

- **Python** — each module docstring ends with:
  > `AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.`

- **TypeScript / JavaScript** — each file begins with:
  > `// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.`

Because the assistance was pervasive (not isolated to a few functions), the project identifies AI generation at **file / section granularity** (each file is a self-contained section of the codebase), which is the granularity that keeps the marker honest and greppable while avoiding thousands of noisy inline comments.

---

## Module-by-module breakdown

### 1. Battle engine (`src/`)

| File | What it does | How AI was used |
|---|---|---|
| `src/battle.py` | Core turn resolution, damage application, end-of-turn effects, switch flow | AI generated the turn pipeline and helped reproduce Gen 5+ mechanics; I reviewed against Smogon/Bulbapedia |
| `src/damage.py` | Damage formula, 18-type chart, stat-stage multipliers | AI implemented the official formula & rounding; I verified edge cases |
| `src/effects.py` | Accuracy checks, status application, residual damage | AI generated; I cross-checked probabilities/durations |
| `src/models.py` | Typed dataclasses for all battle state | AI generated the data model |
| `src/battle_events.py` | Observational battle-event recorder (normal-speed playback) | AI generated; I verified it never mutates state |
| `src/party.py` | Per-side party and persistent HP | AI generated |
| `src/rng.py` | Scoped, thread-safe RNG injection | AI generated |
| `src/state.py` | Streamlit session-state init/reset | AI generated |
| `src/api.py` | PokéAPI client (fetch + parse, caching) | AI generated the parsing logic |

### 2. Battle session layer (`src/session/`)

| File | What it does | How AI was used |
|---|---|---|
| `src/session/battle_session.py` | Streamlit-free battle lifecycle manager (HP, log, event stream, knockouts, switches) | AI generated; I verified it delegates all rules to the engine |
| `src/session/ai.py` | Opponent move selection | AI generated |
| `src/session/factory.py` | Session construction / state transfer | AI generated |
| `src/session/party.py` | Party serialization helpers | AI generated |
| `src/session/switch.py` | Forced-switch handling | AI generated |

### 3. FastAPI server (`src/server/`)

| File | What it does | How AI was used |
|---|---|---|
| `src/server/app.py` | FastAPI app entry point + error handlers | AI generated |
| `src/server/schemas.py` | Pydantic request/response models | AI generated |
| `src/server/dto.py` | Data-transfer-object helpers | AI generated |
| `src/server/session_manager.py` | In-memory registry + per-battle `asyncio.Lock` | AI generated |
| `src/server/planning.py` | Move recommendation & stat-preview service | AI generated (migrated from UI) |
| `src/server/routes/battles.py` | Battle HTTP routes | AI generated |
| `src/server/routes/pokedex.py` | Pokédex/recommend/stats HTTP routes | AI generated |

### 4. Streamlit UI (`src/ui/`)

| File | What it does | How AI was used |
|---|---|---|
| `src/ui/screens/*.py` | landing / init / battle / battle-log / result / developer screens | AI generated; I iterated on layout & polish |
| `src/ui/components.py`, `layout.py`, `cache.py`, `sprites.py`, `sortable.py`, `presentation.py` | Reusable UI helpers, sprite rendering, drag-sort, event presentation | AI generated |

### 5. React frontend (`frontend/`)

| File | What it does | How AI was used |
|---|---|---|
| `frontend/src/pages/*.tsx` | Landing / team builder / Pokédex / battle pages | AI generated; I iterated on UX |
| `frontend/src/components/**` | Battle cards, health bars, selectors, tooltips, drag-drop cards | AI generated |
| `frontend/src/hooks/*.ts` | Battle polling/playback, bootstrap, drag state | AI generated |
| `frontend/src/store/teamBuilder.tsx` | Team/pool state + `sessionStorage` persistence | AI generated |
| `frontend/src/api/client.ts` | HTTP client for FastAPI | AI generated |
| `frontend/src/utils/*.ts` | Formatting, local image lookup, event presentation | AI generated |
| `frontend/vite.config.ts`, `frontend/scripts/*.mjs` | Build config, asset copy, verification scripts | AI generated |

### 6. Entry points & tooling

| File | What it does | How AI was used |
|---|---|---|
| `app.py` | Streamlit entry point | AI generated |
| `dev.py` | One-command launcher (PokéAPI + FastAPI + Streamlit + React) | AI generated |
| `scripts/*.py`, `src/scripts/*.py` | Move/status verification & asset download utilities | AI generated |

### 7. Tests (`tests/`)

All 48 test files were drafted with AI assistance. I reviewed each test, confirmed it exercised real game rules (not implementation details), and fixed failures the assistants surfaced. The suite covers 937 moves, the damage formula, status effects, the type chart, session isolation, and API endpoints.

---

## How AI helped me learn (per the assignment)

1. **Mechanics understanding** — I used the AI to explain the exact Generation 5+ damage formula, type-chart edge cases, status-effect probabilities, and move-category semantics, then confirmed them against Bulbapedia/Smogon before accepting any code.
2. **Architecture** — the AI proposed the engine → session → server → UI layering and the per-battle locking model; I chose the final split and enforced the "UI never re-implements game rules" constraint.
3. **Debugging** — when tests failed (e.g. damage rounding, draining-move healing, forced-switch flow), the AI helped locate the cause; I wrote the failing test first, then fixed the code.
4. **Web stack** — I learned FastAPI/Pydantic DTOs, React hooks/context, and drag-and-drop patterns by reviewing and adapting the generated code.

I remain responsible for the final correctness and quality of every file in this repository.

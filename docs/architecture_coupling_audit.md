# Architecture Coupling & Complexity Audit

Measured snapshot of module sizes and coupling boundaries across `pokemon-battle-sim` (`main` at `c2fd927`), guiding ongoing decoupling refactors.

## Dependency Direction (Verified Acyclic)

- **Python Backend**: `src/` (pure engine) -> `src/session/` (lifecycle & AI) -> `src/server/` (FastAPI routes/DTO/schemas) -> `src/ui/` (legacy Streamlit)
- **React/TS Frontend**: `types.ts` -> `battle/engine/*` (pure rules) -> `battle/runtime/*` -> `hooks/` & `store/` -> `components/` -> `pages/`

## Top Complexity Hotspots

| Layer | Module | Lines | Primary Responsibility | Coupling / Refactor Status |
|---|---|---:|---|---|
| Frontend Engine | `battle/engine/battleEngine.ts` | 1,209 | Turn loop, state serialization, transform, hazards, EoT | **Decomposed in this PR**: extracted `engineTypes.ts` + `engineField.ts`, removed dead `chooseAiMove`/`chooseAiSwitch` duplicates (~300 lines reduced) |
| Frontend Builder | `components/team/PokemonBuilder.tsx` | 790 | Species browser + move editor + stat tuning + submit | Recommended next split: `SpeciesPicker`, `MoveEditor`, `StatsTuner` |
| Frontend Pages | `pages/TeamBuilderPage.tsx` | 518 | Mode select, AI difficulty, player/opponent squad builder | Split into focused wizard steps in the wizard refactor PR |
| Frontend AI | `battle/engine/mcts.ts` | 482 | PUCT simultaneous-move search & evaluation | Cleanly decoupled; reuses `scoreAiMove` from `ai.ts` |
| Frontend Pages | `pages/LocalBattlePage.tsx` | 459 | Local runtime adapter + presets | Shares `<BattleArenaShell />` with online `BattlePage.tsx` |
| Frontend Arena | `components/battle/BattleArenaShell.tsx` | 414 | Shared desktop/mobile arena & summary shell | Pure presentation; zero rule calculation |
| Backend Engine | `src/battle.py` | 1,572 | Turn resolution & move dispatcher | Already decomposed into 7 acyclic modules (`battle_constants`, `battle_transform`, `battle_helpers`, `battle_switching`, `battle_status_moves`, `battle_end_of_turn`, `battle`) |
| Legacy UI | `src/ui/screens/init_screen.py` | 1,455 | Legacy Streamlit setup screen | Frozen (maintenance-only; React SPA is primary client) |

## Cross-Engine Parity Contract

Online (Python `src/damage.py` + `src/effects.py`) and Offline (TypeScript `frontend/src/battle/engine/damage.ts` + `typeChart.ts`) engines now share a single canonical fixture: **`frontend/src/battle/engine/parity_vectors.json`** (co-located inside `frontend/` so Docker frontend builds can typecheck tests cleanly while keeping `tests/` excluded from `.dockerignore`).

- Python CI (`pytest tests/test_engine_parity_vectors.py`) asserts every vector matches online math.
- Frontend CI (`vitest run src/battle/engine/parityVectors.test.ts`) asserts the exact same vectors match offline math.

Any future rule change that drifts between online and offline engines fails CI immediately.

## Next Recommended Decoupling Steps

1. Split `PokemonBuilder.tsx` (790 LOC) into `SpeciesPickerStep`, `MoveBuildStep`, and `StatTuningStep`.
2. Split `TeamBuilderPage.tsx` (518 LOC) into focused multi-step setup views (Mode -> AI Tier -> Player Squad -> Opponent Squad Difficulty).
3. Extract `moveEffectsHandlers.ts` from `battleEngine.ts`'s remaining move-effect switch branches when adding held items or doubles support.

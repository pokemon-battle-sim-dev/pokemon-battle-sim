# Architecture Coupling & Complexity Audit

Measured snapshot of module sizes and coupling boundaries across `pokemon-battle-sim` (updated for **`v1.0.1`**), guiding ongoing decoupling refactors.

## Dependency Direction (Verified Acyclic)

- **Python Backend**: `src/` (pure engine) -> `src/session/` (lifecycle & AI) -> `src/server/` (FastAPI routes/DTO/schemas) -> `src/ui/` (legacy Streamlit)
- **React/TS Frontend**: `types.ts` -> `battle/engine/*` (pure rules) -> `battle/runtime/*` -> `hooks/` & `store/` -> `components/` -> `pages/`

## Completed v1.0.1 Decoupling Milestones

| Layer | Module | Status |
|---|---|---|
| Frontend Engine | `battle/engine/battleEngine.ts` | Extracted `engineTypes.ts` + `engineField.ts`, removed dead AI duplicates (~300 LOC reduced) |
| Frontend AI | `battle/engine/mcts.ts` | Upgraded to calibrated sigmoid PUCT + Move & Reserve Switch search (reuses `scoreAiMove` from `ai.ts`) |
| Frontend Setup | `pages/TeamBuilderPage.tsx` | Split into 4 wizard pages (`ModeStepPage`, `AiDifficultyStepPage`, `SquadBuilderStepPage`, `OpponentDifficultyStepPage`) + dedicated `SquadVaultModal.tsx` |
| Frontend Accounts | `data/accountStore.ts` + `utils/trainerProfile.ts` | Offline-first IndexedDB accounts decoupled from `AccountDropdown.tsx`, `AccountPage.tsx`, and `SavedTeamDeckCard.tsx` |
| Frontend Summary | `utils/battleStats.ts` | Pure event-stream aggregator with independent `playerMvpKey` and `opponentMvpKey` |
| Backend Engine | `src/battle.py` | Split into 7 acyclic modules (`battle_constants`, `battle_transform`, `battle_helpers`, `battle_switching`, `battle_status_moves`, `battle_end_of_turn`, `battle`) |
| Release Factory | `.github/workflows/auto-merge.yml` + `scripts/code_metrics.py` | Green-PR auto-merge, post-merge `main` CI dispatch, and pre-release SLOC reporting |

## Cross-Engine Parity Contract

Online (Python `src/damage.py` + `src/effects.py`) and Offline (TypeScript `frontend/src/battle/engine/damage.ts` + `typeChart.ts`) engines now share a single canonical fixture: **`frontend/src/battle/engine/parity_vectors.json`** (co-located inside `frontend/` so Docker frontend builds can typecheck tests cleanly while keeping `tests/` excluded from `.dockerignore`).

- Python CI (`pytest tests/test_engine_parity_vectors.py`) asserts every vector matches online math.
- Frontend CI (`vitest run src/battle/engine/parityVectors.test.ts`) asserts the exact same vectors match offline math.

Any future rule change that drifts between online and offline engines fails CI immediately.

## Next Recommended Decoupling Steps

1. Split `PokemonBuilder.tsx` (790 LOC) into `SpeciesPickerStep`, `MoveBuildStep`, and `StatTuningStep`.
2. Split `TeamBuilderPage.tsx` (518 LOC) into focused multi-step setup views (Mode -> AI Tier -> Player Squad -> Opponent Squad Difficulty).
3. Extract `moveEffectsHandlers.ts` from `battleEngine.ts`'s remaining move-effect switch branches when adding held items or doubles support.

# Browser-First Local Battle Runtime

Status: **in progress** — the local battle runtime is implemented and runs
offline for single-player; the backend remains fully available and unchanged.

## Goal

Run single-player battles entirely in the browser, without a continuously
available FastAPI backend, while retaining the backend for Pokémon data, and
future accounts / cloud saves / matchmaking / server-authoritative PvP.

## What is implemented

| Layer | Status | Location |
|---|---|---|
| Runtime contracts | Done | `frontend/src/battle/runtime/contracts.ts` |
| Animation runtime adapter | Done | `frontend/src/battle/runtime/animationRuntimeAdapter.ts` |
| Type chart + stage math | Done | `frontend/src/battle/engine/typeChart.ts` |
| Deterministic PRNG | Done | `frontend/src/battle/engine/rng.ts` |
| Damage formula (standard) | Done | `frontend/src/battle/engine/damage.ts` |
| Minimal battle engine | Done | `frontend/src/battle/engine/battleEngine.ts` |
| Local persistence (IndexedDB) | Done | `frontend/src/data/localStore.ts` |
| Local battle UI | Done | `frontend/src/pages/LocalBattlePage.tsx` (`#/local-battle`) |
| Service Worker / offline shell | **Deferred** | see below |

## Architecture

```
Browser                          Backend (unchanged)
  React UI ──► LocalBattlePage    FastAPI ──► PokéAPI data services
  Battle runtime (engine)          (accounts / cloud saves / PvP: future)
  Animation runtime (playback)
  Local data store (IndexedDB)
```

- The browser engine is a **rule-level port** of the Python engine
  (`src/battle.py` / `src/damage.py`), not a byte-identical copy. Random
  numbers use a deterministic JS PRNG; deliberate differential tests pin the
  deterministic paths to the Python `tests/test_correctness.py` expectations.
- The animation runtime consumes the **same ordered `BattleEvent` stream** the
  backend produces; it never mutates battle state.

## What still requires the network

- The Pokédex **catalog** (species/moves/type chart) is still loaded from the
  backend at bootstrap (`useBootstrap`). A versioned local data-pack is the
  next step before full offline team-building.
- **Online battles** and the full FastAPI battle path.
- Any future accounts / cloud saves / matchmaking.

## Offline acceptance (current state)

| Criterion | Status |
|---|---|
| Launch the app offline | ⚠️ bootstrap still calls the backend; the `#/local-battle` route renders without it, but the landing page shows an error banner |
| Access essential data | ⚠️ catalog is not yet cached locally |
| Load saved teams | ✅ via IndexedDB (`localStore`) + team builder |
| Start single-player battles | ✅ (`#/local-battle`) |
| Complete battles | ✅ |
| View battle animations | ✅ (event stream → playback) |
| Save battle results locally | ✅ (`localStore.saveResult`) |

## Cross-cutting guarantees (Phase 1–2)

- Events have deterministic order + stable monotonic `sequence`.
- Explicit runtime phase (`idle/ready/resolving/finished`).
- Animation never mutates battle state (contract invariant).
- No Service Worker until a reliable resource/data inventory exists
  (constraint #10).

## Remaining work (separate follow-ups)

1. **Engine completeness** — status conditions, abilities, switching,
   Transform, weather/terrain, and the 300+ lines of special-case moves in
   `battle.py` are not yet ported.
2. **Local data-pack** — persist the Pokédex catalog to IndexedDB and serve
   sprite/catalog assets from a versioned local pack.
3. **Service Worker** — app-shell / JS/CSS / asset caching + cache versioning,
   after the data inventory is established.
4. **Deployment** — evaluate Cloudflare Pages for the static frontend; keep the
   backend independently deployable.

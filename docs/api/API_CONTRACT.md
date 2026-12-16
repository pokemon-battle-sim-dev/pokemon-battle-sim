# API Contract

## Overview

The backend is the single source of truth for battle state. The frontend never
recomputes HP, PP, winner, turn counts, or battle mechanics — it only renders
what the backend returns and animates the recorded event stream.

**The authoritative contract is the generated OpenAPI document** at
`/openapi.json`, produced by FastAPI from the Pydantic models in
`src/server/schemas.py` and the route decorators in `src/server/routes/*.py`.

## Layers

- **`src/server/schemas.py`** — Pydantic request/response models (the transport
  contract).
- **`src/server/dto.py`** — pure converters from live `BattleSession` objects to
  JSON-safe dicts; never a second source of truth.
- **`src/server/routes/battles.py`** / **`pokedex.py`** — HTTP endpoints.
- **`frontend/src/types.ts`** — TypeScript interfaces mirroring the Pydantic
  models.
- **`frontend/src/api/client.ts`** — thin `fetch` wrapper over `/api/v1`.

## How to add or change an endpoint safely

1. Define (or update) the Pydantic request/response model in `schemas.py`.
2. Wire it into the route with `response_model=...` and a `summary`/`description`
   and a `tags=[...]` group.
3. Keep the DTO converter in `dto.py` returning the exact fields the model
   declares (additive fields are fine; removing/renaming is a breaking change).
4. Mirror the change in `frontend/src/types.ts` if it affects transport and add
   or update the matching method in `frontend/src/api/client.ts`.
5. Add a contract test in `tests/server/` that asserts the route is registered
   and returns the declared model shape.
6. Run the backend and frontend test suites (see the CI workflow).

**Do not** change an endpoint path without a compatibility reason, and do not
change response field names or semantics — the frontend and future animations
depend on the event/state shapes being stable.

## Frontend–backend type synchronization policy

OpenAPI TypeScript code generation was evaluated and is **not currently
introduced**:

- The transport surface is small (one state model, one event model, a handful
  of team-building responses) and changes infrequently.
- Adding a codegen toolchain (`openapi-typescript` + a build step) would add a
  dependency and a generation pipeline for a surface that a small hand-written
  `types.ts` already covers.
- Frontend-only UI types (e.g. drag-and-drop state, view state) must stay out of
  the backend contract anyway, so a fully-generated type layer would still need
  a hand-written boundary.

**Manual sync policy** (enforced by contract tests, see below):

- Transport types in `frontend/src/types.ts` stay byte-for-byte aligned with
  `src/server/schemas.py` field names, nullability, and nesting.
- Any change to a Pydantic model **must** be mirrored in `types.ts` in the same
  commit.
- A CI check (contract test + TypeScript build) catches drift.

If the API grows significantly (more entities, more endpoints), revisit codegen
with `openapi-typescript` — regenerate from `/openapi.json` and keep the
frontend-only UI types in a separate file.

## Contract tests

- Backend: `tests/server/` asserts the OpenAPI document is generated, routes are
  registered with the declared models, and responses match their models (see
  `tests/server/test_api_*.py` and the contract-specific test).
- Frontend: `npm test` (Vitest) plus `npm run build` (tsc type-check) in CI.

The CI workflow is `.github/workflows/ci.yml`.

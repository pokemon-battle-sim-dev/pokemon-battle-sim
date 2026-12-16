# API Documentation

This directory documents the HTTP contract between the React frontend and the
FastAPI backend. It is derived from the actual implementation — read it together
with the generated OpenAPI document at [`/openapi.json`](/openapi.json).

## Quick access

| Resource | URL |
|---|---|
| Swagger UI (interactive) | `http://127.0.0.1:8001/docs` |
| ReDoc | `http://127.0.0.1:8001/redoc` |
| OpenAPI JSON (authoritative contract) | `http://127.0.0.1:8001/openapi.json` |

> **Note on Swagger UI**: the `/docs` page loads Swagger UI's JavaScript/CSS
> from the jsDelivr CDN. In an offline or CDN-restricted environment it can
> render blank. The machine-readable **`/openapi.json` is always authoritative**
> and is what the contract tests and any TypeScript generation consume.

## Documents

| Document | Contents |
|---|---|
| [API_CONTRACT.md](./API_CONTRACT.md) | How the contract works, how to change it safely, type-sync policy |
| [BATTLE_API.md](./BATTLE_API.md) | Battle endpoints, request/response models, status codes |
| [POKEDEX_API.md](./POKEDEX_API.md) | Pokédex / team-building / planning endpoints |
| [BATTLE_EVENT_PROTOCOL.md](./BATTLE_EVENT_PROTOCOL.md) | Event types, field semantics, sequence semantics, authoritative-state model |
| [ERROR_HANDLING.md](./ERROR_HANDLING.md) | Error envelope, codes, and status codes |

## Example payloads

See [`examples/`](./examples/) for real, hand-verified JSON request/response
shapes:

- `create-battle.json` — `POST /api/v1/battles`
- `battle-state.json` — `GET /api/v1/battles/{id}`
- `turn-action.json` — `POST /api/v1/battles/{id}/moves`
- `battle-events.json` — `GET /api/v1/battles/{id}/events`
- `pokedex-cache-status.json` — `GET /api/v1/pokedex/cache/status`
- `pokemon-build.json` — `POST /api/v1/pokemon/build`

## How the frontend connects

The frontend uses a thin client at `frontend/src/api/client.ts` with base URL
`/api/v1`. During local development, Vite proxies/calls the backend at
`http://127.0.0.1:8001` (CORS is enabled for `*` in development). Transport
types live in `frontend/src/types.ts` and mirror the Pydantic models in
`src/server/schemas.py`.

See [API_CONTRACT.md](./API_CONTRACT.md) for the manual type-sync policy.

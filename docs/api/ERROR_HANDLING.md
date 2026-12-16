# Error Handling

All business errors use a uniform JSON envelope:

```json
{ "detail": { "code": "STABLE_CODE", "message": "Human-readable message." } }
```

The frontend client (`frontend/src/api/client.ts`) reads `detail.code` /
`detail.message` and throws an `ApiError(status, code, message)`.

## Error codes

| Status | Code | Meaning |
|---|---|---|
| 400 | `INVALID_MOVE` | The selected move index is invalid. |
| 400 | `NO_PP` | The selected move has no PP left. |
| 400 | `INVALID_SWITCH` | The switch target is invalid (index/active/fainted). |
| 400 | `INVALID_ABILITY` | The ability is not valid for this species (Pokédex/build). |
| 404 | `BATTLE_NOT_FOUND` | No battle with this `battle_id`. |
| 404 | `POKEMON_NOT_FOUND` | Unknown Pokémon species (Pokédex/build/recommend/stats). |
| 409 | `BATTLE_FINISHED` | The battle is already finished. |
| 409 | `INVALID_STATE` | The battle is not in a state that allows this action. |
| 409 | `SWITCH_REQUIRED` | A substitute must be chosen before acting. |
| 422 | `INVALID_MODE` | The battle mode is not `fast`/`normal`. |
| 422 | *(Pydantic)* | Request body failed validation (FastAPI's `HTTPValidationError` shape). |
| 500 | `INTERNAL_ERROR` | Unexepected server error (generic; see below). |
| 503 | `POKEDEX_NOT_READY` | The Pokédex cache has not been initialized. |

The Pokédex cache status endpoint additionally reports `FAILED` with
`error_code` `POKEDEX_BUILD_FAILED` or `POKEDEX_UPSTREAM_FAILED` (see
[`examples/pokedex-cache-status.json`](./examples/pokedex-cache-status.json)).

## Behavior notes

- **`ValueError` from `BattleSession`** is translated to a typed HTTP error by
  `_map_value_error` in `src/server/routes/battles.py` (matching on message
  fragments). Do not change a business error's message without updating that
  mapping, or it will fall back to a generic `INVALID_STATE` 409.
- **Unexpected errors** return a generic 500 `INTERNAL_ERROR` and never leak the
  stack trace. `BattleSession` has no transaction rollback, so after a 500 the
  client must treat the operation as failed and re-read state before continuing.
- **Pydantic validation errors** (422) use FastAPI's default
  `{"detail": [...]}` shape, which differs from the business-error envelope.
  Documenting requests accurately minimizes these.

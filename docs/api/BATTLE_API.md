# Battle API

Base path `/api/v1`. All endpoints return JSON. The full interactive contract is
at [`/openapi.json`](/openapi.json).

## Endpoints

| Method | Path | Description | Response model |
|---|---|---|---|
| `POST` | `/battles` | Create + initialize a battle | `CreateBattleResponse` (201) |
| `GET` | `/battles/{battle_id}` | Full authoritative state | `BattleStateResponse` |
| `PATCH` | `/battles/{battle_id}/mode` | Set playback mode | `ModeUpdateResponse` |
| `POST` | `/battles/{battle_id}/moves` | Submit a move | `TurnActionResponse` |
| `POST` | `/battles/{battle_id}/switch` | Submit a switch | `TurnActionResponse` |
| `GET` | `/battles/{battle_id}/events` | Ordered event stream | `BattleEventsResponse` |
| `GET` | `/battles/{battle_id}/result` | Final result summary | `BattleResultResponse` |
| `DELETE` | `/battles/{battle_id}` | Delete the battle | 204 (no body) |

## Request models

### `CreateBattleRequest`

```jsonc
{
  "player_team":  [ { "id": "p1", "pokemon": { /* PokemonBattleData dict */ } } ],
  "opponent_team": [ { "id": "o1", "pokemon": { /* ... */ } } ],
  "mode": "normal",        // "fast" | "normal" (default "normal")
  "lang": "en"             // optional, default "en"
}
```

`pokemon` is the same shape `PokemonBattleData.to_dict()` produces (see
[`examples/pokemon-build.json`](./examples/pokemon-build.json)).

### `MoveRequest`

```json
{ "move_index": 0 }
```

### `SwitchRequest`

```json
{ "target_index": 1 }
```

### `ModeUpdateRequest`

```json
{ "mode": "fast" }
```

## Response models

### `BattleStateResponse`

Authoritative state. `status` is one of `created`, `waiting_for_action`,
`waiting_for_switch`, `finished`. `winner` is `"player" | "opponent" | "draw" |
null`. `available_actions` carries `move` / `switch` / `needs_switch` /
`finished` booleans. See [`examples/battle-state.json`](./examples/battle-state.json).

### `TurnActionResponse`

Result of a move/switch: `turn`, `logs` (list of lines), `events` (ordered
`BattleEvent` list), `winner`, `needs_switch`, `status`. See
[`examples/turn-action.json`](./examples/turn-action.json) and
[BATTLE_EVENT_PROTOCOL.md](./BATTLE_EVENT_PROTOCOL.md).

### `BattleEventsResponse`

```jsonc
{ "events": [ /* BattleEvent... */ ], "latest_sequence": 42 }
```

`latest_sequence` is the highest assigned sequence (`-1` if none).

### `BattleResultResponse`

`finished`, `winner`, `turn_count`, `player_alive`, `opponent_alive`; the last
three are `null` until the battle finishes.

## Playback modes

- **`normal`** — events are replayed one at a time (the frontend polls
  `get_events` incrementally and animates each).
- **`fast`** — the same authoritative state updates happen, but without the
  visual pacing; the frontend snaps to the final state.

Both modes produce the identical final battle state.

See [BATTLE_EVENT_PROTOCOL.md](./BATTLE_EVENT_PROTOCOL.md) and
[ERROR_HANDLING.md](./ERROR_HANDLING.md).

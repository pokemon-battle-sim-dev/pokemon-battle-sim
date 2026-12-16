# Battle Event Protocol

This document is the reference for the battle animation system and the event
stream. It is derived from `src/battle_events.py` and
`src/session/battle_session.py` — every statement maps to source code, not an
idealized design.

## Event types

All event types are string constants in `src/battle_events.py`:

| Type | Meaning |
|---|---|
| `move_start` | A move began (charge text / wind-up). |
| `move_hit` | A move connected with its target. Also used for Transform (see below). |
| `move_miss` | A move missed. |
| `move_failed` | A move failed to execute (e.g. flinch, no effect). |
| `damage` | Direct HP damage was dealt. |
| `heal` | HP was restored. |
| `stat_change` | A stat stage changed. |
| `status_apply` | A status condition / volatile ailment was applied. |
| `status_damage` | Residual status damage (burn/poison/…). |
| `switch_out` | A Pokémon switched out. |
| `switch_in` | A Pokémon switched in. |
| `faint` | A Pokémon fainted (HP reached 0). |
| `weather_change` | Weather changed. |
| `field_change` | A field effect changed (entry hazards, terrain, …). |
| `item_effect` | A held item triggered. |
| `turn_end` | A turn ended. |
| `battle_end` | The battle ended. |

> Not every event type is emitted in every battle — the engine only records what
> actually happened. The frontend must handle any subset and unknown/future
> types gracefully (see "Backward compatibility" below).

## Field semantics

`BattleEvent` (see `src/battle_events.py`) carries both *descriptive* fields and
a full *presentation snapshot* of both sides at the moment it was recorded.

| Field | Type | Meaning |
|---|---|---|
| `type` | `string` | One of the event types above. |
| `actor` | `string \| null` | The acting side: `"player"` / `"opponent"` / `null`. |
| `target` | `string \| null` | The affected side: `"player"` / `"opponent"` / `null`. |
| `move` | `string \| null` | Move name, if move-related. |
| `amount` | `int \| null` | HP delta (magnitude; positive for damage *or* heal). |
| `stat` | `string \| null` | Stat key (stat_change). |
| `delta` | `int \| null` | Stat-stage delta (stat_change). |
| `status` | `string \| null` | Status condition (status_apply). |
| `text` | `string` | Human-readable line for the battle log (may be empty). |
| `hp_player` / `hp_opponent` | `int \| null` | Snapshot HP. |
| `max_hp_player` / `max_hp_opponent` | `int \| null` | Snapshot max HP. |
| `name_player` / `name_opponent` | `string \| null` | Species identity (original name). |
| `species_player` / `species_opponent` | `string \| null` | Sprite key (transform-aware; Ditto → copied form). |
| `stat_player` / `stat_opponent` | `dict \| null` | Stat-stage snapshot. |
| `status_player` / `status_opponent` | `string \| null` | Status snapshot. |
| `volatile_status_player` / `volatile_status_opponent` | `dict \| null` | Volatile-status snapshot. |
| `substitute_hp_player` / `substitute_hp_opponent` | `int \| null` | Substitute HP snapshot. |
| `sequence` | `int` | Global monotonic event index (battle-wide). |
| `turn` | `int` | Turn number (0 = opening events). |

### `actor` vs `target`

- **`faint`**, **`switch_in`**, **`switch_out`**, **`move_hit`** → the *subject*
  of the event is `actor`.
- **`damage`**, **`status_damage`** → the *victim* is `target`.

The animation layer keys effects off these (see
`frontend/src/battle/presentation/AnimationRegistry.ts`). A `null` side means
the event is not tied to either side (e.g. a global turn event).

### Transform

When Ditto uses Transform, the event is recorded as `move_hit` with
`move == "transform"`. The snapshot's `species_*` then reflects the copied form
(the transform-aware sprite key), while `name_*` keeps the original identity.
The frontend plays a morph effect on `move == "transform"` and re-reads
`species_*` for the sprite.

## Sequence semantics

- `sequence` is a **battle-wide, monotonically increasing** integer assigned in
  `BattleSession._commit_events` from `_event_sequence` (which starts at 0).
- Events are appended in resolution order and therefore always ordered by
  `sequence`.
- `turn` is the turn number the event belongs to (opening/initialization events
  are `turn == 0`).
- `GET /battles/{id}/events?after_sequence=N` returns only events with
  `sequence > N`, enabling incremental polling.
- `latest_sequence` in the events response is the highest sequence currently
  assigned (`_event_sequence - 1`; `-1` when no event has been recorded yet).

**No guarantees are made** about exactly-once delivery, replay recovery, or
permanent storage: sessions are in-memory and events are lost on restart. The
frontend must re-read authoritative state (`GET /battles/{id}`) if it ever
suspects it has missed events (e.g. after an error or a reconnect).

## Authoritative state vs. presentation

- **`BattleSession`** owns the authoritative battle state (HP, status, stat
  stages, winner, turn count). Only the backend mutates it.
- **`BattleEvent`** is an *observation*: a recorded change plus a snapshot of
  both sides at the moment it was recorded. It is produced as a side-channel
  while the engine runs, and recording is a no-op when no recorder is active
  (the fast path is unaffected).
- **DTO conversion** (`src/server/dto.py`) turns live session state into the
  HTTP responses. It never computes battle outcomes.
- **The frontend** consumes events only to animate. The final animation state
  must converge on the authoritative state returned by the backend.

Rules this enforces for animation work:

- Animation completion, failure, skipping, or reduced-motion behavior **must
  never** determine a battle outcome.
- The frontend **must not** independently recalculate damage, HP, winner, or
  battle mechanics from animation timing.
- A fainted sprite is hidden because the backend reports `current_hp <= 0`
  (authoritative), not because an animation ended.

## Backward compatibility

Frontend event consumers should be tolerant of:

- Unknown/new event types (ignore or treat as a no-op).
- Extra snapshot fields (additive fields are safe; do not assume a fixed field
  set).
- `null` actor/target/amount/etc. (absence means "not applicable").

Never assume a specific event is always present (e.g. not every move emits both
`move_start` and `move_hit`).

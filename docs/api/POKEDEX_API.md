# Pokédex, Team-Building and Planning API

Base path `/api/v1`. The Pokédex catalog is built lazily by a background task and
persisted to the path in `POKEDEX_CACHE_PATH`, falling back to
`~/.pokemon_battle_sim_pokedex.json` for local development (the Compose backend
and monolith image set `POKEDEX_CACHE_PATH=/data/.pokemon_battle_sim_pokedex.json`);
it is immutable after it is built.

## Endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/pokedex/cache/initialize` | Start (or reuse) the catalog build |
| `GET` | `/pokedex/cache/status` | Current build status |
| `GET` | `/pokedex` | Ready catalog (503 until ready) |
| `POST` | `/pokemon/recommend` | Recommend moves + ability |
| `POST` | `/pokemon/stats` | Preview six in-battle stats |
| `POST` | `/pokemon/build` | Build a battle-ready Pokémon |

## Cache lifecycle

1. `POST /pokedex/cache/initialize` → `{ task_id, status }`, where `status` is
   `NOT_STARTED`, `INITIALIZING`, or `READY` (reuses an in-flight build or the
   disk cache).
2. Poll `GET /pokedex/cache/status` → `CacheStatusResponse` with `status`,
   `progress` (0–100), `step`/`total_steps`, `message`, `completed`, and
   (on failure) `error`/`error_code`.
3. `GET /pokedex` returns the full catalog once `status == READY`; before that
   it returns 503 `POKEDEX_NOT_READY`.

## Catalog

`GET /pokedex` returns:

```jsonc
{
  "names": ["bulbasaur", "ivysaur", /* ...1025... */],
  "pokemon": { "bulbasaur": { /* PokemonProfile */ } },
  "moves":   { "tackle": { /* MoveProfile */ } },
  "type_chart": { "normal": { "rock": 0.5, /* ... */ } },
  "missing_pokemon": [],
  "missing_moves": []
}
```

`pokemon[<name>]` is a species profile (id, name, weight, height, types, stats,
abilities, move lists). `moves[<name>]` is a move profile (name, power, accuracy,
pp, move_type, damage_class, effect_chance, effect_entries, …).

## Team building

### `POST /pokemon/stats`

```jsonc
// request
{ "name": "pikachu", "nature": "neutral", "randomize_ivs": false,
  "custom_stats": null, "seed": null }
// response  { "stats": {"hp": ..., "attack": ..., ...}, "total": ..., "max_hp": ... }
```

### `POST /pokemon/recommend`

```jsonc
// request
{ "name": "pikachu", "style": "均衡型", "lang": "en" }
// response  { "style": "...", "moves": [ { "name": ..., "reason": ..., ... } ], "ability": "..." }
```

### `POST /pokemon/build`

```jsonc
// request
{ "name": "pikachu", "level": 50, "nature": "neutral", "nickname": null,
  "ability": "static", "moves": ["thunderbolt", ...],
  "randomize_ivs": false, "stats_override": null }
```

The response is the serialized `PokemonBattleData.to_dict()` shape (all data
class fields): `name`, `level`, `types`, `ability`, `stats`, `max_hp`,
`current_hp`, `moves`, `nickname`, `nature`, `base_stats`, `weight`,
`sprite_url`, `status`, and the in-battle fields (`stat_stages`,
`volatile_statuses`, …). See [`examples/pokemon-build.json`](./examples/pokemon-build.json).

> This response is intentionally **not** modeled field-by-field (it is
> `Dict[str, Any]`): it is the full `asdict()` of `PokemonBattleData`, which
> evolves with the battle model. The frontend treats it as a loose bag of fields
> (`BuiltPokemon` in `types.ts`) and reads only what it needs.

See [ERROR_HANDLING.md](./ERROR_HANDLING.md) for the error codes
(`POKEMON_NOT_FOUND`, `INVALID_ABILITY`, `POKEDEX_NOT_READY`).

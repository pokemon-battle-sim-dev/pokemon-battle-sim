# Level, learnset and evolution data

`frontend/public/data/learnset.json` is the static companion to
`catalog.json` for a level-based team builder. It is fully offline: the
browser only downloads one JSON file that Vite copies from `public/` into
`dist/data/` during `npm run build`. No runtime API call is needed.

## Source and regeneration

The asset is derived from the local PokéAPI PostgreSQL dump
`deploy/monolith/pokemon_data.sql.gz` (11,935,258 bytes, a gitignored build
artifact; see `deploy/monolith/build.sh`). Generate it with only the Python
standard library:

```bash
python scripts/export_level_data.py
# or, when the dump lives elsewhere:
python scripts/export_level_data.py --dump path/to/pokemon_data.sql.gz --out frontend/public/data/learnset.json
```

The exporter streams the dump's `COPY` blocks in about two seconds and fails
loudly if the dump shape or any snapshot count below changes. Output ordering
and formatting are fixed, so re-running on the same dump produces
byte-identical JSON.

| Output | Value |
| --- | --- |
| Path | `frontend/public/data/learnset.json` |
| Raw size | 228,857 bytes (56,942 bytes gzip -9) |
| `version` / `maxLevel` | `1` / `100` |
| Species | 1,025 (ids 1–1025, default forms) |
| Level-up learnset pairs | 18,295 (all 1,025 species covered; 0 species without moves) |
| Evolution moves (`minLevel` 0) | 345 pairs across 279 species |
| Growth curves | 6 × 100 levels |
| Move id → slug map | 937 entries (919 regular moves + 18 shadow moves) |
| Level-based evolution edges | 350 tuples (348 distinct parent→child pairs) |

## Schema

```jsonc
{
  "version": 1,
  "maxLevel": 100,
  "growthRates": {
    "1": { "name": "slow", "experience": [0, 10, 33, /* … 100 entries */] }
    // … rate ids 1–6: slow, medium, fast, medium-slow,
    // slow-then-very-fast, fast-then-very-slow
  },
  "species": {
    "4": {
      "growthRateId": 4,
      "learnset": [[10, 1], [45, 1], [52, 4], [108, 8], /* … 18 pairs for Charmander */]
    }
    // … one entry per species id 1–1025
  },
  "moves": { "1": "pound", "4": "comet-punch", "10": "scratch" /* … 937 entries */ },
  "evolutions": [
    { "from": 4, "to": 5, "minLevel": 16 },
    { "from": 924, "to": 925, "minLevel": 25, "trigger": "in-battle-level-up" }
    // … 350 edges
  ],
  "evolutionMoves": [[3, 80], [3, 572] /* … 345 [speciesId, moveId] pairs */]
}
```

### `species[sid].learnset`

Each entry is `[moveId, minLevel]`, sorted by minimum level and then move id.
`moveId` resolves through `moves` to the same slug used as a key in
`catalog.json`'s `moves` object. A `minLevel` of `0` means the move is learned
on evolution, not at level 1; those pairs are also listed in
`evolutionMoves`. A builder that only supports normal level-up should ignore
level-0 entries (or apply them on an evolution event) rather than treating them
as available at level 1.

### `growthRates[rateId].experience`

`experience[level - 1]` is the total experience needed to reach `level`
(1-indexed). Every curve has 100 entries, starts at `0` for level 1 and is
strictly increasing. `species[sid].growthRateId` selects the curve.

| id | name | level 2 | level 3 | level 100 |
| --- | --- | --- | --- | --- |
| 1 | slow | 10 | 33 | 1,250,000 |
| 2 | medium | 8 | 27 | 1,000,000 |
| 3 | fast | 6 | 21 | 800,000 |
| 4 | medium-slow | 9 | 57 | 1,059,860 |
| 5 | slow-then-very-fast | 15 | 52 | 600,000 |
| 6 | fast-then-very-slow | 4 | 13 | 1,640,000 |

### `evolutions`

Each object is `{ from, to, minLevel }` with species ids. Only evolution edges
that happen at a concrete level are included: the PokéAPI triggers `level-up`
and `in-battle-level-up` with a non-null `min_level`. The single
`in-battle-level-up` edge (Tandemaus 924 → Maushold 925 at level 25) carries an
extra `trigger` field; all other edges omit it. Item, trade, friendship,
time-of-day, move-based and other conditional evolutions are deliberately not
invented.

### `evolutionMoves`

`[speciesId, moveId]` pairs for every learnset entry whose minimum level is
`0` (an evolution-triggered move). This is a derived index of the level-0
learnset pairs, sorted by species id then move id.

## Normalisation rules and measured facts

The numbers below were measured on the shipped dump, not copied from code
constants:

- **Species / default forms.** `pokemon_v2_pokemon` has 1,351 rows; exactly
  1,025 are `is_default = true` and their ids equal `pokemon_species_id`
  (1–1025). `pokemon_v2_pokemonspecies` has 1,025 rows covering ids 1–1025.
  Learnset rows for alternate forms (13,433 level-up rows) are ignored.
- **Learnsets.** `pokemon_v2_pokemonmove` has 161,805 `level-up` rows
  (`move_learn_method_id = 1`), out of 689,000+ rows for all learn methods.
  Rows for non-default forms leave 148,372 relevant rows. Union across every
  version group with the minimum level per `(species, move)` yields **18,295**
  pairs. All 1,025 species have at least one level-up move; the highest
  minimum level is 99. 345 pairs have minimum level 0 (279 species), and 17,950
  pairs have minimum level 1–99.
- **Moves.** `pokemon_v2_move` has 937 rows (ids 1–919 and 10001–10018); 765
  of them appear in level-up learnsets. Every level-up move id resolves to a
  slug present in both `moves` and `catalog.json`.
- **Growth.** `pokemon_v2_experience` has exactly six growth-rate ids × 100
  levels (levels 1–100 each). Every species' `growth_rate_id` is one of 1–6.
  Species per curve: slow 255, medium 399, fast 67, medium-slow 261,
  slow-then-very-fast 29, fast-then-very-slow 14.
- **Evolutions.** `pokemon_v2_pokemonevolution` has 676 rows; 491 use the
  `level-up` trigger. Of those, 419 rows have a non-null `min_level` and 72 do
  not (friendship/time-of-day conditions) and are excluded. Adding the two
  `in-battle-level-up` rows (one distinct tuple) gives **350 distinct
  `(parent, child, minLevel)` tuples**: 349 with trigger `level-up` plus 1 with
  `in-battle-level-up`. Two parent→child pairs appear at two levels in
  different version groups and both are kept: Cyndaquil→Quilava (155→156) at
  14 and 17, and Dartrix→Decidueye (723→724) at 34 and 36. That leaves 348
  distinct parent→child pairs. The parent comes from
  `pokemon_v2_pokemonspecies.evolves_from_species_id`; no edge is synthesised
  for non-level evolutions (for example Pikachu→Raichu, Eevee→Vaporeon).
- **Catalog cross-check.** For all 1,025 species, the set of move slugs
  derived from this asset's learnset equals `catalog.json`'s
  `level_up_moves` for that species (0 mismatches). Bulbasaur has 16 moves,
  Charmander 18, Pecharunt 13.

## Verification

```bash
python -m pytest tests/test_level_data_export.py -q
```

- `LevelDataAssetTests` validate the committed asset offline: schema, counts,
  growth curves and known totals, learnset resolvability, evolution edge
  rules, evolution moves, and the `catalog.json` cross-check.
- `ExporterParsingTests` run the exporter on a synthetic dump to pin the
  rules: default forms only, level-up method only, union + minimum level,
  level 0 preserved and mirrored, level-based evolutions only.
- `FullDumpExportTests` run when the monolith dump is available (set
  `POKEMON_DATA_DUMP` if it is outside the default path); they export twice,
  require byte-identical output, and require it to match the committed file.
  CI skips this class because the dump is a gitignored build artifact.

## Scope

This change ships the data asset, exporter, tests and documentation only. It
does not wire XP, evolution or learnset enforcement into the builder,
battle engine or UI. The asset is intentionally static and offline, like
`catalog.json`; no runtime request is needed.

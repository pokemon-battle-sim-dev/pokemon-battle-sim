"""Export the static level/learnset/evolution asset from the local PokéAPI dump.

The frontend already ships a static Pokédex catalog (``catalog.json``) so the
team builder and Pokédex work offline.  This script produces the companion
``frontend/public/data/learnset.json`` with everything a future level-based
team builder needs, baked at build time from the local PostgreSQL dump:

* ``species`` – per species id: its growth-rate id and its level-up learnset as
  ``[moveId, minLevel]`` pairs.  A ``minLevel`` of ``0`` means "learned on
  evolution" (the same pairs are also listed under ``evolutionMoves``).
* ``growthRates`` – the six experience curves, each with 100 entries:
  ``experience[level - 1]`` is the total experience needed to reach ``level``.
* ``moves`` – ``moveId -> move slug`` so learnset ids can be resolved against
  the move names used in ``catalog.json``.
* ``evolutions`` – level-based evolution edges ``{from, to, minLevel}``.  The
  single ``in-battle-level-up`` edge carries an extra ``trigger`` field.
  Item, trade, friendship/time-of-day, move-based and other conditional
  evolutions are intentionally not included.
* ``evolutionMoves`` – ``[speciesId, moveId]`` pairs learned on evolution
  (learnset entries whose minimum level is ``0``).

Rules
-----
* Only the default form of each species is used (PokeAPI stores learnsets for
  every alternate form under its own ``pokemon_v2_pokemon.id``).
* Only the ``level-up`` learn method is used; machine/egg/tutor/… rows are
  ignored.
* Union across every version group: a move's minimum level is the lowest level
  recorded for that species in any version group.
* Level-based evolution edges are the distinct tuples
  ``(parent, child, minLevel, trigger)`` for the ``level-up`` and
  ``in-battle-level-up`` triggers with a non-null ``minLevel``.  The parent is
  ``child.evolves_from_species_id``.

Usage (from the repository root)::

    python scripts/export_level_data.py
    python scripts/export_level_data.py --dump deploy/monolith/pokemon_data.sql.gz
    python scripts/export_level_data.py --out frontend/public/data/learnset.json

The output is deterministic (stable ordering, fixed separators, trailing
newline), so re-running it on the same dump yields byte-identical JSON.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import sys
from pathlib import Path
from typing import Iterator, Optional

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DUMP = ROOT / "deploy" / "monolith" / "pokemon_data.sql.gz"
DEFAULT_OUT = ROOT / "frontend" / "public" / "data" / "learnset.json"

SCHEMA_VERSION = 1
SPECIES_LIMIT = 1025
MAX_LEVEL = 100
LEVEL_UP_METHOD_ID = "1"
LEVEL_BASED_TRIGGERS = ("level-up", "in-battle-level-up")

# Columns we read from each ``COPY`` block, in the order fed to the builder.
TABLE_COLUMNS: dict[str, tuple[str, ...]] = {
    "pokemon_v2_pokemon": ("id", "is_default", "pokemon_species_id"),
    "pokemon_v2_pokemonspecies": (
        "id",
        "name",
        "evolves_from_species_id",
        "growth_rate_id",
    ),
    "pokemon_v2_pokemonmove": (
        "level",
        "move_id",
        "pokemon_id",
        "move_learn_method_id",
    ),
    "pokemon_v2_move": ("id", "name"),
    "pokemon_v2_experience": ("level", "experience", "growth_rate_id"),
    "pokemon_v2_growthrate": ("id", "name"),
    "pokemon_v2_pokemonevolution": (
        "min_level",
        "evolution_trigger_id",
        "evolved_species_id",
    ),
    "pokemon_v2_evolutiontrigger": ("id", "name"),
}

# Snapshot invariants for the full-dex dump.  A newer dump that changes these
# numbers should be reviewed and these constants (plus the tests) updated.
EXPECTED_COUNTS = {
    "species": 1025,
    "learnset_pairs": 18295,
    "evolution_moves": 345,
    "growth_rates": 6,
    "moves": 937,
    "evolution_edges": 350,
}

COPY_RE = re.compile(r"^COPY public\.(\w+) \(([^)]+)\) FROM stdin;\r?\n?$")


class DumpFormatError(RuntimeError):
    """Raised when the dump does not have the expected shape."""


def _require(actual: int, expected: int, label: str) -> None:
    if actual != expected:
        raise DumpFormatError(
            f"Unexpected {label}: got {actual}, expected {expected}. "
            "The dump may be incomplete or from a different PokéAPI version."
        )


def iter_rows(
    dump_path: Path, columns_by_table: dict[str, tuple[str, ...]]
) -> Iterator[tuple[str, list[str]]]:
    """Yield ``(table, values)`` for the requested columns of each COPY block.

    The dump is streamed: only the requested tables/columns are materialised,
    other tables are skipped without parsing their rows.
    """
    current_table: Optional[str] = None
    column_index: Optional[list[int]] = None

    with gzip.open(dump_path, "rt", encoding="utf-8", newline="") as handle:
        for raw_line in handle:
            line = raw_line.rstrip("\r\n")
            if current_table is not None:
                if line == r"\.":
                    current_table = None
                    column_index = None
                    continue
                fields = line.split("\t")
                assert column_index is not None
                yield current_table, [fields[i] for i in column_index]
                continue

            match = COPY_RE.match(line)
            if not match or match.group(1) not in columns_by_table:
                continue
            header = [part.strip().strip('"') for part in match.group(2).split(",")]
            missing = [c for c in columns_by_table[match.group(1)] if c not in header]
            if missing:
                raise DumpFormatError(
                    f"COPY block for {match.group(1)} lacks columns: {', '.join(missing)}"
                )
            column_index = [header.index(c) for c in columns_by_table[match.group(1)]]
            current_table = match.group(1)

    if current_table is not None:
        raise DumpFormatError(
            f"Unexpected end of dump inside COPY block for {current_table}"
        )


def build_level_data(dump_path: Path, limit: int = SPECIES_LIMIT) -> dict:
    """Parse the dump and return the JSON-serialisable level data payload."""
    _require(limit, EXPECTED_COUNTS["species"], "species limit")

    # Raw values are kept as strings so the \N NULL marker stays unambiguous.
    raw_species: dict[int, dict[str, Optional[str]]] = {}
    default_pokemon: dict[int, int] = {}
    move_names: dict[int, str] = {}
    growth_names: dict[int, str] = {}
    experience: dict[int, dict[int, int]] = {}
    move_rows: list[tuple[str, str, str, str]] = []
    evolution_rows: list[tuple[str, str, str]] = []
    trigger_names: dict[int, str] = {}

    for table, values in iter_rows(dump_path, TABLE_COLUMNS):
        if table == "pokemon_v2_pokemon":
            pokemon_id, is_default, species_id = values
            if is_default == "t" and species_id != r"\N":
                default_pokemon[int(pokemon_id)] = int(species_id)
        elif table == "pokemon_v2_pokemonspecies":
            species_id_s, name, evolves_from, growth_rate = values
            species_id = int(species_id_s)
            if species_id > limit:
                continue
            raw_species[species_id] = {
                "name": name,
                "evolves_from": evolves_from,
                "growth_rate": growth_rate,
            }
        elif table == "pokemon_v2_pokemonmove":
            # (level, move_id, pokemon_id, move_learn_method_id)
            move_rows.append(tuple(values))  # type: ignore[arg-type]
        elif table == "pokemon_v2_move":
            move_id, move_name = values
            move_names[int(move_id)] = move_name
        elif table == "pokemon_v2_growthrate":
            growth_id, growth_name = values
            growth_names[int(growth_id)] = growth_name
        elif table == "pokemon_v2_experience":
            level, exp, growth_id = values
            experience.setdefault(int(growth_id), {})[int(level)] = int(exp)
        elif table == "pokemon_v2_pokemonevolution":
            # (min_level, evolution_trigger_id, evolved_species_id)
            evolution_rows.append(tuple(values))  # type: ignore[arg-type]
        elif table == "pokemon_v2_evolutiontrigger":
            trigger_id, trigger_name = values
            trigger_names[int(trigger_id)] = trigger_name

    _require(len(raw_species), limit, "species count")
    _require(len(default_pokemon), limit, "default-form count")
    missing_species = [i for i in range(1, limit + 1) if i not in raw_species]
    if missing_species:
        raise DumpFormatError(f"Missing species ids: {missing_species[:10]}")
    for pokemon_id, species_id in default_pokemon.items():
        if species_id not in raw_species:
            raise DumpFormatError(
                f"Default form pokemon_id={pokemon_id} points at unknown species {species_id}"
            )

    # Learnsets: union across version groups, minimum level per (species, move).
    learnsets: dict[int, dict[int, int]] = {sid: {} for sid in raw_species}
    for level_s, move_id_s, pokemon_id_s, method_id in move_rows:
        if method_id != LEVEL_UP_METHOD_ID:
            continue
        species_id = default_pokemon.get(int(pokemon_id_s))
        if species_id is None:
            # Learnset rows for alternate forms are not part of the species data.
            continue
        move_id = int(move_id_s)
        level = int(level_s)
        if move_id not in move_names:
            raise DumpFormatError(f"Learnset references unknown move id {move_id}")
        current = learnsets[species_id].get(move_id)
        if current is None or level < current:
            learnsets[species_id][move_id] = level

    for species_id, moves in learnsets.items():
        if not moves:
            raise DumpFormatError(
                f"Species {species_id} ({raw_species[species_id]['name']}) has no level-up moves"
            )

    evolution_moves: list[list[int]] = []
    species_payload: dict[str, dict] = {}
    for species_id in sorted(raw_species):
        row = raw_species[species_id]
        growth_rate_s = row["growth_rate"]
        if growth_rate_s is None or int(growth_rate_s) not in experience:
            raise DumpFormatError(
                f"Species {species_id} references unknown growth rate {growth_rate_s!r}"
            )
        pairs = sorted(
            (level, move_id) for move_id, level in learnsets[species_id].items()
        )
        evolution_moves.extend(
            [species_id, move_id] for level, move_id in pairs if level == 0
        )
        species_payload[str(species_id)] = {
            "growthRateId": int(growth_rate_s),
            "learnset": [[move_id, level] for level, move_id in pairs],
        }

    # Growth curves: six tables of 100 levels each, indexed by level - 1.
    growth_payload: dict[str, dict] = {}
    for growth_id in sorted(experience):
        levels = experience[growth_id]
        if sorted(levels) != list(range(1, MAX_LEVEL + 1)):
            raise DumpFormatError(
                f"Growth rate {growth_id} does not cover levels 1..{MAX_LEVEL}"
            )
        curve = [levels[level] for level in range(1, MAX_LEVEL + 1)]
        if curve[0] != 0 or any(b <= a for a, b in zip(curve, curve[1:])):
            raise DumpFormatError(
                f"Growth rate {growth_id} is not a strictly increasing curve starting at 0"
            )
        growth_payload[str(growth_id)] = {
            "name": growth_names.get(growth_id, str(growth_id)),
            "experience": curve,
        }

    # Level-based evolutions only: distinct (parent, child, minLevel, trigger).
    edges: set[tuple[int, int, int, str]] = set()
    for min_level_s, trigger_id_s, child_s in evolution_rows:
        trigger_id = int(trigger_id_s)
        if trigger_id not in trigger_names:
            raise DumpFormatError(f"Unknown evolution trigger id {trigger_id}")
        trigger = trigger_names[trigger_id]
        if trigger not in LEVEL_BASED_TRIGGERS or min_level_s == r"\N":
            continue
        child_id = int(child_s)
        if child_id not in raw_species:
            raise DumpFormatError(f"Evolution references unknown child species {child_id}")
        parent_s = raw_species[child_id]["evolves_from"]
        if parent_s == r"\N" or int(parent_s) not in raw_species:
            raise DumpFormatError(
                f"Level-based evolution to species {child_id} has no parent species"
            )
        parent_id = int(parent_s)
        min_level = int(min_level_s)
        if not 1 <= min_level <= MAX_LEVEL:
            raise DumpFormatError(
                f"Evolution {parent_id}->{child_id} has out-of-range level {min_level}"
            )
        edges.add((parent_id, child_id, min_level, trigger))

    evolutions_payload: list[dict] = []
    for parent_id, child_id, min_level, trigger in sorted(edges):
        edge: dict = {"from": parent_id, "to": child_id, "minLevel": min_level}
        if trigger != "level-up":
            edge["trigger"] = trigger
        evolutions_payload.append(edge)

    moves_payload = {str(mid): move_names[mid] for mid in sorted(move_names)}

    _require(len(species_payload), EXPECTED_COUNTS["species"], "species count")
    _require(
        sum(len(entry["learnset"]) for entry in species_payload.values()),
        EXPECTED_COUNTS["learnset_pairs"],
        "learnset pair count",
    )
    _require(
        len(evolution_moves), EXPECTED_COUNTS["evolution_moves"], "evolution move count"
    )
    _require(len(growth_payload), EXPECTED_COUNTS["growth_rates"], "growth rate count")
    _require(len(moves_payload), EXPECTED_COUNTS["moves"], "move count")
    _require(len(evolutions_payload), EXPECTED_COUNTS["evolution_edges"], "evolution edge count")

    return {
        "version": SCHEMA_VERSION,
        "maxLevel": MAX_LEVEL,
        "growthRates": growth_payload,
        "species": species_payload,
        "moves": moves_payload,
        "evolutions": evolutions_payload,
        "evolutionMoves": evolution_moves,
    }


def render(payload: dict) -> str:
    """Serialise the payload deterministically (stable order, compact, newline)."""
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Export static level/learnset/evolution data from the local PokéAPI dump."
    )
    parser.add_argument(
        "--dump",
        type=Path,
        default=Path(os.environ.get("POKEMON_DATA_DUMP", str(DEFAULT_DUMP))),
        help="Path to the monolith pokemon_data.sql.gz dump (default: %(default)s)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=DEFAULT_OUT,
        help="Output JSON path (default: %(default)s)",
    )
    args = parser.parse_args(argv)

    if not args.dump.is_file():
        print(
            f"Dump not found: {args.dump}\n"
            "deploy/monolith/pokemon_data.sql.gz is a gitignored build artifact: fetch it "
            "from the pokemon-data-v1 GitHub release or regenerate it with pg_dump "
            "(see deploy/monolith/build.sh), then pass --dump or set POKEMON_DATA_DUMP.",
            file=sys.stderr,
        )
        return 1

    payload = build_level_data(args.dump)
    text = render(payload)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    temp_path = args.out.with_name(args.out.name + ".tmp")
    temp_path.write_text(text, encoding="utf-8", newline="\n")
    temp_path.replace(args.out)

    learnset_pairs = sum(len(entry["learnset"]) for entry in payload["species"].values())
    print(
        f"Exported {len(payload['species'])} species, {learnset_pairs} learnset pairs "
        f"({len(payload['evolutionMoves'])} at level 0 = evolution moves), "
        f"{len(payload['growthRates'])} growth curves, {len(payload['moves'])} moves, "
        f"{len(payload['evolutions'])} level-based evolutions "
        f"-> {args.out} ({len(text.encode('utf-8')):,} bytes)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

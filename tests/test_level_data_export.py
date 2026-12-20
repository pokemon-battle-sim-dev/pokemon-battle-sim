"""Tests for the static level/learnset/evolution asset and its exporter.

Two layers of coverage:

* ``LevelDataAssetTests`` validate the committed
  ``frontend/public/data/learnset.json`` offline: shape, counts, growth curves,
  learnset resolvability, evolution edges and cross-checks against the
  committed ``catalog.json``.
* ``ExporterParsingTests`` run the parser on a tiny synthetic dump to pin the
  normalisation rules (default forms only, level-up method only, union +
  minimum level, level 0 kept and mirrored into ``evolutionMoves``,
  level-based evolutions only).
* ``FullDumpExportTests`` (skipped when the gitignored monolith dump is not
  present) regenerate the asset twice and require byte-identical output that
  matches the committed file.
"""

from __future__ import annotations

import gzip
import json
import os
import subprocess
import sys
import tempfile
import unittest
from functools import lru_cache
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import export_level_data as exporter  # noqa: E402

LEVEL_DATA_PATH = ROOT / "frontend" / "public" / "data" / "learnset.json"
CATALOG_PATH = ROOT / "frontend" / "public" / "data" / "catalog.json"
FULL_DEX_IDS = list(range(1, 1026))


@lru_cache(maxsize=None)
def _load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _learnset_moves(level_data: dict) -> dict[int, dict[int, int]]:
    """Return ``species id -> {move id: min level}`` from the committed asset."""
    return {
        int(species_id): {move_id: level for move_id, level in entry["learnset"]}
        for species_id, entry in level_data["species"].items()
    }


class LevelDataAssetTests(unittest.TestCase):
    """Offline checks for ``frontend/public/data/learnset.json``."""

    @classmethod
    def setUpClass(cls):
        cls.level_data = _load_json(LEVEL_DATA_PATH)
        cls.catalog = _load_json(CATALOG_PATH)
        cls.species = cls.level_data["species"]
        cls.moves = cls.level_data["moves"]
        cls.growth_rates = cls.level_data["growthRates"]
        cls.evolutions = cls.level_data["evolutions"]
        cls.evolution_moves = cls.level_data["evolutionMoves"]

    def test_file_header_and_top_level_shape(self):
        self.assertEqual(self.level_data["version"], 1)
        self.assertEqual(self.level_data["maxLevel"], 100)
        self.assertEqual(
            set(self.level_data),
            {
                "version",
                "maxLevel",
                "growthRates",
                "species",
                "moves",
                "evolutions",
                "evolutionMoves",
            },
        )

    def test_all_1025_species_have_a_growth_rate_and_a_non_empty_learnset(self):
        self.assertEqual(sorted(int(key) for key in self.species), FULL_DEX_IDS)
        for species_id in FULL_DEX_IDS:
            entry = self.species[str(species_id)]
            self.assertEqual(
                set(entry), {"growthRateId", "learnset"}, f"species {species_id}"
            )
            self.assertIn(str(entry["growthRateId"]), self.growth_rates)
            pairs = entry["learnset"]
            self.assertTrue(pairs, f"species {species_id} has no level-up moves")
            for pair in pairs:
                self.assertIsInstance(pair, list)
                self.assertEqual(len(pair), 2, f"species {species_id}: {pair!r}")
                move_id, level = pair
                self.assertIsInstance(move_id, int)
                self.assertIsInstance(level, int)
                self.assertIn(str(move_id), self.moves, f"unknown move {move_id}")
                self.assertGreaterEqual(level, 0)
                self.assertLessEqual(level, 100)
            # Canonical order: by minimum level, then move id.
            self.assertEqual(pairs, sorted(pairs, key=lambda pair: (pair[1], pair[0])))
            self.assertEqual(
                len({move_id for move_id, _ in pairs}),
                len(pairs),
                f"species {species_id} lists a move more than once",
            )

    def test_aggregate_counts(self):
        pairs = sum(len(entry["learnset"]) for entry in self.species.values())
        self.assertEqual(len(self.species), 1025)
        self.assertEqual(pairs, 18295)
        self.assertEqual(len(self.moves), 937)
        self.assertEqual(len(self.growth_rates), 6)
        self.assertEqual(len(self.evolutions), 350)
        self.assertEqual(len(self.evolution_moves), 345)

    def test_moves_table_maps_ids_to_unique_names(self):
        # 919 regular moves (ids 1..919) and 18 Z-/Max-move variants (10001..10018).
        self.assertEqual(
            sorted(int(move_id) for move_id in self.moves),
            list(range(1, 920)) + list(range(10001, 10019)),
        )
        names = list(self.moves.values())
        self.assertEqual(len(names), len(set(names)), "move slugs must be unique")
        # Every move slug used by the catalog exists here (and vice versa).
        self.assertEqual(set(names), set(self.catalog["moves"]))
        self.assertEqual(self.moves["1"], "pound")
        self.assertEqual(self.moves["10001"], "shadow-rush")
        self.assertIn("10-000-000-volt-thunderbolt", set(names))

    def test_learnsets_match_catalog_level_up_moves_for_every_species(self):
        catalog_by_id = {
            int(profile["id"]): profile
            for profile in self.catalog["pokemon"].values()
        }
        self.assertEqual(sorted(catalog_by_id), FULL_DEX_IDS)
        learnsets = _learnset_moves(self.level_data)
        for species_id in FULL_DEX_IDS:
            profile = catalog_by_id[species_id]
            learned_names = {self.moves[str(mid)] for mid in learnsets[species_id]}
            self.assertEqual(
                learned_names,
                set(profile["level_up_moves"]),
                f"{profile['name']} (id {species_id}) diverges from catalog.json",
            )
            self.assertTrue(learned_names.issubset(self.catalog["moves"]))

        # Spot check the documented examples from the evaluation.
        self.assertEqual(len(learnsets[1]), 16)  # bulbasaur
        self.assertEqual(
            sorted(learnsets[4].items(), key=lambda item: (item[1], item[0])),
            [
                (10, 1), (45, 1), (52, 4), (108, 8), (225, 12), (232, 13),
                (43, 15), (82, 16), (424, 17), (154, 18), (99, 19), (184, 19),
                (163, 20), (53, 24), (83, 27), (481, 28), (517, 36), (394, 40),
            ],
        )  # charmander
        self.assertEqual(len(learnsets[1025]), 13)  # pecharunt

    def test_growth_curves_cover_100_levels_and_match_known_totals(self):
        expected = {
            "1": ("slow", 10, 33, 1_250_000),
            "2": ("medium", 8, 27, 1_000_000),
            "3": ("fast", 6, 21, 800_000),
            "4": ("medium-slow", 9, 57, 1_059_860),
            "5": ("slow-then-very-fast", 15, 52, 600_000),
            "6": ("fast-then-very-slow", 4, 13, 1_640_000),
        }
        self.assertEqual(set(self.growth_rates), set(expected))
        for growth_id, (name, level_2, level_3, level_100) in expected.items():
            rate = self.growth_rates[growth_id]
            self.assertEqual(rate["name"], name)
            curve = rate["experience"]
            self.assertEqual(len(curve), 100)
            self.assertTrue(all(isinstance(value, int) for value in curve))
            self.assertEqual(curve[0], 0, f"{name}: level 1 must cost 0 experience")
            self.assertEqual((curve[1], curve[2], curve[99]), (level_2, level_3, level_100))
            self.assertTrue(all(b > a for a, b in zip(curve, curve[1:])), name)

        usage = {entry["growthRateId"] for entry in self.species.values()}
        self.assertEqual(usage, set(range(1, 7)), "all six curves should be used")

    def test_evolution_edges_are_level_based_only(self):
        edges = self.evolutions
        tuples = set()
        for edge in edges:
            self.assertTrue({"from", "to", "minLevel"}.issubset(edge), edge)
            self.assertTrue(set(edge).issubset({"from", "to", "minLevel", "trigger"}), edge)
            for key in ("from", "to", "minLevel"):
                self.assertIsInstance(edge[key], int, edge)
            self.assertIn(edge["from"], FULL_DEX_IDS, edge)
            self.assertIn(edge["to"], FULL_DEX_IDS, edge)
            self.assertNotEqual(edge["from"], edge["to"], edge)
            self.assertGreaterEqual(edge["minLevel"], 1, edge)
            self.assertLessEqual(edge["minLevel"], 100, edge)
            self.assertIn(edge.get("trigger"), (None, "in-battle-level-up"), edge)
            key = (edge["from"], edge["to"], edge["minLevel"], edge.get("trigger"))
            self.assertNotIn(key, tuples, f"duplicate evolution edge {key}")
            tuples.add(key)

        self.assertEqual(len(edges), 350)
        # 349 edges of trigger "level-up" + 1 "in-battle-level-up" edge.
        self.assertEqual(len({(e["from"], e["to"]) for e in edges}), 348)
        self.assertEqual(
            [edge for edge in edges if edge.get("trigger") == "in-battle-level-up"],
            [{"from": 924, "to": 925, "minLevel": 25, "trigger": "in-battle-level-up"}],
        )

        lookup = {(edge["from"], edge["to"], edge["minLevel"]): edge for edge in edges}
        self.assertIn((1, 2, 16), lookup)
        self.assertIn((2, 3, 32), lookup)
        self.assertEqual(lookup[(1, 2, 16)].get("trigger"), None)
        # Two pairs evolve at different levels in different version groups.
        self.assertIn((155, 156, 14), lookup)
        self.assertIn((155, 156, 17), lookup)
        self.assertIn((723, 724, 34), lookup)
        self.assertIn((723, 724, 36), lookup)
        # Item / trade / friendship evolutions must not be invented.
        for parent, child in ((25, 26), (133, 134), (61, 62), (44, 45), (93, 94)):
            self.assertFalse(
                any(edge["from"] == parent and edge["to"] == child for edge in edges),
                f"non-level evolution {parent}->{child} leaked into the asset",
            )
        # No level-less (friendship/time) or non-level-up-trigger edge survived.
        self.assertTrue(all(edge["minLevel"] >= 1 for edge in edges))
        self.assertEqual(sum("trigger" in edge for edge in edges), 1)

    def test_evolution_moves_are_exactly_the_level_zero_learnset_pairs(self):
        learnsets = _learnset_moves(self.level_data)
        expected = [
            [species_id, move_id]
            for species_id in sorted(learnsets)
            for move_id, level in sorted(learnsets[species_id].items(), key=lambda item: item[0])
            if level == 0
        ]
        expected = sorted(expected)
        self.assertEqual(self.evolution_moves, expected)
        self.assertEqual(len(self.evolution_moves), 345)
        self.assertEqual(len({species_id for species_id, _ in self.evolution_moves}), 279)
        self.assertEqual(
            len({(species_id, move_id) for species_id, move_id in self.evolution_moves}),
            345,
        )
        for species_id, move_id in self.evolution_moves:
            self.assertEqual(learnsets[species_id][move_id], 0)
            self.assertIn(str(move_id), self.moves)


class ExporterParsingTests(unittest.TestCase):
    """Pin the normalisation rules on a tiny synthetic dump."""

    def _write_synthetic_dump(self, path: Path) -> None:
        blocks = [
            (
                "pokemon_v2_pokemon",
                ["pokemon_species_id", "is_default", "id"],  # deliberately reordered
                [["1", "t", "1"], ["2", "t", "2"], ["2", "f", "100"]],
            ),
            (
                "pokemon_v2_pokemonspecies",
                ["id", "name", "evolves_from_species_id", "growth_rate_id"],
                [["1", "alpha", r"\N", "1"], ["2", "beta", "1", "1"]],
            ),
            (
                "pokemon_v2_pokemonmove",
                ["move_learn_method_id", "pokemon_id", "move_id", "level"],  # reordered
                [
                    # Alternate form (pokemon 100) must be ignored.
                    ["1", "100", "33", "5"],
                    # Union + minimum level for species 1.
                    ["1", "1", "45", "7"],
                    ["1", "1", "33", "1"],
                    ["1", "1", "45", "0"],
                    # Machine method must be ignored (species 2 must not get 45).
                    ["4", "2", "45", "1"],
                    # Union + minimum level for species 2; level 10 is superseded by 0.
                    ["1", "2", "33", "10"],
                    ["1", "2", "33", "0"],
                ],
            ),
            (
                "pokemon_v2_move",
                ["id", "name"],
                [["33", "tackle"], ["45", "growl"], ["46", "unused-move"]],
            ),
            (
                "pokemon_v2_growthrate",
                ["id", "name"],
                [["1", "medium"]],
            ),
            (
                "pokemon_v2_experience",
                ["level", "experience", "growth_rate_id"],
                [[str(level), str((level - 1) * 10), "1"] for level in range(1, 101)],
            ),
            (
                "pokemon_v2_evolutiontrigger",
                ["id", "name"],
                [["1", "level-up"], ["2", "trade"], ["3", "use-item"], ["10", "in-battle-level-up"]],
            ),
            (
                "pokemon_v2_pokemonevolution",
                ["evolution_trigger_id", "evolved_species_id", "min_level"],  # reordered
                [
                    ["1", "2", "16"],
                    ["1", "2", "14"],  # same pair, different version-group level
                    ["1", "2", r"\N"],  # friendship/time: no min level -> excluded
                    ["2", "2", r"\N"],  # trade -> excluded
                    ["3", "2", "30"],  # use-item -> excluded even though level is set
                    ["10", "2", "20"],  # in-battle-level-up -> included with trigger
                ],
            ),
        ]

        lines = [
            "-- synthetic dump for exporter tests",
            "SET statement_timeout = 0;",
            "",
            "COPY public.unrelated_table (id, note) FROM stdin;",
            "1\thello world",
            r"\.",
            "",
        ]
        for table, columns, rows in blocks:
            lines.append(f"COPY public.{table} ({', '.join(columns)}) FROM stdin;")
            lines.extend("\t".join(row) for row in rows)
            lines.append(r"\.")
            lines.append("")
        with gzip.open(path, "wt", encoding="utf-8", newline="\n") as handle:
            handle.write("\n".join(lines))

    def test_union_min_level_default_form_and_evolution_rules(self):
        synthetic_counts = {
            "species": 2,
            "learnset_pairs": 3,
            "evolution_moves": 2,
            "growth_rates": 1,
            "moves": 3,
            "evolution_edges": 3,
        }
        with tempfile.TemporaryDirectory() as tmp:
            dump_path = Path(tmp) / "synthetic.sql.gz"
            self._write_synthetic_dump(dump_path)
            with mock.patch.dict(exporter.EXPECTED_COUNTS, synthetic_counts, clear=False):
                payload = exporter.build_level_data(dump_path, limit=2)
                text = exporter.render(payload)
                rebuilt = exporter.build_level_data(dump_path, limit=2)

        self.assertEqual(payload["version"], 1)
        self.assertEqual(payload["maxLevel"], 100)
        self.assertEqual(
            payload["species"],
            {
                # [moveId, minLevel], sorted by level then move id.
                "1": {"growthRateId": 1, "learnset": [[45, 0], [33, 1]]},
                "2": {"growthRateId": 1, "learnset": [[33, 0]]},
            },
        )
        self.assertEqual(payload["evolutionMoves"], [[1, 45], [2, 33]])
        self.assertEqual(
            payload["moves"],
            {"33": "tackle", "45": "growl", "46": "unused-move"},
        )
        self.assertEqual(
            payload["growthRates"],
            {"1": {"name": "medium", "experience": [i * 10 for i in range(100)]}},
        )
        self.assertEqual(
            payload["evolutions"],
            [
                {"from": 1, "to": 2, "minLevel": 14},
                {"from": 1, "to": 2, "minLevel": 16},
                {"from": 1, "to": 2, "minLevel": 20, "trigger": "in-battle-level-up"},
            ],
        )
        # Rendering is deterministic and compact with a trailing newline.
        self.assertEqual(text, exporter.render(rebuilt))
        self.assertTrue(text.endswith("\n"))
        self.assertNotIn("\n  ", text)

    def test_empty_dump_fails_with_a_clear_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            dump_path = Path(tmp) / "empty.sql.gz"
            with gzip.open(dump_path, "wt", encoding="utf-8") as handle:
                handle.write("-- no tables here\n")
            with self.assertRaises(exporter.DumpFormatError) as raised:
                exporter.build_level_data(dump_path)
        self.assertIn("species count", str(raised.exception))


DUMP_PATH = Path(os.environ.get("POKEMON_DATA_DUMP", str(exporter.DEFAULT_DUMP)))


@unittest.skipUnless(
    DUMP_PATH.is_file(),
    "monolith dump not available (gitignored build artifact; set POKEMON_DATA_DUMP to run)",
)
class FullDumpExportTests(unittest.TestCase):
    """Regenerate from the real dump and compare with the committed asset."""

    def test_export_is_deterministic_and_matches_the_committed_asset(self):
        script = SCRIPTS_DIR / "export_level_data.py"
        with tempfile.TemporaryDirectory() as tmp:
            outputs = [Path(tmp) / "first.json", Path(tmp) / "second.json"]
            for output in outputs:
                proc = subprocess.run(
                    [sys.executable, str(script), "--dump", str(DUMP_PATH), "--out", str(output)],
                    cwd=str(ROOT),
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                )
                self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
                self.assertIn("Exported 1025 species, 18295 learnset pairs", proc.stdout)
            first, second = (path.read_bytes() for path in outputs)
            self.assertEqual(first, second, "exporter output is not deterministic")
            # The asset is generated with LF; tolerate a CRLF working copy on
            # Windows when comparing against the exported bytes.
            committed = LEVEL_DATA_PATH.read_bytes().replace(b"\r\n", b"\n")
            self.assertEqual(
                first,
                committed,
                "committed learnset.json is stale: re-run scripts/export_level_data.py",
            )


if __name__ == "__main__":
    unittest.main()

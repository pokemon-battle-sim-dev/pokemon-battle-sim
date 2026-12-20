"""Cross-engine parity tests verifying Python matches canonical JSON fixtures.

The exact same fixture file (`frontend/src/battle/engine/parity_vectors.json`)
is executed by Vitest in `frontend/src/battle/engine/parityVectors.test.ts` so
online and offline battle engines stay strictly locked together. It lives inside
`frontend/src/battle/engine/` so Docker frontend builds can typecheck tests
without sending `tests/` into the build context.
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from unittest.mock import patch

from src.damage import calculate_damage, type_effectiveness
from src.effects import end_of_turn_status_damage
from src.models import Move, PokemonBattleData, Stats

FIXTURES = json.loads(
    (
        Path(__file__).resolve().parents[1]
        / "frontend"
        / "src"
        / "battle"
        / "engine"
        / "parity_vectors.json"
    ).read_text(encoding="utf-8")
)


def _build_mon(data: dict) -> PokemonBattleData:
    pkmn = PokemonBattleData(
        name="parity-mon",
        level=data["level"],
        types=list(data["types"]),
        ability=data["ability"],
        stats=Stats(
            hp=data["hp"],
            attack=data.get("attack", 100),
            defense=data.get("defense", 100),
            sp_attack=data.get("sp_attack", 100),
            sp_defense=data.get("sp_defense", 100),
            speed=100,
        ),
        max_hp=data["hp"],
        moves=[],
        status=data.get("status"),
    )
    pkmn.stat_stages.update(data.get("stat_stages", {}))
    return pkmn


class EngineParityVectorsTests(unittest.TestCase):
    def test_damage_vectors_match_canonical_fixture(self):
        for vec in FIXTURES["damage_vectors"]:
            with self.subTest(vector=vec["id"]):
                atk = _build_mon(vec["attacker"])
                dfn = _build_mon(vec["defender"])
                if vec.get("critical"):
                    atk.volatile_statuses["laser-focus"] = 1
                mv = vec["move"]
                move = Move(
                    name=mv["name"],
                    power=mv["power"],
                    accuracy=100,
                    pp=20,
                    current_pp=20,
                    move_type=mv["move_type"],
                    damage_class=mv["damage_class"],
                    effect_chance=None,
                    effect_entries=[],
                )
                with patch("src.damage.random.random", return_value=0.5), patch(
                    "src.damage.random.uniform", return_value=1.0
                ):
                    got = calculate_damage(
                        atk,
                        dfn,
                        move,
                        vec["attacker"]["current_hp"],
                        defender_current_hp=vec["defender"]["current_hp"],
                    )
                self.assertEqual(got, vec["expected"], f"Mismatch on {vec['id']}")

    def test_type_effectiveness_vectors_match_canonical_fixture(self):
        for vec in FIXTURES["type_effectiveness_vectors"]:
            with self.subTest(vector=vec):
                got = type_effectiveness(
                    vec["move_type"], vec["defender_types"], vec["ability"]
                )
                self.assertAlmostEqual(got, vec["expected"], places=6)

    def test_residual_status_vectors_match_canonical_fixture(self):
        for vec in FIXTURES["residual_status_vectors"]:
            with self.subTest(vector=vec):
                pkmn = PokemonBattleData(
                    name="status-mon",
                    level=50,
                    types=["normal"],
                    ability="none",
                    stats=Stats(
                        hp=vec["max_hp"],
                        attack=100,
                        defense=100,
                        sp_attack=100,
                        sp_defense=100,
                        speed=100,
                    ),
                    max_hp=vec["max_hp"],
                    moves=[],
                    status=vec["status"],
                )
                hp_after, _ = end_of_turn_status_damage(
                    pkmn, vec["max_hp"], vec["max_hp"]
                )
                self.assertEqual(vec["max_hp"] - hp_after, vec["expected_damage"])

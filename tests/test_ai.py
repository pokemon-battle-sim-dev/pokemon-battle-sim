"""Unit tests for the multi-tier opponent AI in src/session/ai.py."""

from __future__ import annotations

import random
import unittest

from src.models import Move, PokemonBattleData, Stats
from src.session.ai import choose_opponent_move, choose_opponent_switch


def _move(
    name: str,
    *,
    power: int = 0,
    accuracy: int = 100,
    move_type: str = "normal",
    damage_class: str = "physical",
    priority: int = 0,
    ailment: str | None = None,
) -> Move:
    return Move(
        name=name,
        power=power,
        accuracy=accuracy,
        pp=15,
        current_pp=15,
        move_type=move_type,
        damage_class=damage_class,
        priority=priority,
        effect_chance=100 if ailment else None,
        ailment=ailment,
    )


def _poke(name: str, types: list[str], moves: list[Move], hp: int = 200, ability: str = "none") -> PokemonBattleData:
    return PokemonBattleData(
        name=name,
        level=50,
        types=types,
        ability=ability,
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100, sp_defense=100, speed=100),
        max_hp=hp,
        current_hp=hp,
        moves=moves,
    )


class OpponentAiTests(unittest.TestCase):
    def test_hard_avoids_immune_move_and_picks_super_effective(self):
        ai = _poke(
            "jolteon",
            ["electric"],
            [
                _move("thunderbolt", power=90, move_type="electric", damage_class="special"),
                _move("shadow-ball", power=80, move_type="ghost", damage_class="special"),
            ],
        )
        ground_foe = _poke("garchomp", ["dragon", "ground"], [])
        picked = choose_opponent_move(ai, random.Random(1), player=ground_foe, difficulty="hard")
        self.assertEqual(picked.name, "shadow-ball")

    def test_hard_prefers_priority_ko_finisher(self):
        ai = _poke(
            "lucario",
            ["fighting"],
            [
                _move("close-combat", power=120, move_type="fighting", damage_class="physical"),
                _move("quick-attack", power=40, move_type="normal", damage_class="physical", priority=1),
            ],
        )
        low_foe = _poke("alakazam", ["psychic"], [], hp=100)
        picked = choose_opponent_move(
            ai, random.Random(1), player=low_foe, difficulty="hard", opponent_hp=200, player_hp=10
        )
        self.assertEqual(picked.name, "quick-attack")

    def test_expert_stalls_with_protect_against_burned_foe(self):
        ai = _poke(
            "umbreon",
            ["dark"],
            [
                _move("protect", damage_class="status"),
                _move("tackle", power=40, move_type="normal", damage_class="physical"),
            ],
        )
        burned_foe = _poke("snorlax", ["normal"], [])
        burned_foe.status = "burn"
        picked = choose_opponent_move(ai, random.Random(1), player=burned_foe, difficulty="expert")
        self.assertEqual(picked.name, "protect")

    def test_choose_opponent_switch_picks_type_advantage(self):
        foe = _poke("charizard", ["fire", "flying"], [])
        fainted = _poke("venusaur", ["grass"], [], hp=100)
        bad = _poke("scizor", ["bug", "steel"], [_move("x-scissor", power=80, move_type="bug")])
        good = _poke("blastoise", ["water"], [_move("surf", power=90, move_type="water", damage_class="special")])
        idx = choose_opponent_switch([fainted, bad, good], [0, 100, 100], 0, player=foe, difficulty="hard")
        self.assertEqual(idx, 2)


if __name__ == "__main__":
    unittest.main()

"""Tests for MCTS battle coach analysis and `mcts` AI tier."""

from __future__ import annotations

import random
import unittest
from unittest.mock import patch

from src.models import Move, PokemonBattleData, Stats
from src.session.ai import choose_opponent_move
from src.session.mcts import (
    _EXPLORATION_C,
    DEFAULT_ITERATIONS,
    DEFAULT_MAX_DEPTH,
    MctsResult,
    analyze_position_mcts,
    evaluate_state,
)


def _move(name: str, power: int, move_type: str, damage_class: str = "special") -> Move:
    return Move(
        name=name,
        power=power,
        accuracy=100,
        pp=15,
        current_pp=15,
        move_type=move_type,
        damage_class=damage_class,
        effect_chance=None,
    )


def _poke(name: str, types: list[str], moves: list[Move], hp: int = 160, speed: int = 100) -> PokemonBattleData:
    return PokemonBattleData(
        name=name,
        level=50,
        types=types,
        ability="none",
        stats=Stats(hp=hp, attack=100, defense=90, sp_attack=120, sp_defense=90, speed=speed),
        max_hp=hp,
        current_hp=hp,
        moves=moves,
    )


class MctsTests(unittest.TestCase):
    def test_evaluate_state_terminal_and_bounds(self):
        a = _poke("jolteon", ["electric"], [])
        b = _poke("gyarados", ["water", "flying"], [])
        self.assertEqual(evaluate_state(a, b, 100, 0), 1.0)
        self.assertEqual(evaluate_state(a, b, 0, 100), 0.0)
        mid = evaluate_state(a, b, 100, 100)
        self.assertGreaterEqual(mid, 0.0)
        self.assertLessEqual(mid, 1.0)

    def test_mcts_prefers_super_effective_over_splash(self):
        ai = _poke(
            "jolteon",
            ["electric"],
            [
                _move("splash", 0, "normal", "status"),
                _move("thunderbolt", 90, "electric", "special"),
            ],
            speed=135,
        )
        foe = _poke("gyarados", ["water", "flying"], [_move("tackle", 40, "normal", "physical")], speed=85)
        result = analyze_position_mcts(ai, foe, iterations=40, max_depth=2, rng=random.Random(7))
        self.assertEqual(result.best_move_index, 1)
        picked = choose_opponent_move(ai, random.Random(7), player=foe, difficulty="mcts")
        self.assertEqual(picked.name, "thunderbolt")

    def test_mcts_budget_defaults_are_96_iterations_depth_2(self):
        self.assertEqual(DEFAULT_ITERATIONS, 96)
        self.assertEqual(DEFAULT_MAX_DEPTH, 2)
        self.assertEqual(analyze_position_mcts.__defaults__, None)
        defaults = analyze_position_mcts.__kwdefaults__
        self.assertEqual(defaults["iterations"], 96)
        self.assertEqual(defaults["max_depth"], 2)

        ai = _poke(
            "jolteon",
            ["electric"],
            [
                _move("splash", 0, "normal", "status"),
                _move("thunderbolt", 90, "electric", "special"),
            ],
        )
        foe = _poke("gyarados", ["water", "flying"], [_move("tackle", 40, "normal", "physical")])
        result = analyze_position_mcts(ai, foe, rng=random.Random(7))
        self.assertEqual(result.iterations, 96)

    def test_mcts_tier_passes_aligned_budget_to_search(self):
        ai = _poke(
            "jolteon",
            ["electric"],
            [
                _move("splash", 0, "normal", "status"),
                _move("thunderbolt", 90, "electric", "special"),
            ],
        )
        foe = _poke("gyarados", ["water", "flying"], [_move("tackle", 40, "normal", "physical")])
        fake = MctsResult(current_win_rate=0.5, best_move_index=1, iterations=96, evaluations=[])
        with patch("src.session.mcts.analyze_position_mcts", return_value=fake) as mocked:
            picked = choose_opponent_move(ai, random.Random(7), player=foe, difficulty="mcts")
        self.assertEqual(picked.name, "thunderbolt")
        kwargs = mocked.call_args.kwargs
        self.assertEqual(kwargs["iterations"], 96)
        self.assertEqual(kwargs["max_depth"], 2)

    def test_ucb1_exploration_constant_is_intentionally_kept(self):
        # UCB1 is not PUCT: keep its tuned constant instead of copying PUCT_C=0.8.
        self.assertEqual(_EXPLORATION_C, 1.1)


if __name__ == "__main__":
    unittest.main()

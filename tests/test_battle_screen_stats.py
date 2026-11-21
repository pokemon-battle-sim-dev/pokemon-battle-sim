"""Tests for the battle-screen stat-stage display and turn-grouped log helpers.

These cover the two new pure helpers introduced by the UI redesign: the
seven-stat-stage chip renderer (reads the engine's ``stat_stages`` dict) and the
turn-grouping of the flat battle log (driven by the parallel ``battle_log_turns``
list). They verify rendering output without touching the battle engine.
"""

import unittest

from src.ui.components import stat_stages_html
from src.ui.screens.battle_screen import _group_log_by_turn


class StatStagesHtmlTests(unittest.TestCase):
    def test_positive_negative_and_zero_are_distinguished(self):
        html = stat_stages_html(
            {"attack": 2, "defense": -1, "sp_attack": 0, "sp_defense": 0,
             "speed": 0, "accuracy": 0, "evasion": 0}
        )
        self.assertIn("攻击 +2", html)
        self.assertIn("防御 -1", html)
        self.assertIn("特攻 ±0", html)
        # Positive uses the green color, negative the red, zero the grey.
        self.assertIn("#22c55e", html)
        self.assertIn("#ef4444", html)
        self.assertIn("#64748b", html)

    def test_all_seven_stats_present(self):
        html = stat_stages_html({})
        for label in ("攻击", "防御", "特攻", "特防", "速度", "命中", "闪避"):
            self.assertIn(label, html)

    def test_missing_keys_default_to_zero(self):
        html = stat_stages_html({"attack": 3})
        self.assertIn("命中 ±0", html)
        self.assertIn("闪避 ±0", html)


class GroupLogByTurnTests(unittest.TestCase):
    def test_groups_consecutive_lines_by_turn(self):
        log = ["a", "b", "c", "d"]
        turns = [0, 0, 1, 1]
        grouped = _group_log_by_turn(log, turns)
        self.assertEqual(grouped, [(0, ["a", "b"]), (1, ["c", "d"])])

    def test_interleaved_turns_form_distinct_groups(self):
        log = ["a", "b", "c"]
        turns = [1, 2, 1]
        grouped = _group_log_by_turn(log, turns)
        self.assertEqual(
            grouped,
            [(1, ["a"]), (2, ["b"]), (1, ["c"])],
        )

    def test_missing_turn_entries_fall_into_none_group(self):
        log = ["a", "b", "c"]
        turns = [1, 1]
        grouped = _group_log_by_turn(log, turns)
        self.assertEqual(grouped, [(1, ["a", "b"]), (None, ["c"])])

    def test_empty_log_returns_empty(self):
        self.assertEqual(_group_log_by_turn([], []), [])


if __name__ == "__main__":
    unittest.main()

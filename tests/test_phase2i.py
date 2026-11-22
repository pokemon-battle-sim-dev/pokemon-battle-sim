"""Phase 2I tests: cross-turn ``last_damage_taken`` reset with Substitute.

These lock the end-of-turn reset behaviour through the real battle-execution
flow (``execute_turn`` + ``apply_end_of_turn_effects``) — the same functions
``BattleSession.submit_move`` drives internally — without manually assigning
``last_damage_taken`` or any final state.
"""

from __future__ import annotations

import unittest
from unittest.mock import patch

from src.battle import _perform_attack, apply_end_of_turn_effects, execute_turn
from src.models import BattleState, Move, PokemonBattleData, Stats


def _move(name, *, power=40, damage_class="physical", move_type="normal", pp=20):
    return Move(
        name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
        move_type=move_type, damage_class=damage_class, effect_chance=None,
    )


def _pk(name, *, hp=200, types=None, speed=100, moves=None):
    return PokemonBattleData(
        name=name, level=50, types=types or ["normal"], ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=speed),
        max_hp=hp, current_hp=hp,
        moves=moves if moves is not None else [_move("tackle")],
    )


def _resolve_turn(state, player, opponent, player_move, opponent_move):
    """Run one full turn's attacks with deterministic damage (no crit, max roll)."""
    with patch("src.damage.random.random", return_value=0.99), \
         patch("src.damage.random.uniform", return_value=1.0):
        return execute_turn(state, player, opponent, player_move, opponent_move)


class CrossTurnDamageRecordTests(unittest.TestCase):
    """A Substitute-only hit must not resurrect a previous turn's body damage."""

    def _setup(self):
        # "fighting" types on both sides avoid STAB so tackle power 80 = 37 and
        # power 40 = 19 exactly.
        player = _pk(
            "player", types=["fighting"], speed=200,
            moves=[
                _move("tackle", power=80),
                _move("substitute", damage_class="status", power=0),
            ],
        )
        opponent = _pk("opponent", types=["fighting"], speed=50,
                       moves=[_move("tackle", power=40)])
        state = BattleState(player_hp=200, opponent_hp=200, turn_count=1, winner=None)
        return player, opponent, state

    def test_last_damage_taken_resets_across_turns_with_substitute(self):
        player, opponent, state = self._setup()

        # --- Turn 1: both sides hit each other's body. ---
        _resolve_turn(state, player, opponent, player.moves[0], opponent.moves[0])
        self.assertGreater(player.last_damage_taken, 0)  # opponent hit the body
        self.assertLess(state.player_hp, 200)            # body really lost HP

        # --- End of turn 1: the record resets. ---
        apply_end_of_turn_effects(state=state, player=player, opponent=opponent)
        self.assertEqual(player.last_damage_taken, 0)
        self.assertIsNone(player.last_damage_class)

        # --- Turn 2: player substitutes, opponent hits the substitute. ---
        body_before = state.player_hp
        _resolve_turn(state, player, opponent, player.moves[1], opponent.moves[0])
        self.assertGreater(player.substitute_hp, 0)     # substitute established
        self.assertLess(player.substitute_hp, 50)       # and it absorbed the hit
        # The body only lost the 50-HP substitute cost, NOT the opponent's 19.
        self.assertEqual(state.player_hp, body_before - 50)
        self.assertEqual(player.last_damage_taken, 0)   # no stale body damage

    def test_counter_does_not_reuse_previous_turn_body_damage_after_substitute_hit(self):
        player, opponent, state = self._setup()

        # Turn 1: opponent hit the body (record = 19).
        _resolve_turn(state, player, opponent, player.moves[0], opponent.moves[0])
        self.assertEqual(player.last_damage_taken, 19)
        apply_end_of_turn_effects(state=state, player=player, opponent=opponent)
        self.assertEqual(player.last_damage_taken, 0)

        # Turn 2: substitute absorbs the hit — body untouched this turn.
        _resolve_turn(state, player, opponent, player.moves[1], opponent.moves[0])
        self.assertEqual(player.last_damage_taken, 0)

        # Counter now sees no qualifying body damage and must fail, leaving the
        # opponent's HP unchanged (no stale 19 from turn 1 is reflected).
        opponent_hp_before = state.opponent_hp
        counter = _move("counter", power=0, move_type="fighting")
        _, opponent_hp_after, logs = _perform_attack(
            player, opponent, counter, state.player_hp, state.opponent_hp,
            force_hit=True, force_effect=True,
            ignore_status_restrictions=True, skip_pp=True,
        )
        self.assertEqual(opponent_hp_after, opponent_hp_before)
        self.assertTrue(any("no matching hit" in line for line in logs))


if __name__ == "__main__":
    unittest.main()

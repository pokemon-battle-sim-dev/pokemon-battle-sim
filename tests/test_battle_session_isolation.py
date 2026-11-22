"""Multi-instance isolation tests for ``BattleSession``.

Two sessions in the same process must be fully independent: state, events,
randomness and move-usage records can never leak from one to the other, and
ending one battle must not affect the other.
"""

import random
import unittest

from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSession, SessionStatus


def _move(name="tackle", power=40, pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type="normal", damage_class="physical", effect_chance=None)


def _pokemon(name, hp=200):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, moves=[_move()],
    )


def _team(*names):
    return [{"id": f"id-{n}", "pokemon": _pokemon(n)} for n in names]


def _build(seed):
    pt = _team("bulbasaur", "pikachu")
    ot = _team("charmander", "squirtle")
    s = BattleSession(pt, ot, mode="normal", rng=random.Random(seed))
    s.initialize()
    return s


class BattleSessionIsolationTests(unittest.TestCase):
    def test_state_is_independent(self):
        a = _build(1)
        b = _build(2)
        a.submit_move(0)
        # B's state must be untouched by A's turn.
        self.assertEqual(b.state.turn_count, 1)
        self.assertEqual(b.player_team_hps, [200, 200])
        self.assertNotEqual(a.state.player_hp, b.state.player_hp)

    def test_events_are_independent(self):
        a = _build(1)
        b = _build(2)
        a.submit_move(0)
        b.submit_move(0)
        # Each session numbers its own events from zero and never sees the other's.
        self.assertEqual(a.get_events()[0].sequence, 0)
        self.assertEqual(b.get_events()[0].sequence, 0)
        self.assertIsNot(a.get_events(), b.get_events())
        self.assertEqual(len(a.get_events()), len(b.get_events()))

    def test_randomness_is_deterministic_per_session(self):
        a1 = _build(7)
        a2 = _build(7)
        r1 = a1.submit_move(0)
        r2 = a2.submit_move(0)
        self.assertEqual(a1.player_team_hps, a2.player_team_hps)
        self.assertEqual(a1.opponent_team_hps, a2.opponent_team_hps)
        self.assertEqual([e.type for e in r1.events], [e.type for e in r2.events])

    def test_global_random_module_is_not_consumed(self):
        state_before = random.getstate()
        a = _build(1)
        b = _build(2)
        a.submit_move(0)
        b.submit_move(0)
        # The process-global random module is left untouched by both sessions.
        self.assertEqual(random.getstate(), state_before)

    def test_finishing_one_does_not_affect_the_other(self):
        a = _build(1)
        b = _build(2)
        a.state.winner = "player"
        a._status = SessionStatus.FINISHED
        # B is still fully playable.
        self.assertEqual(b.status, SessionStatus.WAITING_FOR_ACTION)
        result = b.submit_move(0)
        self.assertIsNone(result.winner)

    def test_move_usage_records_do_not_leak(self):
        a = _build(1)
        b = _build(2)
        a.submit_move(0)
        # A consumed PP on its own Pokémon object; B's are untouched.
        self.assertEqual(b.player_team[0]["pokemon"].moves[0].current_pp, 20)


if __name__ == "__main__":
    unittest.main()

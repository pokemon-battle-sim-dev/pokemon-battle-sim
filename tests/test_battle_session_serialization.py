"""Serialization / restore tests for ``BattleSession``.

Verifies that a battle can be exported to a JSON-compatible dict, rebuilt, and
continued — without losing HP, PP, stat stages, status, turn count, events or
random-number state.
"""

import json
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


def _build(seed=1):
    pt = [{"id": "p1", "pokemon": _pokemon("bulbasaur")},
          {"id": "p2", "pokemon": _pokemon("pikachu")}]
    ot = [{"id": "o1", "pokemon": _pokemon("charmander")},
          {"id": "o2", "pokemon": _pokemon("squirtle")}]
    s = BattleSession(pt, ot, mode="normal", rng=random.Random(seed))
    s.initialize()
    return s


class BattleSessionSerializationTests(unittest.TestCase):
    def test_to_dict_is_json_serializable(self):
        s = _build()
        s.submit_move(0)
        json.dumps(s.to_dict())  # must not raise

    def test_round_trip_preserves_core_state(self):
        s = _build()
        s.submit_move(0)
        d = s.to_dict()
        s2 = BattleSession.from_dict(json.loads(json.dumps(d)))

        self.assertEqual(s2.state.turn_count, s.state.turn_count)
        self.assertEqual(s2.state.winner, s.state.winner)
        self.assertEqual(s2.player_team_hps, s.player_team_hps)
        self.assertEqual(s2.opponent_team_hps, s.opponent_team_hps)
        self.assertEqual(s2.battle_log, s.battle_log)
        self.assertEqual(len(s2.get_events()), len(s.get_events()))
        self.assertEqual(
            [e.sequence for e in s2.get_events()],
            [e.sequence for e in s.get_events()],
        )

    def test_round_trip_preserves_pp_stat_stages_and_status(self):
        s = _build()
        active = s.player_team[0]["pokemon"]
        active.moves[0].current_pp -= 3
        active.stat_stages["attack"] = 2
        active.status = "burn"
        d = s.to_dict()
        s2 = BattleSession.from_dict(json.loads(json.dumps(d)))

        active2 = s2.player_team[0]["pokemon"]
        self.assertEqual(active2.moves[0].current_pp, active.moves[0].current_pp)
        self.assertEqual(active2.stat_stages["attack"], 2)
        self.assertEqual(active2.status, "burn")

    def test_restored_session_continues_deterministically(self):
        s = _build(seed=42)
        s.submit_move(0)
        s2 = BattleSession.from_dict(json.loads(json.dumps(s.to_dict())))

        # The restored session's RNG is identical, so the next turn matches the
        # original session's next turn exactly.
        s.submit_move(0)
        s2.submit_move(0)
        self.assertEqual(s2.player_team_hps, s.player_team_hps)
        self.assertEqual(s2.opponent_team_hps, s.opponent_team_hps)

    def test_pending_switch_state_round_trips(self):
        s = _build()
        s.player_team_hps[0] = 1
        s.state.player_hp = 1
        r1 = s.submit_move(0)
        self.assertTrue(r1.needs_switch)

        s2 = BattleSession.from_dict(json.loads(json.dumps(s.to_dict())))
        self.assertEqual(s2.status, SessionStatus.WAITING_FOR_SWITCH)

        r2 = s2.submit_switch(1)
        self.assertFalse(r2.needs_switch)
        self.assertEqual(s2.state.player_idx, 1)

    def test_finished_state_round_trips(self):
        s = _build()
        s.state.winner = "player"
        s._status = SessionStatus.FINISHED
        s2 = BattleSession.from_dict(json.loads(json.dumps(s.to_dict())))
        self.assertEqual(s2.status, SessionStatus.FINISHED)
        self.assertEqual(s2.get_result()["winner"], "player")


if __name__ == "__main__":
    unittest.main()

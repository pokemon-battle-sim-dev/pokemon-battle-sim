"""Unit tests for the player-vs-player state machine inside ``BattleSession``."""

import json
import random
import unittest

from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSession, SessionStatus


def _move(name="tackle", power=40, pp=20):
    return Move(
        name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
        move_type="normal", damage_class="physical", effect_chance=None,
    )


def _pokemon(name, hp=200):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, moves=[_move()],
    )


def _pvp(seed=7):
    pt = [{"id": "p1", "pokemon": _pokemon("bulbasaur")},
          {"id": "p2", "pokemon": _pokemon("pikachu")}]
    ot = [{"id": "o1", "pokemon": _pokemon("charmander")},
          {"id": "o2", "pokemon": _pokemon("squirtle")}]
    session = BattleSession(pt, ot, mode="pvp", rng=random.Random(seed))
    session.initialize()
    return session


class PvpSessionTests(unittest.TestCase):
    def test_pvp_session_rejects_legacy_single_submit_apis(self):
        session = _pvp()
        self.assertTrue(session.is_pvp)
        self.assertEqual(session.mode, "normal")
        with self.assertRaises(ValueError):
            session.submit_move(0)
        with self.assertRaises(ValueError):
            session.submit_switch(1)
        self.assertEqual(session.pvp_owed_sides(), ["player", "opponent"])

    def test_host_action_is_parked_then_guest_completes_round(self):
        session = _pvp()
        result = session.submit_pvp_move("player", 0)
        self.assertEqual(result.events, [])
        self.assertEqual(result.logs, [])
        self.assertEqual(session.state.turn_count, 1)
        self.assertEqual(session.pvp_owed_sides(), ["opponent"])
        self.assertEqual(session.pvp_pending_sides(), ["player"])
        self.assertEqual(session.get_pvp_available_actions("player")["move"], False)
        self.assertEqual(session.get_pvp_available_actions("opponent")["move"], True)
        # Nothing was spent yet: PP is deducted only when the round resolves.
        self.assertEqual(session.player_team[0]["pokemon"].moves[0].current_pp, 20)
        self.assertEqual(session.player_team_hps[0], 200)
        self.assertEqual(session.opponent_team_hps[0], 200)

        with self.assertRaises(ValueError):
            session.submit_pvp_move("player", 0)

        resolved = session.submit_pvp_move("opponent", 0)
        self.assertTrue(resolved.events)
        self.assertEqual(resolved.turn, 1)
        self.assertEqual(session.state.turn_count, 2)
        self.assertEqual(session.pvp_owed_sides(), ["player", "opponent"])
        self.assertEqual(session.pvp_pending_sides(), [])
        self.assertEqual(session.player_team[0]["pokemon"].moves[0].current_pp, 19)
        self.assertEqual(session.opponent_team[0]["pokemon"].moves[0].current_pp, 19)
        self.assertLess(session.player_team_hps[0], 200)
        self.assertLess(session.opponent_team_hps[0], 200)

    def test_serialization_roundtrip_preserves_parked_action(self):
        session = _pvp()
        session.submit_pvp_move("player", 0)
        payload = json.loads(json.dumps(session.to_dict()))
        self.assertTrue(payload["pvp"])
        self.assertEqual(payload["pvp_pending_actions"],
                         {"player": {"type": "move", "move_index": 0}})

        restored = BattleSession.from_dict(payload)
        self.assertTrue(restored.is_pvp)
        self.assertEqual(restored.mode, "normal")
        self.assertEqual(restored.pvp_pending_sides(), ["player"])
        self.assertEqual(restored.pvp_owed_sides(), ["opponent"])
        self.assertEqual(restored.state.turn_count, 1)
        self.assertEqual(restored.get_pvp_available_actions("player")["move"], False)

        resolved = restored.submit_pvp_move("opponent", 0)
        self.assertTrue(resolved.events)
        self.assertEqual(restored.state.turn_count, 2)
        self.assertEqual(restored.pvp_pending_sides(), [])

    def test_legacy_serialized_payload_defaults_to_ai_session(self):
        session = _pvp()
        legacy = session.to_dict()
        for key in ("pvp", "pvp_pending_actions", "pvp_forced_sides"):
            legacy.pop(key, None)
        restored = BattleSession.from_dict(json.loads(json.dumps(legacy)))
        self.assertFalse(restored.is_pvp)
        self.assertEqual(restored.pvp_owed_sides(), [])
        self.assertEqual(restored.pvp_pending_sides(), [])
        # Legacy AI mutate-and-resolve API still works on restored payloads.
        result = restored.submit_move(0)
        self.assertTrue(result.events)

    def test_both_sides_switching_resolves_without_ai_action(self):
        session = _pvp()
        parked = session.submit_pvp_switch("player", 1)
        self.assertEqual(parked.events, [])
        self.assertEqual(session.pvp_owed_sides(), ["opponent"])
        resolved = session.submit_pvp_switch("opponent", 1)
        self.assertTrue(resolved.events)
        self.assertEqual(session.state.player_idx, 1)
        self.assertEqual(session.state.opponent_idx, 1)
        self.assertEqual(session.state.turn_count, 2)
        self.assertEqual(session.pvp_pending_sides(), [])
        self.assertEqual(session.get_pvp_available_actions("player")["move"], True)
        # No attacks occurred, so both replacements are at full health.
        self.assertEqual(session.player_team_hps[1], 200)
        self.assertEqual(session.opponent_team_hps[1], 200)

    def test_bad_inputs_are_rejected_without_mutating_state(self):
        session = _pvp()
        with self.assertRaises(ValueError):
            session.submit_pvp_move("player", 5)
        with self.assertRaises(ValueError):
            session.submit_pvp_switch("player", 0)  # active Pokémon
        with self.assertRaises(ValueError):
            session.submit_pvp_move("spectator", 0)
        self.assertEqual(session.pvp_pending_sides(), [])
        self.assertEqual(session.state.turn_count, 1)
        # A finished session refuses further actions.
        session._status = SessionStatus.FINISHED
        with self.assertRaises(ValueError):
            session.submit_pvp_move("player", 0)


if __name__ == "__main__":
    unittest.main()

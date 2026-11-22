"""Tests for ``BattleSessionFactory`` (create / restore + dependency injection)."""

import json
import random
import unittest

from src.battle import build_metronome_pool
from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSessionFactory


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


def _teams():
    pt = [{"id": "p1", "pokemon": _pokemon("bulbasaur")},
          {"id": "p2", "pokemon": _pokemon("pikachu")}]
    ot = [{"id": "o1", "pokemon": _pokemon("charmander")},
          {"id": "o2", "pokemon": _pokemon("squirtle")}]
    return pt, ot


def _catalog():
    # "ember" is not in METRONOME_EXCLUDED_MOVES, so it is a valid Metronome call.
    return {"ember": _move("ember", power=40)}


class BattleSessionFactoryTests(unittest.TestCase):
    def test_create_returns_initialized_session(self):
        factory = BattleSessionFactory()
        pt, ot = _teams()
        session = factory.create(pt, ot)
        self.assertEqual(session.state.turn_count, 1)
        self.assertEqual(session.status.value, "waiting_for_action")

    def test_create_isolates_sessions(self):
        factory = BattleSessionFactory(rng_factory=lambda: random.Random(1))
        pt, ot = _teams()
        a = factory.create(pt, ot)
        b = factory.create(_teams()[0], _teams()[1])
        a.submit_move(0)
        self.assertEqual(b.state.turn_count, 1)
        self.assertIsNot(a.get_events(), b.get_events())

    def test_restore_rebuilds_session(self):
        factory = BattleSessionFactory()
        pt, ot = _teams()
        session = factory.create(pt, ot)
        session.submit_move(0)
        restored = factory.restore(json.loads(json.dumps(session.to_dict())))
        self.assertEqual(restored.state.turn_count, session.state.turn_count)
        self.assertEqual(restored.player_team_hps, session.player_team_hps)

    def test_restore_continues_play(self):
        factory = BattleSessionFactory(rng_factory=lambda: random.Random(42))
        pt, ot = _teams()
        session = factory.create(pt, ot)
        session.submit_move(0)
        restored = factory.restore(json.loads(json.dumps(session.to_dict())))
        result = restored.submit_move(0)
        self.assertIsNone(result.winner)
        self.assertGreaterEqual(restored.state.turn_count, 3)

    def test_restore_reinjects_metronome_catalog(self):
        catalog = _catalog()
        factory = BattleSessionFactory(metronome_catalog=catalog)
        pt, ot = _teams()
        session = factory.create(pt, ot)
        restored = factory.restore(json.loads(json.dumps(session.to_dict())))
        # The catalog must be re-injected onto the restored session.
        self.assertIs(restored._metronome_catalog, catalog)
        pool = build_metronome_pool([], restored._metronome_catalog)
        self.assertEqual([m.name for m in pool], ["ember"])

    def test_restore_event_sequence_is_continuous(self):
        factory = BattleSessionFactory()
        pt, ot = _teams()
        session = factory.create(pt, ot)
        r1 = session.submit_move(0)
        r2 = session.submit_move(0)
        # Restore to just after the first turn, then continue.
        snapshot = json.loads(json.dumps(session.to_dict()))
        # Simulate: rebuild from the snapshot's stored events and sequence.
        restored = factory.restore(snapshot)
        seqs = [e.sequence for e in restored.get_events()]
        self.assertEqual(seqs, sorted(seqs))
        self.assertEqual(len(seqs), len(r1.events) + len(r2.events))
        # Continuing must not reuse an existing sequence number.
        next_events = restored.submit_move(0).events
        self.assertTrue(next_events)
        self.assertGreater(next_events[0].sequence, seqs[-1])

    def test_restore_preserves_rng_state(self):
        factory = BattleSessionFactory(rng_factory=lambda: random.Random(7))
        pt, ot = _teams()
        session = factory.create(pt, ot)
        session.submit_move(0)
        restored = factory.restore(json.loads(json.dumps(session.to_dict())))
        # Same RNG state => the next turn resolves identically.
        session.submit_move(0)
        restored.submit_move(0)
        self.assertEqual(session.player_team_hps, restored.player_team_hps)
        self.assertEqual(session.opponent_team_hps, restored.opponent_team_hps)

    def test_restore_preserves_special_state(self):
        factory = BattleSessionFactory()
        pt, ot = _teams()
        session = factory.create(pt, ot)
        session.player_team[0]["pokemon"].status = "burn"
        session.player_team[0]["pokemon"].stat_stages["attack"] = 2
        session.player_team[1]["pokemon"].moves[0].current_pp -= 5
        restored = factory.restore(json.loads(json.dumps(session.to_dict())))
        self.assertEqual(restored.player_team[0]["pokemon"].status, "burn")
        self.assertEqual(restored.player_team[0]["pokemon"].stat_stages["attack"], 2)
        self.assertEqual(
            restored.player_team[1]["pokemon"].moves[0].current_pp,
            session.player_team[1]["pokemon"].moves[0].current_pp,
        )


if __name__ == "__main__":
    unittest.main()

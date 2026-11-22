"""End-to-end tests for ``BattleSessionFactory.restore()`` with complex state.

These verify that the Factory restore path (NOT ``BattleSession.from_dict``)
correctly rebuilds a session whose battle state was mutated by Baton Pass,
Shed Tail, Transform and Metronome, and that the restored state actually takes
part in further battle resolution.
"""

from __future__ import annotations

import json
import random
import unittest
from unittest.mock import patch

from src.battle import build_metronome_pool
from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSessionFactory


def _move(name, *, power=0, damage_class="status", move_type="normal", pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type=move_type, damage_class=damage_class, effect_chance=None)


def _pk(name, *, hp=200, ability="none", moves=None, types=None):
    return PokemonBattleData(
        name=name, level=50, types=types or ["normal"], ability=ability,
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, current_hp=hp,
        moves=moves if moves is not None else [_move("tackle", power=40, damage_class="physical")],
    )


def _splash():
    return _move("splash", power=0, damage_class="status")


class FactoryRestoreStateTransferTests(unittest.TestCase):
    """All tests go through BattleSessionFactory.restore, then keep playing."""

    # -- Baton Pass ----------------------------------------------------------
    def test_factory_restore_baton_pass(self):
        factory = BattleSessionFactory(rng_factory=lambda: random.Random(42))
        a = _pk("a", hp=300, moves=[_move("baton-pass")])
        a.stat_stages["attack"] = 2
        a.substitute_hp = 30
        b = _pk("b", hp=300, moves=[_move("tackle", power=40, damage_class="physical")])
        c = _pk("c", hp=300)
        pt = [{"id": "p1", "pokemon": a}, {"id": "p2", "pokemon": b}, {"id": "p3", "pokemon": c}]
        ot = [{"id": "o1", "pokemon": _pk("x", hp=300, moves=[_splash()])},
              {"id": "o2", "pokemon": _pk("y", hp=300, moves=[_splash()])}]
        s = factory.create(pt, ot, mode="fast")

        with patch("src.battle.random.choice", return_value=1):
            s.submit_move(0)  # a uses Baton Pass -> switches to b (index 1)

        self.assertEqual(s.state.player_idx, 1)
        self.assertEqual(s.player_team[1]["pokemon"].stat_stages["attack"], 2)
        self.assertEqual(s.player_team[1]["pokemon"].substitute_hp, 30)

        restored = factory.restore(json.loads(json.dumps(s.to_dict())))
        self.assertEqual(restored.state.player_idx, 1)
        self.assertEqual(restored.player_team[1]["pokemon"].name, "b")
        self.assertEqual(restored.player_team[1]["pokemon"].stat_stages["attack"], 2)
        self.assertEqual(restored.player_team[1]["pokemon"].substitute_hp, 30)
        self.assertEqual(restored.player_team[1]["pokemon"].current_hp,
                         s.player_team[1]["pokemon"].current_hp)
        # reserves rebuilt without HP loss.
        self.assertEqual(restored.player_team[1]["pokemon"].reserves[0].current_hp,
                         s.player_team[1]["pokemon"].reserves[0].current_hp)

        # Continue: b attacks; the +2 attack stage boosts the damage.
        before = restored.opponent_team_hps[0]
        restored.submit_move(0)
        self.assertLess(restored.opponent_team_hps[0], before)

    # -- Shed Tail -----------------------------------------------------------
    def test_factory_restore_shed_tail(self):
        factory = BattleSessionFactory(rng_factory=lambda: random.Random(42))
        a = _pk("a", hp=300, moves=[_move("shed-tail")])
        b = _pk("b", hp=300, moves=[_move("tackle", power=40, damage_class="physical")])
        b.stat_stages["defense"] = 1  # incoming member's own stage must survive
        pt = [{"id": "p1", "pokemon": a}, {"id": "p2", "pokemon": b}]
        # taunt is a status move the substitute blocks, proving the substitute
        # takes part in further battle resolution.
        ot = [{"id": "o1", "pokemon": _pk("x", hp=300, moves=[_move("taunt", power=0, damage_class="status")])}]
        s = factory.create(pt, ot, mode="fast")

        s.submit_move(0)  # a uses Shed Tail -> switches to b

        self.assertEqual(s.state.player_idx, 1)
        self.assertEqual(s.player_team[0]["pokemon"].current_hp, 150)  # a paid half HP
        self.assertEqual(s.player_team[1]["pokemon"].substitute_hp, 150)
        self.assertEqual(s.player_team[1]["pokemon"].stat_stages["defense"], 1)
        # The opponent's taunt was blocked by the substitute.
        self.assertNotIn("taunt", s.player_team[1]["pokemon"].volatile_statuses)

        restored = factory.restore(json.loads(json.dumps(s.to_dict())))
        self.assertEqual(restored.state.player_idx, 1)
        self.assertEqual(restored.player_team[0]["pokemon"].current_hp, 150)
        self.assertEqual(restored.player_team[1]["pokemon"].substitute_hp, 150)
        self.assertEqual(restored.player_team[1]["pokemon"].stat_stages["defense"], 1)

        # Continue: b attacks, and the substitute keeps blocking the taunt.
        before = restored.opponent_team_hps[0]
        restored.submit_move(0)
        self.assertLess(restored.opponent_team_hps[0], before)
        self.assertNotIn("taunt", restored.player_team[1]["pokemon"].volatile_statuses)

    # -- Transform -----------------------------------------------------------
    def test_factory_restore_transform(self):
        factory = BattleSessionFactory(rng_factory=lambda: random.Random(42))
        ditto = _pk("ditto", hp=200, ability="limber",
                    moves=[_move("transform", power=0)])
        bulbasaur = _pk("bulbasaur", hp=200,
                        moves=[_move("tackle", power=40, damage_class="physical")])
        pt = [{"id": "p1", "pokemon": ditto}, {"id": "p2", "pokemon": bulbasaur}]
        gengar = _pk("gengar", hp=200, ability="levitate", types=["ghost", "poison"],
                     moves=[_move("shadow-ball", power=80, move_type="ghost", damage_class="special")])
        ot = [{"id": "o1", "pokemon": gengar}]
        s = factory.create(pt, ot, mode="fast")

        s.submit_move(0)  # Ditto uses Transform -> Gengar

        self.assertEqual(s.player_team[0]["pokemon"].transformed_into, "gengar")
        self.assertEqual(s.player_team[0]["pokemon"].ability, "levitate")
        self.assertEqual(s.player_team[0]["pokemon"].types, ["ghost", "poison"])
        self.assertIsNotNone(s.player_team[0]["pokemon"].transform_snapshot)

        restored = factory.restore(json.loads(json.dumps(s.to_dict())))
        ditto2 = restored.player_team[0]["pokemon"]
        self.assertEqual(ditto2.transformed_into, "gengar")
        self.assertEqual(ditto2.ability, "levitate")
        self.assertEqual(ditto2.types, ["ghost", "poison"])
        self.assertIsNotNone(ditto2.transform_snapshot)
        self.assertEqual([m.name for m in ditto2.moves], ["shadow-ball"])
        self.assertEqual([m.current_pp for m in ditto2.moves], [5])
        self.assertEqual(ditto2.current_hp, s.player_team[0]["pokemon"].current_hp)
        self.assertEqual(ditto2.name, "ditto")  # identity kept

        # Switch out after restore -> original form is restored.
        restored.submit_switch(1)
        self.assertEqual(restored.state.player_idx, 1)
        self.assertIsNone(ditto2.transformed_into)
        self.assertIsNone(ditto2.transform_snapshot)
        self.assertEqual(ditto2.ability, "limber")
        self.assertEqual(ditto2.types, ["normal"])
        self.assertEqual([m.name for m in ditto2.moves], ["transform"])

    # -- Metronome -----------------------------------------------------------
    def test_factory_restore_metronome_executes(self):
        catalog = {"ember": _move("ember", power=40, damage_class="special", move_type="fire")}
        factory = BattleSessionFactory(metronome_catalog=catalog,
                                       rng_factory=lambda: random.Random(42))
        a = _pk("a", hp=300, moves=[_move("metronome", power=0, damage_class="status")])
        pt = [{"id": "p1", "pokemon": a}]
        ot = [{"id": "o1", "pokemon": _pk("x", hp=300, moves=[_splash()])}]
        s = factory.create(pt, ot, mode="fast")

        restored = factory.restore(json.loads(json.dumps(s.to_dict())))

        # The catalog is re-injected (not merely non-empty), and Metronome
        # actually resolves a move: the opponent takes Ember damage.
        pool = build_metronome_pool([], restored._metronome_catalog)
        self.assertEqual([m.name for m in pool], ["ember"])
        before = restored.opponent_team_hps[0]
        result = restored.submit_move(0)
        self.assertLess(restored.opponent_team_hps[0], before)
        self.assertTrue(any("Metronome called" in line for line in result.logs))


if __name__ == "__main__":
    unittest.main()

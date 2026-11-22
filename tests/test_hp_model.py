"""Tests for the Step 1 HP data model (``current_hp`` + ``PartyState``).

These verify that each Pokémon's ``current_hp`` is the single authoritative HP,
that injured/fainted benched Pokémon survive serialize/restore unchanged, and
that the old ``player_team_hps`` view stays in sync with ``current_hp``.
"""

import json
import random
import unittest

from src.models import Move, PokemonBattleData, Stats, TransformSnapshot
from src.session import BattleSession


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


def _restore(session):
    return BattleSession.from_dict(json.loads(json.dumps(session.to_dict())))


class HpModelTests(unittest.TestCase):
    def test_initialize_sets_full_current_hp(self):
        s = _build()
        self.assertEqual([e["pokemon"].current_hp for e in s.player_team], [200, 200])
        self.assertEqual(s.player_team_hps, [200, 200])

    def test_attack_keeps_current_hp_in_sync_with_state(self):
        s = _build()
        s.submit_move(0)
        active = s.player_team[s.state.player_idx]["pokemon"]
        self.assertEqual(active.current_hp, s.state.player_hp)
        self.assertEqual(s.player_team_hps[s.state.player_idx], s.state.player_hp)

    def test_manual_switch_preserves_benched_hp(self):
        s = _build()
        # Injure the active, then switch it out — its HP must be preserved while
        # benched (not auto-restored to full).
        s.player_team[0]["pokemon"].current_hp = 45
        s.state.player_hp = 45
        s.submit_switch(1)  # bench slot 0
        self.assertEqual(s.player_team[0]["pokemon"].current_hp, 45)

    def test_injured_benched_roundtrips(self):
        s = _build()
        s.player_team[1]["pokemon"].current_hp = 60  # benched and injured
        s2 = _restore(s)
        self.assertEqual(s2.player_team[1]["pokemon"].current_hp, 60)
        self.assertEqual(s2.player_team_hps, [200, 60])
        # reserves is rebuilt from current_hp, not max_hp.
        self.assertEqual(s2.player_team[0]["pokemon"].reserves[0].current_hp, 60)

    def test_fainted_roundtrips_as_zero(self):
        s = _build()
        s.player_team[1]["pokemon"].current_hp = 0
        s2 = _restore(s)
        self.assertEqual(s2.player_team[1]["pokemon"].current_hp, 0)
        self.assertEqual(s2.player_team_hps, [200, 0])
        self.assertEqual(s2.player_team[0]["pokemon"].reserves[0].current_hp, 0)

    def test_active_injured_roundtrips(self):
        s = _build()
        s.submit_move(0)
        hp = s.state.player_hp
        s2 = _restore(s)
        self.assertEqual(s2.state.player_hp, hp)
        self.assertEqual(s2.player_team[s2.state.player_idx]["pokemon"].current_hp, hp)

    def test_reserves_rebuilt_from_current_hp(self):
        s = _build()
        s.player_team[1]["pokemon"].current_hp = 70
        s._rebuild_reserves()
        self.assertEqual(s.player_team[0]["pokemon"].reserves[0].current_hp, 70)

    def test_transform_and_special_state_roundtrip(self):
        s = _build()
        p = s.player_team[1]["pokemon"]
        p.current_hp = 33
        p.transformed_into = "ditto"
        p.transform_snapshot = TransformSnapshot(
            types=["normal"], ability="limber", stats=Stats(200, 100, 100, 100, 100, 100),
            base_stats={"hp": 48}, weight=40, moves=[_move()],
            stat_stages={"attack": 1, "defense": 0, "sp_attack": 0, "sp_defense": 0,
                         "speed": 0, "accuracy": 0, "evasion": 0},
        )
        p.is_boss = True
        p.boss_hp_multiplier = 2.0
        p.dynamax = True
        p.terastallized = True
        p.tera_type = "fire"
        p.illusion_disguise = "charmander"

        s2 = _restore(s)
        q = s2.player_team[1]["pokemon"]
        self.assertEqual(q.current_hp, 33)
        self.assertEqual(q.transformed_into, "ditto")
        self.assertIsNotNone(q.transform_snapshot)
        self.assertTrue(q.is_boss)
        self.assertEqual(q.boss_hp_multiplier, 2.0)
        self.assertTrue(q.dynamax)
        self.assertTrue(q.terastallized)
        self.assertEqual(q.tera_type, "fire")
        self.assertEqual(q.illusion_disguise, "charmander")


if __name__ == "__main__":
    unittest.main()

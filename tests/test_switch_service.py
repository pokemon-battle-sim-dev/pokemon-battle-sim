"""Tests for ``SwitchService`` (unified team-index switch operation)."""

import json
import random
import unittest

from src.battle_events import SWITCH_IN, SWITCH_OUT, begin_recording, stop_recording
from src.models import Move, PokemonBattleData, Stats, TransformSnapshot
from src.session import BattleSession, PartyState, SwitchService


def _move(name="tackle", power=40, pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type="normal", damage_class="physical", effect_chance=None)


def _pokemon(name, hp=200, ability="none"):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability=ability,
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, current_hp=hp, moves=[_move()],
    )


def _party(*names, hp=200):
    return PartyState([{"id": f"id-{i}-{n}", "pokemon": _pokemon(n, hp=hp)}
                       for i, n in enumerate(names)])


def _snapshot():
    return TransformSnapshot(
        types=["normal"], ability="limber",
        stats=Stats(200, 100, 100, 100, 100, 100),
        base_stats={"hp": 48}, weight=40, moves=[_move()],
        stat_stages={"attack": 0, "defense": 0, "sp_attack": 0, "sp_defense": 0,
                     "speed": 0, "accuracy": 0, "evasion": 0},
    )


class SwitchServiceTests(unittest.TestCase):
    def setUp(self):
        self.service = SwitchService()

    def test_basic_switch(self):
        party = _party("bulbasaur", "pikachu")
        old = party.pokemon_at(0)
        begin_recording(old, _pokemon("foe"), old.current_hp, 200)
        result = self.service.perform_switch(party, 0, 1, side="player",
                                             opponent=_pokemon("foe"), active_hp=old.current_hp)
        stop_recording()
        self.assertIs(result.new_pokemon, party.pokemon_at(1))
        self.assertEqual(result.new_hp, 200)

    def test_preserves_old_active_hp(self):
        party = _party("bulbasaur", "pikachu")
        party.set_hp(0, 45)
        begin_recording(party.pokemon_at(0), _pokemon("foe"), 45, 200)
        self.service.perform_switch(party, 0, 1, side="player",
                                    opponent=_pokemon("foe"), active_hp=45)
        stop_recording()
        self.assertEqual(party.hp_at(0), 45)  # benched, not healed

    def test_records_switch_events(self):
        party = _party("bulbasaur", "pikachu")
        old = party.pokemon_at(0)
        begin_recording(old, _pokemon("foe"), old.current_hp, 200)
        self.service.perform_switch(party, 0, 1, side="player",
                                    opponent=_pokemon("foe"), active_hp=old.current_hp)
        events = stop_recording()
        types = [e.type for e in events]
        self.assertIn(SWITCH_OUT, types)
        self.assertIn(SWITCH_IN, types)

    def test_entry_hazard_spikes_applies(self):
        party = _party("bulbasaur", "pikachu")
        old = party.pokemon_at(0)
        old.side_conditions = {"spikes": 1}
        begin_recording(old, _pokemon("foe"), old.current_hp, 200)
        result = self.service.perform_switch(party, 0, 1, side="player",
                                             opponent=_pokemon("foe"), active_hp=old.current_hp)
        stop_recording()
        self.assertLess(result.new_hp, 200)  # 1/8 max HP spikes damage

    def test_transform_restored_on_switch_out(self):
        party = _party("bulbasaur", "pikachu")
        old = party.pokemon_at(0)
        old.transformed_into = "charmander"
        old.transform_snapshot = _snapshot()
        begin_recording(old, _pokemon("foe"), old.current_hp, 200)
        self.service.perform_switch(party, 0, 1, side="player",
                                    opponent=_pokemon("foe"), active_hp=old.current_hp)
        stop_recording()
        self.assertIsNone(old.transformed_into)
        self.assertIsNone(old.transform_snapshot)

    def test_same_species_no_identity_confusion(self):
        party = _party("pikachu", "pikachu")
        # Injure only the benched (index 1) individual.
        party.set_hp(1, 30)
        begin_recording(party.pokemon_at(0), _pokemon("foe"), party.hp_at(0), 200)
        result = self.service.perform_switch(party, 0, 1, side="player",
                                             opponent=_pokemon("foe"), active_hp=party.hp_at(0))
        stop_recording()
        # The injured individual is the one switched in; the active (index 0) is full.
        self.assertEqual(result.new_hp, 30)
        self.assertEqual(party.hp_at(0), 200)

    def test_validation(self):
        party = _party("bulbasaur", "pikachu")
        party.set_hp(1, 0)
        with self.assertRaises(ValueError):
            self.service.perform_switch(party, 0, 1, side="player", active_hp=200)  # fainted
        with self.assertRaises(ValueError):
            self.service.perform_switch(party, 0, 0, side="player", active_hp=200)  # active
        with self.assertRaises(ValueError):
            self.service.perform_switch(party, 0, 9, side="player", active_hp=200)  # out of range


class SwitchServiceSessionIntegrationTests(unittest.TestCase):
    def test_manual_switch_then_restore_preserves_hp_and_identity(self):
        pt = [{"id": "p1", "pokemon": _pokemon("pikachu")},
              {"id": "p2", "pokemon": _pokemon("pikachu")}]
        ot = [{"id": "o1", "pokemon": _pokemon("charmander")},
              {"id": "o2", "pokemon": _pokemon("squirtle")}]
        s = BattleSession(pt, ot, mode="normal", rng=random.Random(1))
        s.initialize()
        s.player_team[1]["pokemon"].current_hp = 30  # injure the benched duplicate
        s.submit_switch(1)
        self.assertEqual(s.state.player_idx, 1)
        s2 = BattleSession.from_dict(json.loads(json.dumps(s.to_dict())))
        self.assertEqual(s2.state.player_idx, 1)
        self.assertEqual(s2.player_team[1]["pokemon"].current_hp, s.player_team[1]["pokemon"].current_hp)
        self.assertEqual(s2.player_team[0]["pokemon"].current_hp, 200)


if __name__ == "__main__":
    unittest.main()

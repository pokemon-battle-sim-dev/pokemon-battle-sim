"""Step 2A acceptance tests — the engine's switch model is now team-index based.

These verify the final acceptance criteria: after *any* switch path, every
Pokémon's identity, ``current_hp`` and persistent state are correct, and the
engine no longer overwrites another Pokémon object's fields to simulate a
switch.
"""

from __future__ import annotations

import json
import random
import unittest
from unittest.mock import patch

from src.battle import _force_switch, _perform_attack, _switch_active
from src.models import Move, PokemonBattleData, ReservePokemon, Stats
from src.party import PartyState, party_from_pokemon
from src.session import BattleSession


def _move(name="tackle", power=40, pp=20, damage_class="physical", move_type="normal"):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type=move_type, damage_class=damage_class, effect_chance=None)


def _pk(name, hp=200, ability="none"):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability=ability,
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, current_hp=hp, moves=[_move()],
    )


def _roar():
    return Move(name="roar", power=0, accuracy=100, pp=20, current_pp=20,
                move_type="normal", damage_class="status", effect_chance=None)


class SwitchIdentityTests(unittest.TestCase):
    """The engine updates the active index; it never overwrites a Pokémon object."""

    def test_switch_member_preserves_object_identity(self):
        party = PartyState([{"id": "a", "pokemon": _pk("bulbasaur")},
                            {"id": "b", "pokemon": _pk("pikachu")}])
        bulbasaur = party.pokemon_at(0)
        pikachu = party.pokemon_at(1)
        new_idx, new_hp, _ = _switch_active(party, 0, 1, active_hp=150)
        self.assertEqual(new_idx, 1)
        # Identity is preserved: slot 0 is still the same bulbasaur object,
        # with unchanged fields (no field overwrite).
        self.assertIs(party.pokemon_at(0), bulbasaur)
        self.assertEqual(party.pokemon_at(0).name, "bulbasaur")
        self.assertIs(party.pokemon_at(1), pikachu)
        self.assertEqual(party.pokemon_at(1).name, "pikachu")
        # The outgoing member's HP is persisted, never healed.
        self.assertEqual(bulbasaur.current_hp, 150)

    def test_forced_switch_preserves_outgoing_hp(self):
        user = _pk("user")
        target = _pk("target", hp=500)
        target.current_hp = 200
        replacement = _pk("replacement", hp=300)
        target.reserves = [ReservePokemon(replacement, 300)]
        target_party = party_from_pokemon(target)  # [target, replacement]
        target_idx = [0]
        _perform_attack(
            user, target, _roar(), 1000, 200,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            defender_party=target_party, defender_idx=target_idx,
        )
        self.assertEqual(target_idx[0], 1)
        self.assertEqual(target_party.pokemon_at(0).current_hp, 200)
        self.assertEqual(target_party.pokemon_at(1).name, "replacement")

    def test_consecutive_forced_switches_keep_all_hp(self):
        party = PartyState([{"id": "a", "pokemon": _pk("a")},
                            {"id": "b", "pokemon": _pk("b")},
                            {"id": "c", "pokemon": _pk("c")}])
        party.set_hp(0, 50)
        party.set_hp(1, 60)
        party.set_hp(2, 70)
        with patch("src.battle.random.choice", side_effect=[1, 2]):
            idx0, _, _, switched0 = _force_switch(party, 0, active_hp=50)
            self.assertTrue(switched0)
            self.assertEqual(idx0, 1)
            self.assertEqual(party.pokemon_at(0).current_hp, 50)

            idx1, _, _, switched1 = _force_switch(party, 1, active_hp=60)
            self.assertTrue(switched1)
            self.assertEqual(idx1, 2)
            self.assertEqual(party.pokemon_at(1).current_hp, 60)
            self.assertEqual(party.pokemon_at(2).current_hp, 70)

    def test_same_species_forced_switch_no_identity_confusion(self):
        party = PartyState([{"id": "p0", "pokemon": _pk("pikachu")},
                            {"id": "p1", "pokemon": _pk("pikachu")}])
        party.set_hp(1, 30)  # injure only the benched individual
        with patch("src.battle.random.choice", return_value=1):
            new_idx, new_hp, _, switched = _force_switch(party, 0, active_hp=200)
        self.assertTrue(switched)
        self.assertEqual(new_idx, 1)
        self.assertEqual(new_hp, 30)  # the injured one is switched in
        self.assertEqual(party.pokemon_at(0).current_hp, 200)  # outgoing stays full


class SpecialMoveTargetingTests(unittest.TestCase):
    """Healing Wish / Revival Blessing update the *correct* party member."""

    def test_revival_blessing_targets_correct_member(self):
        user = _pk("user")
        fainted = _pk("pikachu")
        fainted.current_hp = 0
        alive = _pk("pikachu")
        alive.current_hp = 100
        user.reserves = [ReservePokemon(fainted, 0), ReservePokemon(alive, 100)]
        user_party = party_from_pokemon(user)  # [user, fainted pikachu, alive pikachu]
        user_idx = [0]
        rb = Move(name="revival-blessing", power=0, accuracy=100, pp=20, current_pp=20,
                  move_type="normal", damage_class="status", effect_chance=None)
        _perform_attack(
            user, _pk("target"), rb, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            attacker_party=user_party, attacker_idx=user_idx,
        )
        # Only the fainted individual is revived; the other is untouched.
        self.assertGreater(user_party.pokemon_at(1).current_hp, 0)
        self.assertEqual(user_party.pokemon_at(2).current_hp, 100)

    def test_healing_wish_heals_the_switched_in_member(self):
        user = _pk("user", hp=100)
        replacement = _pk("replacement", hp=500)
        replacement.current_hp = 50
        user.reserves = [ReservePokemon(replacement, 50)]
        user_party = party_from_pokemon(user)  # [user, replacement]
        user_idx = [0]
        hw = Move(name="healing-wish", power=0, accuracy=100, pp=20, current_pp=20,
                  move_type="normal", damage_class="status", effect_chance=None)
        _perform_attack(
            user, _pk("target"), hw, 100, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            attacker_party=user_party, attacker_idx=user_idx,
        )
        self.assertEqual(user_idx[0], 1)
        self.assertEqual(user_party.pokemon_at(1).current_hp, 500)  # fully healed
        self.assertEqual(user_party.pokemon_at(0).current_hp, 0)  # user sacrificed


class SerializationAfterForcedSwitchTests(unittest.TestCase):
    """A forced switch's identity + HP survive a serialize/restore round-trip."""

    def test_forced_switch_then_restore_preserves_hp_and_identity(self):
        pt = [{"id": "p1", "pokemon": _pk("pikachu", hp=300)},
              {"id": "p2", "pokemon": _pk("bulbasaur", hp=300)}]
        ot = [{"id": "o1", "pokemon": _pk("charmander", hp=300)}]
        s = BattleSession(pt, ot, mode="fast", rng=random.Random(7))
        s.initialize()
        # Force a switch by injuring the active and submitting a switch.
        s.player_team[0]["pokemon"].current_hp = 120
        s.state.player_hp = 120
        s.submit_switch(1)
        self.assertEqual(s.state.player_idx, 1)
        data = json.loads(json.dumps(s.to_dict()))
        s2 = BattleSession.from_dict(data)
        self.assertEqual(s2.state.player_idx, 1)
        self.assertEqual(s2.player_team[0]["pokemon"].current_hp, 120)  # benched HP kept
        self.assertEqual(s2.player_team[1]["pokemon"].current_hp, s.player_team[1]["pokemon"].current_hp)


if __name__ == "__main__":
    unittest.main()

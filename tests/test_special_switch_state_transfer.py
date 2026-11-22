"""State-transfer regression tests for Transform, Baton Pass and Shed Tail.

These verify, at the engine and session level, that the three complex
state-passing mechanics do not corrupt party identity, persistent HP, active
index, or the temporary state that should (or should not) transfer across a
switch. They assert on real state, not just log text.
"""

from __future__ import annotations

import json
import random
import unittest
from unittest.mock import patch

from src.battle import _perform_attack, _switch_active, _transform
from src.models import Move, PokemonBattleData, ReservePokemon, Stats
from src.party import PartyState, party_from_pokemon
from src.session import BattleSession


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


def _resolve(user, target, move, *, user_hp=None, target_hp=None):
    """Run one attack with team context; return everything needed for asserts."""
    user_party = party_from_pokemon(user)
    target_party = party_from_pokemon(target)
    ui = [0]
    ti = [0]
    uhp = user.current_hp if user_hp is None else user_hp
    thp = target.current_hp if target_hp is None else target_hp
    uhp_out, thp_out, logs = _perform_attack(
        user, target, move, uhp, thp,
        force_hit=True, force_effect=True, ignore_status_restrictions=True,
        attacker_party=user_party, defender_party=target_party,
        attacker_idx=ui, defender_idx=ti,
    )
    return {
        "user_party": user_party, "target_party": target_party,
        "ui": ui, "ti": ti, "user_hp": uhp_out, "target_hp": thp_out, "logs": logs,
    }


class ShedTailStateTransferTests(unittest.TestCase):
    """Shed Tail passes the substitute but NOT stat stages."""

    def _user(self, *, stat_attack=0, substitute_hp=0, hp=1000):
        user = _pk("user", hp=hp, moves=[_move("shed-tail")])
        user.stat_stages["attack"] = stat_attack
        user.substitute_hp = substitute_hp
        return user

    def test_shed_tail_does_not_transfer_user_stat_stages(self):
        user = self._user(stat_attack=2)
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("shed-tail"))
        self.assertEqual(r["ui"][0], 1)
        switched = r["user_party"].pokemon_at(1)
        # The incoming member does NOT inherit the user's +2 attack.
        self.assertEqual(switched.stat_stages["attack"], 0)
        # The substitute is still transferred.
        self.assertGreater(switched.substitute_hp, 0)

    def test_shed_tail_preserves_incoming_stat_stages(self):
        user = self._user(stat_attack=2)
        replacement = _pk("replacement", hp=400)
        replacement.stat_stages["defense"] = 1
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("shed-tail"))
        switched = r["user_party"].pokemon_at(1)
        # The incoming member keeps its own +1 defense, and gets nothing from user.
        self.assertEqual(switched.stat_stages["defense"], 1)
        self.assertEqual(switched.stat_stages["attack"], 0)

    def test_shed_tail_deducts_user_hp(self):
        user = self._user(hp=1000)
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("shed-tail"))
        # The benched user paid half its max HP (1000 -> 500).
        self.assertEqual(r["user_party"].pokemon_at(0).current_hp, 500)

    def test_shed_tail_incoming_current_hp_unaffected(self):
        user = self._user(hp=1000)
        replacement = _pk("replacement", hp=400)
        replacement.current_hp = 250
        user.reserves = [ReservePokemon(replacement, 250)]
        r = _resolve(user, _pk("target", hp=1000), _move("shed-tail"))
        switched = r["user_party"].pokemon_at(1)
        # The incoming member's HP is its own (250), not the user's.
        self.assertEqual(switched.current_hp, 250)

    def test_shed_tail_substitute_hp_is_half_max(self):
        user = self._user(hp=1000)
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("shed-tail"))
        self.assertEqual(r["user_party"].pokemon_at(1).substitute_hp, 500)

    def test_shed_tail_incoming_entry_hazard_damages_only_hp(self):
        user = self._user(hp=1000)
        user.side_conditions = {"spikes": 1}
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("shed-tail"))
        switched = r["user_party"].pokemon_at(1)
        # Spikes: 1/8 of 400 = 50 → HP 400 -> 350; the substitute is untouched.
        self.assertEqual(switched.current_hp, 350)
        self.assertEqual(switched.substitute_hp, 500)


class ShedTailEdgeCaseTests(unittest.TestCase):
    """Shed Tail failure conditions and their HP behaviour."""

    def _shed(self, *, user_hp=1000, substitute_hp=0, reserves=True):
        user = _pk("user", hp=1000, moves=[_move("shed-tail")])
        user.substitute_hp = substitute_hp
        if reserves:
            user.reserves = [ReservePokemon(_pk("replacement", hp=400), 400)]
        target = _pk("target", hp=1000)
        return user, target

    def test_fails_when_hp_insufficient_and_does_not_deduct(self):
        user, target = self._shed(user_hp=500)
        r = _resolve(user, target, _move("shed-tail"), user_hp=500)
        self.assertEqual(r["ui"][0], 0)  # no switch
        self.assertEqual(r["user_hp"], 500)  # HP not deducted
        self.assertTrue(any("lacks enough HP" in l for l in r["logs"]))

    def test_fails_when_substitute_exists(self):
        user, target = self._shed(substitute_hp=100)
        r = _resolve(user, target, _move("shed-tail"))
        self.assertEqual(r["ui"][0], 0)
        self.assertEqual(r["user_hp"], 1000)
        self.assertTrue(any("already has a substitute" in l for l in r["logs"]))

    def test_fails_without_reserve(self):
        user, target = self._shed(reserves=False)
        r = _resolve(user, target, _move("shed-tail"))
        self.assertEqual(r["ui"][0], 0)
        self.assertEqual(r["user_hp"], 1000)
        self.assertTrue(any("no available replacement" in l for l in r["logs"]))

    def test_shed_tail_substitute_survives_serialization(self):
        pt = [{"id": "p1", "pokemon": _pk("user", hp=1000, moves=[_move("shed-tail")])},
              {"id": "p2", "pokemon": _pk("replacement", hp=400)}]
        ot = [{"id": "o1", "pokemon": _pk("charmander", hp=1000,
                                          moves=[_move("splash", power=0, damage_class="status")])}]
        s = BattleSession(pt, ot, mode="fast", rng=random.Random(0))
        s.initialize()
        s.submit_move(0)
        self.assertEqual(s.state.player_idx, 1)
        self.assertEqual(s.player_team[1]["pokemon"].substitute_hp, 500)
        s2 = BattleSession.from_dict(json.loads(json.dumps(s.to_dict())))
        self.assertEqual(s2.state.player_idx, 1)
        self.assertEqual(s2.player_team[1]["pokemon"].substitute_hp, 500)


class TransformLifecycleTests(unittest.TestCase):
    """Transform's full lifecycle keeps identity and HP correct."""

    def test_transform_full_lifecycle_no_residue(self):
        ditto = _pk("ditto", ability="limber",
                    moves=[_move("transform", power=0)])
        gengar = _pk("gengar", ability="levitate", types=["ghost", "poison"],
                     moves=[_move("shadow-ball", power=80, move_type="ghost")])
        bulbasaur = _pk("bulbasaur", ability="overgrow")
        ditto.reserves = [ReservePokemon(bulbasaur, 100)]
        party = PartyState([{"id": "ditto", "pokemon": ditto},
                            {"id": "bulbasaur", "pokemon": bulbasaur}])
        party.rebuild_reserves()
        ditto_obj = ditto  # record object identity

        # 1. Transform copies the target.
        _transform(ditto, gengar)
        self.assertEqual(ditto.transformed_into, "gengar")
        self.assertEqual(ditto.ability, "levitate")
        self.assertEqual(ditto.types, ["ghost", "poison"])
        self.assertIn("shadow-ball", [m.name for m in ditto.moves])
        self.assertIsNotNone(ditto.transform_snapshot)
        # Identity and slot are unchanged.
        self.assertIs(party.pokemon_at(0), ditto_obj)

        # 2. Damage while transformed is stored on current_hp.
        ditto.current_hp = 60

        # 3. Manual switch-out restores the original form.
        new_idx, _, _ = _switch_active(party, 0, 1, active_hp=60)
        self.assertEqual(new_idx, 1)
        self.assertIsNone(ditto.transformed_into)
        self.assertIsNone(ditto.transform_snapshot)
        self.assertEqual(ditto.ability, "limber")
        self.assertEqual(ditto.types, ["normal"])
        self.assertEqual(ditto.current_hp, 60)  # damage preserved

        # 4. Switch back in: same object, no residue.
        new_idx, _, _ = _switch_active(party, 1, 0, active_hp=100)
        self.assertEqual(new_idx, 0)
        self.assertIs(party.pokemon_at(0), ditto_obj)
        self.assertIsNone(ditto.transform_snapshot)
        self.assertNotIn("shadow-ball", [m.name for m in ditto.moves])

        # 5. Transform again into a different target — no residue from Gengar.
        alakazam = _pk("alakazam", ability="synchronize", types=["psychic"])
        _transform(ditto, alakazam)
        self.assertEqual(ditto.transformed_into, "alakazam")
        self.assertEqual(ditto.ability, "synchronize")
        self.assertEqual(ditto.types, ["psychic"])
        self.assertNotIn("shadow-ball", [m.name for m in ditto.moves])


class BatonPassStateTransferTests(unittest.TestCase):
    """Baton Pass transfers stages/substitute and nothing else."""

    def test_baton_pass_twice_transfers_stages_and_substitute(self):
        bp = _move("baton-pass")
        a = _pk("a", hp=1000, moves=[bp])
        a.stat_stages["attack"] = 2
        a.substitute_hp = 50
        b = _pk("b", hp=400, moves=[bp])
        c = _pk("c", hp=400)
        party = PartyState([{"id": "a", "pokemon": a},
                            {"id": "b", "pokemon": b},
                            {"id": "c", "pokemon": c}])
        party.rebuild_reserves()
        ai = [0]
        target = _pk("target", hp=1000)
        with patch("src.battle.random.choice", side_effect=[1, 2]):
            _perform_attack(a, target, bp, 1000, 1000,
                            force_hit=True, force_effect=True, ignore_status_restrictions=True,
                            attacker_party=party, attacker_idx=ai)
            self.assertEqual(ai[0], 1)
            self.assertEqual(party.pokemon_at(1).stat_stages["attack"], 2)
            self.assertEqual(party.pokemon_at(1).substitute_hp, 50)

            _perform_attack(party.pokemon_at(1), target, bp, 400, 1000,
                            force_hit=True, force_effect=True, ignore_status_restrictions=True,
                            attacker_party=party, attacker_idx=ai)
            self.assertEqual(ai[0], 2)
            self.assertEqual(party.pokemon_at(2).stat_stages["attack"], 2)
            self.assertEqual(party.pokemon_at(2).substitute_hp, 50)

    def test_baton_pass_does_not_transfer_status_or_hp(self):
        user = _pk("user", hp=1000, moves=[_move("baton-pass")])
        user.stat_stages["attack"] = 2
        user.status = "poison"
        replacement = _pk("replacement", hp=400)
        replacement.current_hp = 250
        user.reserves = [ReservePokemon(replacement, 250)]
        r = _resolve(user, _pk("target", hp=1000), _move("baton-pass"))
        switched = r["user_party"].pokemon_at(1)
        # Stages transfer; permanent status and HP do not.
        self.assertEqual(switched.stat_stages["attack"], 2)
        self.assertIsNone(switched.status)
        self.assertEqual(switched.current_hp, 250)

    def test_baton_pass_stages_survive_serialization(self):
        pt = [{"id": "p1", "pokemon": _pk("user", hp=1000, moves=[_move("baton-pass")])},
              {"id": "p2", "pokemon": _pk("replacement", hp=400)}]
        pt[0]["pokemon"].stat_stages["attack"] = 2
        pt[0]["pokemon"].substitute_hp = 40
        ot = [{"id": "o1", "pokemon": _pk("charmander", hp=1000,
                                          moves=[_move("splash", power=0, damage_class="status")])}]
        s = BattleSession(pt, ot, mode="fast", rng=random.Random(0))
        s.initialize()
        s.submit_move(0)
        self.assertEqual(s.state.player_idx, 1)
        self.assertEqual(s.player_team[1]["pokemon"].stat_stages["attack"], 2)
        self.assertEqual(s.player_team[1]["pokemon"].substitute_hp, 40)
        s2 = BattleSession.from_dict(json.loads(json.dumps(s.to_dict())))
        self.assertEqual(s2.player_team[1]["pokemon"].stat_stages["attack"], 2)
        self.assertEqual(s2.player_team[1]["pokemon"].substitute_hp, 40)

    def test_baton_pass_incoming_imposter_interaction(self):
        """Imposter fires on entry AFTER the Baton Pass transfer and overrides it."""
        user = _pk("user", hp=1000, moves=[_move("baton-pass")])
        user.stat_stages["attack"] = 2
        imposter = _pk("ditto", ability="imposter", types=["normal"],
                       moves=[_move("transform", power=0)])
        user.reserves = [ReservePokemon(imposter, 100)]
        target = _pk("gengar", ability="levitate", types=["ghost", "poison"])
        target.stat_stages["attack"] = -1
        r = _resolve(user, target, _move("baton-pass"))
        switched = r["user_party"].pokemon_at(1)
        # Imposter transformed on entry; its Transform copies the TARGET's
        # stat stages, which override the Baton Pass transfer.
        self.assertEqual(switched.transformed_into, "gengar")
        self.assertEqual(switched.stat_stages["attack"], -1)

    def test_baton_pass_sticky_web_positive_speed(self):
        """Baton Pass + Sticky Web: +2 speed becomes +1 (trap -1 applies after)."""
        user = _pk("user", hp=1000, moves=[_move("baton-pass")])
        user.stat_stages["speed"] = 2
        user.side_conditions = {"sticky-web": 1}
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("baton-pass"))
        self.assertEqual(r["user_party"].pokemon_at(1).stat_stages["speed"], 1)

    def test_baton_pass_sticky_web_negative_speed(self):
        """Baton Pass + Sticky Web: -1 speed becomes -2."""
        user = _pk("user", hp=1000, moves=[_move("baton-pass")])
        user.stat_stages["speed"] = -1
        user.side_conditions = {"sticky-web": 1}
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("baton-pass"))
        self.assertEqual(r["user_party"].pokemon_at(1).stat_stages["speed"], -2)

    def test_baton_pass_sticky_web_speed_floor(self):
        """Baton Pass + Sticky Web: -6 speed stays at the -6 floor."""
        user = _pk("user", hp=1000, moves=[_move("baton-pass")])
        user.stat_stages["speed"] = -6
        user.side_conditions = {"sticky-web": 1}
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("baton-pass"))
        self.assertEqual(r["user_party"].pokemon_at(1).stat_stages["speed"], -6)

    def test_baton_pass_spikes_no_speed_change(self):
        """Baton Pass + Spikes: stages transfer, Spikes only damages HP."""
        user = _pk("user", hp=1000, moves=[_move("baton-pass")])
        user.stat_stages["attack"] = 2
        user.side_conditions = {"spikes": 1}
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("baton-pass"))
        switched = r["user_party"].pokemon_at(1)
        self.assertEqual(switched.stat_stages["attack"], 2)
        self.assertEqual(switched.stat_stages["speed"], 0)  # Spikes does not touch speed
        self.assertLess(switched.current_hp, 400)  # Spikes damaged HP

    def test_baton_pass_sticky_web_then_imposter_speed(self):
        """Baton Pass(+2) → Sticky Web(+1) → Imposter copies target(-2) = -2."""
        user = _pk("user", hp=1000, moves=[_move("baton-pass")])
        user.stat_stages["speed"] = 2
        user.side_conditions = {"sticky-web": 1}
        imposter = _pk("ditto", ability="imposter", types=["normal"],
                       moves=[_move("transform", power=0)])
        user.reserves = [ReservePokemon(imposter, 100)]
        target = _pk("gengar", ability="levitate", types=["ghost", "poison"])
        target.stat_stages["speed"] = -2
        r = _resolve(user, target, _move("baton-pass"))
        switched = r["user_party"].pokemon_at(1)
        self.assertEqual(switched.transformed_into, "gengar")
        self.assertEqual(switched.stat_stages["speed"], -2)

    def test_baton_pass_imposter_switch_out_restores(self):
        """Imposter switched in via Baton Pass restores cleanly on switch-out."""
        user = _pk("user", hp=1000, moves=[_move("baton-pass")])
        imposter = _pk("ditto", ability="imposter", types=["normal"],
                       moves=[_move("transform", power=0)])
        imposter_obj = imposter
        user.reserves = [ReservePokemon(imposter, 100)]
        target = _pk("gengar", ability="levitate", types=["ghost", "poison"])
        user_party = party_from_pokemon(user)
        ui = [0]
        _perform_attack(user, target, _move("baton-pass"), 1000, 1000,
                        force_hit=True, force_effect=True, ignore_status_restrictions=True,
                        attacker_party=user_party, attacker_idx=ui)
        self.assertEqual(ui[0], 1)
        switched = user_party.pokemon_at(1)
        self.assertEqual(switched.transformed_into, "gengar")
        self.assertIsNotNone(switched.transform_snapshot)
        # Switch the transformed imposter out.
        _switch_active(user_party, 1, 0, active_hp=100)
        self.assertIsNone(imposter.transformed_into)
        self.assertIsNone(imposter.transform_snapshot)
        self.assertEqual(imposter.ability, "imposter")
        self.assertEqual(imposter.types, ["normal"])
        self.assertIs(imposter, imposter_obj)


class SwitchOrderInteractionTests(unittest.TestCase):
    """Sticky Web / entry-order behaviour for non-Baton-Pass switches."""

    def test_manual_switch_sticky_web_lowers_speed(self):
        """A plain manual switch still applies Sticky Web's -1 speed."""
        active = _pk("active", hp=1000)
        active.side_conditions = {"sticky-web": 1}
        replacement = _pk("replacement", hp=400)
        active.reserves = [ReservePokemon(replacement, 400)]
        party = party_from_pokemon(active)
        new_idx, _, _ = _switch_active(party, 0, 1, active_hp=1000)
        self.assertEqual(new_idx, 1)
        self.assertEqual(party.pokemon_at(1).stat_stages["speed"], -1)

    def test_shed_tail_sticky_web_passes_substitute_not_stages(self):
        """Shed Tail + Sticky Web: substitute passes, stages do not, speed -1."""
        user = _pk("user", hp=1000, moves=[_move("shed-tail")])
        user.stat_stages["attack"] = 2
        user.side_conditions = {"sticky-web": 1}
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        r = _resolve(user, _pk("target", hp=1000), _move("shed-tail"))
        switched = r["user_party"].pokemon_at(1)
        self.assertGreater(switched.substitute_hp, 0)  # substitute passed
        self.assertEqual(switched.stat_stages["speed"], -1)  # Sticky Web applied
        self.assertEqual(switched.stat_stages["attack"], 0)  # stages NOT passed


if __name__ == "__main__":
    unittest.main()

"""Offline unit tests for the switching / phazing / pivot mechanics.

These tests construct Move and Pokémon objects directly (no local PokéAPI
required) and exercise the engine's unified switch path:

  * manual switching (``execute_switch_turn`` / ``_switch_active``)
  * forced switching (Roar, Whirlwind, Dragon Tail, Circle Throw)
  * forced-switch restrictions (Suction Cups, Ingrain, Soundproof, Substitute)
  * pivot moves (U-turn, Volt Switch, Flip Turn, Parting Shot, Baton Pass)
  * entry hazards and entry abilities (Stealth Rock, Spikes, Toxic Spikes,
    Sticky Web, Intimidate)
  * turn / action ordering (a switch never grants the replacement an extra move)

Local-PokéAPI integration checks live in ``test_switch_pokeapi.py``.
"""

from __future__ import annotations

import unittest
from unittest.mock import patch

from src.battle import (
    DAMAGE_THEN_FORCE_SWITCH_MOVES,
    DAMAGE_THEN_SWITCH_USER_MOVES,
    FORCE_TARGET_SWITCH_MOVES,
    STATUS_THEN_SWITCH_USER_MOVES,
    BATON_PASS_MOVE,
    _apply_entry_hazards,
    _perform_attack,
    _switch_active,
    execute_switch_turn,
)
from src.models import BattleState, Move, PokemonBattleData, ReservePokemon, Stats
from src.party import party_from_pokemon


def make_move(
    name="test-move",
    *,
    move_type="normal",
    damage_class="status",
    power=0,
    accuracy=100,
    stat_changes=None,
    stat_change_target=None,
    ailment=None,
    ailment_chance=None,
    ailment_target=None,
):
    """Build a move fixture with the given parameters."""
    return Move(
        name=name,
        power=power,
        accuracy=accuracy,
        pp=20,
        current_pp=20,
        move_type=move_type,
        damage_class=damage_class,
        effect_chance=None,
        effect_entries=["A test effect."],
        stat_changes=stat_changes or {},
        stat_change_target=stat_change_target,
        ailment_target=ailment_target,
        ailment=ailment,
        ailment_chance=ailment_chance,
        min_hits=1,
        max_hits=1,
    )


def make_pokemon(
    name,
    *,
    types=None,
    ability="none",
    hp=1000,
    attack=100,
    defense=100,
    sp_attack=100,
    sp_defense=100,
    speed=100,
    moves=None,
    status=None,
):
    """Build a battle-ready Pokémon fixture for the test."""
    return PokemonBattleData(
        name=name,
        level=50,
        types=list(types or ["normal"]),
        ability=ability,
        stats=Stats(hp=hp, attack=attack, defense=defense, sp_attack=sp_attack, sp_defense=sp_defense, speed=speed),
        max_hp=hp,
        moves=list(moves or []),
        status=status,
    )


def attack(user, target, move, *, user_hp=1000, target_hp=1000, force_hit=True):
    """Resolve one attack and return the updated HP and battle log."""
    return _perform_attack(
        user, target, move, user_hp, target_hp,
        force_hit=force_hit, force_effect=True, ignore_status_restrictions=True,
    )


def attack_switch(user, target, move, *, user_hp=1000, target_hp=1000, force_hit=True):
    """Resolve one attack and return the (possibly switched) active members.

    Returns ``(new_user, new_target, user_hp, target_hp, logs)`` where
    ``new_user``/``new_target`` are the active members *after* any switch the
    move caused (team-index model).
    """
    user_party = party_from_pokemon(user)
    target_party = party_from_pokemon(target)
    user_idx = [0]
    target_idx = [0]
    uhp, thp, logs = _perform_attack(
        user, target, move, user_hp, target_hp,
        force_hit=force_hit, force_effect=True, ignore_status_restrictions=True,
        attacker_party=user_party, defender_party=target_party,
        attacker_idx=user_idx, defender_idx=target_idx,
    )
    return user_party.pokemon_at(user_idx[0]), target_party.pokemon_at(target_idx[0]), uhp, thp, logs


class ManualSwitchTests(unittest.TestCase):
    """A manual switch consumes the turn and lets the opponent act."""

    def test_manual_switch_replaces_active_pokemon(self):
        """Manual switch replaces the active Pokémon."""
        player = make_pokemon("player", moves=[make_move("tackle", damage_class="physical", power=40)])
        player.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        opponent = make_pokemon("opponent", moves=[make_move("tackle", damage_class="physical", power=40)])
        state = BattleState(player_hp=500, opponent_hp=500, turn_count=1, winner=None)

        player_party = party_from_pokemon(player)  # [player, replacement]
        player_idx = [0]
        logs = execute_switch_turn(state, player, opponent, 1, opponent.moves[0],
                                   player_party=player_party, player_idx=player_idx)

        self.assertEqual(player_idx[0], 1)
        self.assertEqual(player_party.pokemon_at(player_idx[0]).name, "replacement")
        self.assertTrue(any("Go!" in line for line in logs))

    def test_manual_switch_lets_opponent_attack_the_replacement(self):
        """The opponent attacks the newly switched-in Pokémon."""
        player = make_pokemon("player", moves=[make_move("tackle", damage_class="physical", power=40)])
        player.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        opponent = make_pokemon("opponent", moves=[make_move("tackle", damage_class="physical", power=40)])
        state = BattleState(player_hp=500, opponent_hp=500, turn_count=1, winner=None)

        player_party = party_from_pokemon(player)  # [player, replacement]
        player_idx = [0]
        logs = execute_switch_turn(state, player, opponent, 1, opponent.moves[0],
                                   player_party=player_party, player_idx=player_idx)

        self.assertEqual(player_party.pokemon_at(player_idx[0]).name, "replacement")
        # The opponent attacked the replacement (its HP dropped below 300).
        self.assertLess(state.player_hp, 300)
        self.assertTrue(any("used Tackle" in line for line in logs))

    def test_manual_switch_replacement_does_not_attack(self):
        """The replacement does not attack on the turn it switches in."""
        player = make_pokemon("player", moves=[make_move("tackle", damage_class="physical", power=40)])
        replacement = make_pokemon("replacement", hp=400, moves=[make_move("thunderbolt", move_type="electric", damage_class="special", power=80)])
        player.reserves = [ReservePokemon(replacement, 300)]
        opponent = make_pokemon("opponent", moves=[make_move("tackle", damage_class="physical", power=40)])
        state = BattleState(player_hp=500, opponent_hp=500, turn_count=1, winner=None)

        player_party = party_from_pokemon(player)  # [player, replacement]
        player_idx = [0]
        execute_switch_turn(state, player, opponent, 1, opponent.moves[0],
                            player_party=player_party, player_idx=player_idx)

        # The replacement's move PP is untouched — it did not act this turn.
        switched = player_party.pokemon_at(player_idx[0])
        self.assertEqual(switched.moves[0].current_pp, switched.moves[0].pp)

    def test_manual_switch_blocked_by_ingrain(self):
        """A Pokémon rooted by Ingrain cannot switch out."""
        player = make_pokemon("player", moves=[make_move("tackle", damage_class="physical", power=40)])
        player.volatile_statuses["ingrain"] = 1
        player.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        opponent = make_pokemon("opponent", moves=[make_move("tackle", damage_class="physical", power=40)])
        state = BattleState(player_hp=500, opponent_hp=500, turn_count=1, winner=None)

        player_party = party_from_pokemon(player)  # [player, replacement]
        player_idx = [0]
        logs = execute_switch_turn(state, player, opponent, 1, opponent.moves[0],
                                   player_party=player_party, player_idx=player_idx)

        self.assertEqual(player_idx[0], 0)
        self.assertEqual(player_party.pokemon_at(player_idx[0]).name, "player")
        self.assertTrue(any("Ingrain" in line for line in logs))

    def test_switch_to_fainted_reserve_fails(self):
        """A fainted reserve cannot be switched in."""
        active = make_pokemon("active")
        active.reserves = [ReservePokemon(make_pokemon("fainted", hp=400), 0)]
        party = party_from_pokemon(active)  # [active, fainted]
        new_idx, hp, logs = _switch_active(party, 0, 1, active_hp=500)
        self.assertEqual(new_idx, 0)
        self.assertEqual(party.pokemon_at(new_idx).name, "active")
        self.assertTrue(any("fainted" in line for line in logs))


class ForceSwitchMoveTests(unittest.TestCase):
    """Roar / Whirlwind / Dragon Tail / Circle Throw force the target out."""

    def test_roar_forces_target_switch(self):
        """Roar forces the target to switch out."""
        move = make_move("roar")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, _, _ = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "replacement")

    def test_whirlwind_forces_target_switch(self):
        """Whirlwind forces the target to switch out."""
        move = make_move("whirlwind")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, _, _ = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "replacement")

    def test_dragon_tail_damages_then_forces_switch(self):
        """Dragon Tail deals damage before forcing the switch."""
        move = make_move("dragon-tail", move_type="dragon", damage_class="physical", power=60)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", hp=1000)
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target_party = party_from_pokemon(target)  # [target, replacement]
        target_idx = [0]
        _, _, _ = _perform_attack(
            user, target, move, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            defender_party=target_party, defender_idx=target_idx,
        )
        self.assertEqual(target_idx[0], 1)
        self.assertEqual(target_party.pokemon_at(target_idx[0]).name, "replacement")
        # The outgoing Pokémon (now benched) took damage.
        outgoing = target_party.pokemon_at(0)
        self.assertEqual(outgoing.name, "target")
        self.assertLess(outgoing.current_hp, 1000)

    def test_circle_throw_damages_then_forces_switch(self):
        """Circle Throw deals damage before forcing the switch."""
        move = make_move("circle-throw", move_type="fighting", damage_class="physical", power=60)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", hp=1000)
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, _, _ = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "replacement")

    def test_dragon_tail_miss_does_not_switch(self):
        """A missed Dragon Tail does not force a switch."""
        move = make_move("dragon-tail", move_type="dragon", damage_class="physical", power=60, accuracy=50)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        with patch("src.effects.random.randint", return_value=100):
            _, new_target, _, _, _ = attack_switch(user, target, move, force_hit=False)
        self.assertEqual(new_target.name, "target")

    def test_circle_throw_miss_does_not_switch(self):
        """A missed Circle Throw does not force a switch."""
        move = make_move("circle-throw", move_type="fighting", damage_class="physical", power=60, accuracy=50)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        with patch("src.effects.random.randint", return_value=100):
            _, new_target, _, _, _ = attack_switch(user, target, move, force_hit=False)
        self.assertEqual(new_target.name, "target")

    def test_dragon_tail_ko_does_not_switch(self):
        """Dragon Tail does not force a switch when it knocks out the target."""
        move = make_move("dragon-tail", move_type="dragon", damage_class="physical", power=60)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", hp=1000)
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, target_hp, logs = attack_switch(user, target, move, target_hp=1)
        self.assertEqual(target_hp, 0)
        self.assertEqual(new_target.name, "target")
        self.assertFalse(any("Go!" in line for line in logs))

    def test_force_switch_with_no_reserve_fails(self):
        """A forced switch fails when the target has no conscious reserve."""
        move = make_move("roar")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.reserves = []
        _, new_target, _, _, logs = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "target")
        self.assertTrue(any("no available replacement" in line for line in logs))


class ForceSwitchRestrictionTests(unittest.TestCase):
    """Restrictions that block forced switching."""

    def test_suction_cups_blocks_forced_switch(self):
        """Suction Cups blocks Roar from forcing a switch."""
        move = make_move("roar")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", ability="suction-cups")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, _, logs = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "target")
        self.assertTrue(any("Suction Cups" in line for line in logs))

    def test_ingrain_blocks_forced_switch(self):
        """Ingrain blocks Roar from forcing a switch."""
        move = make_move("roar")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.volatile_statuses["ingrain"] = 1
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, _, logs = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "target")
        self.assertTrue(any("Ingrain" in line for line in logs))

    def test_soundproof_blocks_roar(self):
        """Soundproof blocks Roar (a sound-based move)."""
        move = make_move("roar")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", ability="soundproof")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, _, logs = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "target")
        self.assertTrue(any("Soundproof" in line for line in logs))

    def test_soundproof_does_not_block_whirlwind(self):
        """Soundproof does not block Whirlwind (a wind-based, not sound-based, move)."""
        move = make_move("whirlwind")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", ability="soundproof")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, _, _ = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "replacement")

    def test_substitute_blocks_dragon_tail_switch(self):
        """Dragon Tail's phazing effect fails against a Substitute."""
        move = make_move("dragon-tail", move_type="dragon", damage_class="physical", power=60)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", hp=1000)
        target.substitute_hp = 100
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _, new_target, _, _, logs = attack_switch(user, target, move)
        self.assertEqual(new_target.name, "target")
        self.assertFalse(any("Go!" in line for line in logs))


class PivotMoveTests(unittest.TestCase):
    """U-turn / Volt Switch / Flip Turn / Parting Shot switch the user out."""

    def test_u_turn_switches_user_out(self):
        """U-turn damages the target then switches the user out."""
        move = make_move("u-turn", move_type="bug", damage_class="physical", power=70)
        user = make_pokemon("user", moves=[move])
        user.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target = make_pokemon("target", hp=1000)
        new_user, new_target, _, target_hp, _ = attack_switch(user, target, move)
        self.assertEqual(new_user.name, "replacement")
        self.assertEqual(new_target.name, "target")
        self.assertLess(target_hp, 1000)

    def test_volt_switch_switches_user_out(self):
        """Volt Switch damages the target then switches the user out."""
        move = make_move("volt-switch", move_type="electric", damage_class="special", power=70)
        user = make_pokemon("user", moves=[move])
        user.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target = make_pokemon("target", hp=1000)
        new_user, _, _, target_hp, _ = attack_switch(user, target, move)
        self.assertEqual(new_user.name, "replacement")
        self.assertLess(target_hp, 1000)

    def test_flip_turn_switches_user_out(self):
        """Flip Turn damages the target then switches the user out."""
        move = make_move("flip-turn", move_type="water", damage_class="physical", power=60)
        user = make_pokemon("user", moves=[move])
        user.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target = make_pokemon("target", hp=1000)
        new_user, _, _, target_hp, _ = attack_switch(user, target, move)
        self.assertEqual(new_user.name, "replacement")
        self.assertLess(target_hp, 1000)

    def test_pivot_move_does_not_switch_opponent(self):
        """Pivot moves switch the user, never the opponent."""
        move = make_move("u-turn", move_type="bug", damage_class="physical", power=70)
        user = make_pokemon("user", moves=[move])
        user.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target = make_pokemon("target", hp=1000)
        target.reserves = [ReservePokemon(make_pokemon("foe-replacement", hp=400), 300)]
        new_user, new_target, _, _, _ = attack_switch(user, target, move)
        self.assertEqual(new_user.name, "replacement")
        self.assertEqual(new_target.name, "target")

    def test_pivot_move_with_no_reserve_does_not_switch(self):
        """A pivot move deals damage but does not switch without a reserve."""
        move = make_move("u-turn", move_type="bug", damage_class="physical", power=70)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", hp=1000)
        new_user, _, _, target_hp, _ = attack_switch(user, target, move)
        self.assertEqual(new_user.name, "user")
        self.assertLess(target_hp, 1000)

    def test_pivot_move_does_not_switch_when_user_fainted(self):
        """A pivot move does not switch a fainted user."""
        move = make_move("u-turn", move_type="bug", damage_class="physical", power=70)
        user = make_pokemon("user", moves=[move])
        user.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target = make_pokemon("target", hp=1000)
        # The user enters the resolution already at 0 HP (e.g. a prior KO) —
        # the switch is gated on the user still being alive.
        new_user, _, _, _, _ = attack_switch(user, target, move, user_hp=0)
        self.assertEqual(new_user.name, "user")

    def test_parting_shot_lowers_stats_and_switches_user(self):
        """Parting Shot lowers the target's stats then switches the user out."""
        move = make_move(
            "parting-shot", move_type="dark", damage_class="status", power=0,
            stat_changes={"attack": -1, "sp_attack": -1}, stat_change_target="target",
        )
        user = make_pokemon("user", moves=[move])
        user.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target = make_pokemon("target")
        new_user, _, _, _, _ = attack_switch(user, target, move)
        self.assertEqual(new_user.name, "replacement")
        self.assertEqual(target.stat_stages["attack"], -1)
        self.assertEqual(target.stat_stages["sp_attack"], -1)

    def test_baton_pass_transfers_stat_stages_and_allowed_effects(self):
        """Baton Pass transfers stat stages and allowed volatile effects."""
        move = make_move("baton-pass")
        user = make_pokemon("user", moves=[move])
        user.stat_stages["attack"] = 2
        user.volatile_statuses["leech-seed"] = 1
        user.volatile_statuses["flinch"] = 1  # NOT transferable
        user.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target = make_pokemon("target")
        new_user, _, _, _, _ = attack_switch(user, target, move)
        self.assertEqual(new_user.name, "replacement")
        self.assertEqual(new_user.stat_stages["attack"], 2)
        self.assertIn("leech-seed", new_user.volatile_statuses)
        self.assertNotIn("flinch", new_user.volatile_statuses)


class EntryEffectTests(unittest.TestCase):
    """Entry hazards and entry abilities fire when a Pokémon switches in."""

    def test_stealth_rock_damages_on_entry(self):
        """Stealth Rock damages a rock-weak Pokémon on entry."""
        active = make_pokemon("active")
        active.side_conditions["stealth-rock"] = 1
        active.reserves = [ReservePokemon(make_pokemon("replacement", types=["fire"], hp=400), 300)]
        party = party_from_pokemon(active)  # [active, replacement]
        new_idx, new_hp, logs = _switch_active(party, 0, 1, active_hp=500)
        self.assertEqual(new_hp, 200)
        self.assertTrue(any("Stealth Rock" in line for line in logs))

    def test_spikes_damages_grounded_on_entry(self):
        """Spikes damages a grounded Pokémon on entry."""
        active = make_pokemon("active")
        active.side_conditions["spikes"] = 1
        active.reserves = [ReservePokemon(make_pokemon("replacement", types=["normal"], hp=400), 300)]
        party = party_from_pokemon(active)  # [active, replacement]
        _, new_hp, logs = _switch_active(party, 0, 1, active_hp=500)
        self.assertLess(new_hp, 300)
        self.assertTrue(any("Spikes" in line for line in logs))

    def test_toxic_spikes_poisons_on_entry(self):
        """Toxic Spikes poisons a grounded, non-Poison/non-Steel Pokémon on entry."""
        active = make_pokemon("active")
        active.side_conditions["toxic-spikes"] = 1
        replacement = make_pokemon("replacement", types=["normal"], hp=400)
        active.reserves = [ReservePokemon(replacement, 300)]
        party = party_from_pokemon(active)  # [active, replacement]
        _, _, logs = _switch_active(party, 0, 1, active_hp=500)
        self.assertEqual(party.pokemon_at(1).status, "poison")
        self.assertTrue(any("poisoned" in line for line in logs))

    def test_sticky_web_lowers_speed_on_entry(self):
        """Sticky Web lowers Speed on entry."""
        active = make_pokemon("active")
        active.side_conditions["sticky-web"] = 1
        active.reserves = [ReservePokemon(make_pokemon("replacement", types=["normal"], hp=400), 300)]
        party = party_from_pokemon(active)  # [active, replacement]
        _switch_active(party, 0, 1, active_hp=500)
        self.assertEqual(party.pokemon_at(1).stat_stages["speed"], -1)

    def test_entry_hazard_ko_leaves_incoming_fainted(self):
        """If entry hazards knock out the incoming Pokémon, its HP is 0."""
        active = make_pokemon("active")
        active.side_conditions["stealth-rock"] = 1
        # A Fire-type at 1 HP is KO'd by Stealth Rock on entry.
        active.reserves = [ReservePokemon(make_pokemon("replacement", types=["fire"], hp=400), 1)]
        party = party_from_pokemon(active)  # [active, replacement]
        _, new_hp, _ = _switch_active(party, 0, 1, active_hp=500)
        self.assertEqual(new_hp, 0)

    def test_intimidate_lowers_opponent_attack_on_entry(self):
        """Intimidate lowers the opponent's Attack when switching in."""
        active = make_pokemon("active")
        replacement = make_pokemon("replacement", ability="intimidate", hp=400)
        active.reserves = [ReservePokemon(replacement, 300)]
        opponent = make_pokemon("opponent")
        party = party_from_pokemon(active)  # [active, replacement]
        _switch_active(party, 0, 1, active_hp=500, opponent=opponent)
        self.assertEqual(opponent.stat_stages["attack"], -1)


class TurnOrderTests(unittest.TestCase):
    """Switching does not grant extra actions or reset the queue."""

    def test_forced_switch_does_not_grant_replacement_an_action(self):
        """The replacement after a forced switch does not act this turn."""
        move = make_move("roar")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        replacement = make_pokemon("replacement", hp=400, moves=[make_move("tackle", damage_class="physical", power=40)])
        target.reserves = [ReservePokemon(replacement, 300)]
        _, new_target, _, _, _ = attack_switch(user, target, move)
        # The replacement never used its move (PP untouched).
        self.assertEqual(new_target.moves[0].current_pp, new_target.moves[0].pp)

    def test_switch_clears_transient_state_of_outgoing(self):
        """Switching out clears the outgoing Pokémon's stat stages and volatiles."""
        active = make_pokemon("active")
        active.stat_stages["attack"] = 2
        active.volatile_statuses["confusion"] = 2
        active.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        party = party_from_pokemon(active)  # [active, replacement]
        _switch_active(party, 0, 1, active_hp=500)
        outgoing = party.pokemon_at(0)
        self.assertEqual(outgoing.stat_stages["attack"], 0)
        self.assertEqual(outgoing.volatile_statuses, {})


if __name__ == "__main__":
    unittest.main()

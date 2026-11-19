"""
AI-GENERATED FILE: battle.py
Purpose: Core turn resolution and battle flow.
"""

from __future__ import annotations

from copy import deepcopy
from typing import List, Tuple

from src.damage import calculate_damage, stage_multiplier, type_effectiveness
from src.effects import (
    accuracy_check,
    apply_stat_changes,
    can_act,
    end_of_turn_status_damage,
    maybe_apply_ailment,
)
from src.models import BattleState, Move, PokemonBattleData


def _effective_speed(p: PokemonBattleData) -> float:
    """Calculate speed with stages and paralysis penalty."""
    speed = p.stats.speed * stage_multiplier(p.stat_stages["speed"])
    if p.status == "paralysis":
        speed *= 0.5
    return speed


def _struggle_move() -> Move:
    """Create a fallback Struggle move when no PP remains."""
    return Move(
        name="struggle",
        power=50,
        accuracy=100,
        pp=999,
        current_pp=999,
        move_type="normal",
        damage_class="physical",
        effect_chance=None,
        effect_entries=["A desperate attack used only if no PP remains. User also takes recoil."],
        stat_changes={},
        ailment=None,
        ailment_chance=None,
    )


def _transform(attacker: PokemonBattleData, defender: PokemonBattleData) -> List[str]:
    """Apply the battle-relevant parts of Transform once per battle."""
    if attacker.transformed_into:
        return [f"{attacker.name.title()} is already transformed!"]

    original_hp_stat = attacker.stats.hp
    copied_stats = deepcopy(defender.stats)
    copied_stats.hp = original_hp_stat
    attacker.stats = copied_stats
    attacker.types = list(defender.types)
    attacker.ability = defender.ability

    attacker.moves = deepcopy(defender.moves)
    for move in attacker.moves:
        move.pp = 5
        move.current_pp = 5

    attacker.transformed_into = defender.transformed_into or defender.name
    return [f"{attacker.name.title()} transformed into {attacker.transformed_into.title()}!"]


def _perform_attack(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move,
    attacker_hp: int,
    defender_hp: int,
) -> Tuple[int, int, List[str]]:
    """Execute one move from attacker to defender."""
    logs: List[str] = []

    # PP check
    chosen_move = move
    if move.name != "struggle":
        if move.current_pp <= 0:
            logs.append(f"{attacker.name.title()} tried to use {move.name}, but no PP left!")
            if all(m.current_pp <= 0 for m in attacker.moves):
                chosen_move = _struggle_move()
                logs.append(f"{attacker.name.title()} has no moves left! It used Struggle!")
            else:
                return attacker_hp, defender_hp, logs
        else:
            move.current_pp -= 1

    logs.append(f"{attacker.name.title()} used {chosen_move.name.replace('-', ' ').title()}!")

    can_move, reason = can_act(attacker)
    if not can_move:
        logs.append(reason)
        return attacker_hp, defender_hp, logs
    if reason:
        logs.append(reason)

    if not accuracy_check(chosen_move):
        logs.append("But it missed!")
        return attacker_hp, defender_hp, logs

    if chosen_move.name == "transform":
        logs.extend(_transform(attacker, defender))
        return attacker_hp, defender_hp, logs

    if chosen_move.damage_class == "status":
        stat_logs = apply_stat_changes(attacker, defender, chosen_move)
        logs.extend(stat_logs)

        ailment_log = maybe_apply_ailment(chosen_move, defender)
        if ailment_log:
            logs.append(ailment_log)

        if not stat_logs and not ailment_log:
            logs.append("But it had no noticeable effect.")
        return attacker_hp, defender_hp, logs

    damage = calculate_damage(attacker, defender, chosen_move, attacker_hp)
    defender_hp = max(0, defender_hp - damage)
    logs.append(f"It dealt {damage} damage.")

    eff = type_effectiveness(chosen_move.move_type, defender.types, defender.ability.lower())
    if eff == 0:
        logs.append("It doesn't affect the target...")
    elif eff >= 2:
        logs.append("It's super effective!")
    elif eff < 1:
        logs.append("It's not very effective...")

    # Secondary stat effects and guaranteed self-debuffs on attacking moves
    # happen only after the move hits.
    if eff > 0:
        logs.extend(apply_stat_changes(attacker, defender, chosen_move))

    ailment_log = maybe_apply_ailment(chosen_move, defender)
    if ailment_log:
        logs.append(ailment_log)

    # Struggle recoil: 1/4 inflicted damage (at least 1)
    if chosen_move.name == "struggle" and damage > 0:
        recoil = max(1, damage // 4)
        attacker_hp = max(0, attacker_hp - recoil)
        logs.append(f"{attacker.name.title()} is hit by recoil ({recoil})!")

    return attacker_hp, defender_hp, logs


def execute_turn(
    state: BattleState,
    player: PokemonBattleData,
    opponent: PokemonBattleData,
    player_move: Move,
    opponent_move: Move,
) -> List[str]:
    """Resolve one full turn according to speed order."""
    logs: List[str] = []
    player_first = _effective_speed(player) >= _effective_speed(opponent)

    if player_first:
        state.player_hp, state.opponent_hp, l1 = _perform_attack(
            player, opponent, player_move, state.player_hp, state.opponent_hp
        )
        logs.extend(l1)
        if state.opponent_hp > 0 and state.player_hp > 0:
            state.opponent_hp, state.player_hp, l2 = _perform_attack(
                opponent, player, opponent_move, state.opponent_hp, state.player_hp
            )
            logs.extend(l2)
    else:
        state.opponent_hp, state.player_hp, l1 = _perform_attack(
            opponent, player, opponent_move, state.opponent_hp, state.player_hp
        )
        logs.extend(l1)
        if state.player_hp > 0 and state.opponent_hp > 0:
            state.player_hp, state.opponent_hp, l2 = _perform_attack(
                player, opponent, player_move, state.player_hp, state.opponent_hp
            )
            logs.extend(l2)

    return logs


def apply_end_of_turn_effects(state: BattleState, player: PokemonBattleData, opponent: PokemonBattleData) -> List[str]:
    """Apply residual end-of-turn effects for both Pokémon."""
    logs: List[str] = []

    if state.player_hp > 0:
        state.player_hp, msg = end_of_turn_status_damage(player, state.player_hp, player.max_hp)
        if msg:
            logs.append(msg)

    if state.opponent_hp > 0:
        state.opponent_hp, msg = end_of_turn_status_damage(opponent, state.opponent_hp, opponent.max_hp)
        if msg:
            logs.append(msg)

    return logs


def is_battle_over(state: BattleState) -> bool:
    """Return True if either side has fainted."""
    return state.player_hp <= 0 or state.opponent_hp <= 0

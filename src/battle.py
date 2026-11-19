"""
AI-GENERATED FILE: battle.py
Purpose: Core turn resolution and battle flow.
"""

from __future__ import annotations

import random
from copy import deepcopy
from typing import List, Tuple

from src.damage import (
    _is_grounded,
    OHKO_MOVES,
    SUPPORTED_POWERLESS_DAMAGE_MOVES,
    calculate_damage,
    stage_multiplier,
    type_effectiveness,
)
from src.effects import (
    accuracy_check,
    apply_stat_changes,
    can_act,
    end_of_turn_status_damage,
    maybe_apply_ailment,
)
from src.models import BattleState, Move, PokemonBattleData


CHARGE_TURN_STAT_MOVES = {"meteor-beam", "skull-bash"}
CHARGE_TURN_STAT_CHANGES = {
    "meteor-beam": {"sp_attack": 1},
    "skull-bash": {"defense": 1},
}
LOCKED_COMBO_MOVES = {"rollout", "ice-ball"}
POWER_RAMP_MOVES = LOCKED_COMBO_MOVES | {"fury-cutter"}
SEMI_INVULNERABLE_CHARGE_MOVES = {
    "bounce": {"gust", "hurricane", "sky-uppercut", "smack-down", "thousand-arrows", "thunder", "twister"},
    "dig": {"earthquake", "magnitude"},
    "dive": {"surf", "whirlpool"},
    "fly": {"gust", "hurricane", "sky-uppercut", "smack-down", "thousand-arrows", "thunder", "twister"},
    "phantom-force": set(),
    "shadow-force": set(),
    "sky-drop": {"gust", "hurricane", "sky-uppercut", "smack-down", "thousand-arrows", "thunder", "twister"},
}
USER_HALF_HEAL_MOVES = {
    "heal-order", "milk-drink", "moonlight", "morning-sun", "recover",
    "roost", "shore-up", "slack-off", "soft-boiled", "synthesis",
}
NO_BATTLE_EFFECT_MOVES = {"celebrate", "happy-hour", "hold-hands", "splash", "teleport"}


def _custom_stat_changes(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move,
    changes: dict[str, int],
    target: str,
) -> List[str]:
    effect_move = deepcopy(move)
    effect_move.stat_changes = changes
    effect_move.stat_change_target = target
    effect_move.effect_chance = 100
    return apply_stat_changes(attacker, defender, effect_move)


def _roll_hit_count(move: Move) -> int:
    """Roll a move's hit count using the common modern 2–5-hit distribution."""
    min_hits = max(1, int(getattr(move, "min_hits", 1) or 1))
    max_hits = max(min_hits, int(getattr(move, "max_hits", min_hits) or min_hits))
    if min_hits == 2 and max_hits == 5:
        return random.choices((2, 3, 4, 5), weights=(3, 3, 1, 1), k=1)[0]
    if min_hits == max_hits:
        return min_hits
    return random.randint(min_hits, max_hits)


def _consume_electric_charge(attacker: PokemonBattleData, move: Move) -> None:
    if (
        getattr(attacker, "charged", False)
        and move.move_type == "electric"
        and move.damage_class in {"physical", "special"}
    ):
        attacker.charged = False
        attacker.charged_turns = 0


def _apply_charge_turn_stat_change(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move,
    force_effect: bool = False,
) -> List[str]:
    """Apply the guaranteed boosts that Meteor Beam and Skull Bash get while charging."""
    stat_changes = CHARGE_TURN_STAT_CHANGES.get(move.name)
    if not stat_changes:
        return []
    charge_effect = deepcopy(move)
    charge_effect.stat_changes = stat_changes
    charge_effect.stat_change_target = "user"
    charge_effect.effect_chance = 100
    return apply_stat_changes(
        attacker, defender, charge_effect, force_effect=force_effect
    )


def _effective_speed(p: PokemonBattleData) -> float:
    """Calculate speed with stages and paralysis penalty."""
    speed = p.stats.speed * stage_multiplier(p.stat_stages["speed"])
    if p.status == "paralysis":
        speed *= 0.5
    if p.battle_effects.get("tailwind", 0) > 0:
        speed *= 2
    return speed


def _share_battle_effects(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
) -> None:
    if attacker.battle_effects is defender.battle_effects:
        return
    shared = dict(defender.battle_effects)
    shared.update(attacker.battle_effects)
    attacker.battle_effects = shared
    defender.battle_effects = shared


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
    attacker.stat_stages = deepcopy(defender.stat_stages)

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
    *,
    force_hit: bool = False,
    force_effect: bool = False,
    ignore_status_restrictions: bool = False,
) -> Tuple[int, int, List[str]]:
    """Execute one move from attacker to defender."""
    _share_battle_effects(attacker, defender)
    logs: List[str] = []

    # A Pokémon must finish a charge move before the selected move can change.
    pending_charge = getattr(attacker, "charging_move", None)
    pending_combo = getattr(attacker, "consecutive_move", None)
    chosen_move = move
    releasing_charge = False
    releasing_combo = False
    releasing_bide = False
    if pending_charge:
        pending_move = next(
            (candidate for candidate in attacker.moves if candidate.name == pending_charge),
            None,
        )
        if pending_move is not None:
            chosen_move = pending_move
            releasing_charge = True
            if move.name != pending_move.name:
                logs.append(
                    f"{attacker.name.title()} must finish charging "
                    f"{pending_move.name.replace('-', ' ').title()}!"
                )
        else:
            attacker.charging_move = None
    elif pending_combo in LOCKED_COMBO_MOVES and getattr(
        attacker, "consecutive_move_count", 0
    ) > 0:
        pending_move = next(
            (candidate for candidate in attacker.moves if candidate.name == pending_combo),
            None,
        )
        if pending_move is not None:
            chosen_move = pending_move
            releasing_combo = True
            if move.name != pending_move.name:
                logs.append(
                    f"{attacker.name.title()} must continue "
                    f"{pending_move.name.replace('-', ' ').title()}!"
                )
        else:
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
    elif getattr(attacker, "bide_turns", 0) > 0:
        pending_move = next(
            (candidate for candidate in attacker.moves if candidate.name == "bide"),
            None,
        )
        if pending_move is not None:
            chosen_move = pending_move
            releasing_bide = True
            if move.name != pending_move.name:
                logs.append(f"{attacker.name.title()} must continue storing energy with Bide!")
        else:
            attacker.bide_turns = 0
            attacker.bide_damage = 0

    # PP is spent on the first charge/locked-combo turn, not on forced repeats.
    if not releasing_charge and not releasing_combo and not releasing_bide and chosen_move.name != "struggle":
        if chosen_move.current_pp <= 0:
            logs.append(
                f"{attacker.name.title()} tried to use {chosen_move.name}, but no PP left!"
            )
            if all(m.current_pp <= 0 for m in attacker.moves):
                chosen_move = _struggle_move()
                logs.append(f"{attacker.name.title()} has no moves left! It used Struggle!")
            else:
                return attacker_hp, defender_hp, logs
        else:
            chosen_move.current_pp -= 1

    if chosen_move.name not in POWER_RAMP_MOVES:
        attacker.consecutive_move = None
        attacker.consecutive_move_count = 0

    logs.append(f"{attacker.name.title()} used {chosen_move.name.replace('-', ' ').title()}!")

    can_move, reason = can_act(
        attacker,
        ignore_status_restrictions=ignore_status_restrictions,
    )
    if not can_move:
        if chosen_move.name == "fury-cutter":
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
        logs.append(reason)
        if "hurt itself in confusion" in reason:
            atk = attacker.stats.attack * stage_multiplier(attacker.stat_stages.get("attack", 0))
            defense = attacker.stats.defense * stage_multiplier(attacker.stat_stages.get("defense", 0))
            self_damage = max(
                1,
                int((((2 * attacker.level / 5 + 2) * 40 * max(1, atk) / max(1, defense)) / 50) + 2),
            )
            attacker_hp = max(0, attacker_hp - self_damage)
            logs.append(f"{attacker.name.title()} took {self_damage} confusion damage.")
        return attacker_hp, defender_hp, logs
    if reason:
        logs.append(reason)

    if attacker.volatile_statuses.get("taunt", 0) > 0 and chosen_move.damage_class == "status":
        logs.append(f"{attacker.name.title()} can't use status moves while taunted!")
        return attacker_hp, defender_hp, logs

    defender_charge = getattr(defender, "charging_move", None)
    piercing_moves = SEMI_INVULNERABLE_CHARGE_MOVES.get(defender_charge, set())
    if defender_charge and chosen_move.name not in piercing_moves:
        if chosen_move.name in POWER_RAMP_MOVES:
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
        _consume_electric_charge(attacker, chosen_move)
        logs.append(
            f"{defender.name.title()} avoided the attack while charging "
            f"{defender_charge.replace('-', ' ').title()}!"
        )
        return attacker_hp, defender_hp, logs

    if getattr(chosen_move, "is_charge_move", False) and not releasing_charge:
        attacker.charging_move = chosen_move.name
        logs.append(f"{attacker.name.title()} began charging {chosen_move.name.replace('-', ' ').title()}!")
        if chosen_move.name in CHARGE_TURN_STAT_MOVES:
            logs.extend(
                _apply_charge_turn_stat_change(
                    attacker, defender, chosen_move, force_effect=force_effect
                )
            )
        return attacker_hp, defender_hp, logs

    if chosen_move.name == "bide":
        if not releasing_bide:
            attacker.bide_turns = 2
            attacker.bide_damage = 0
            logs.append(f"{attacker.name.title()} began storing energy with Bide!")
            return attacker_hp, defender_hp, logs
        attacker.bide_turns -= 1
        if attacker.bide_turns > 0:
            logs.append(f"{attacker.name.title()} is storing energy with Bide.")
            return attacker_hp, defender_hp, logs
        if attacker.bide_damage <= 0:
            attacker.bide_damage = 0
            logs.append("But Bide failed because the user took no damage.")
            return attacker_hp, defender_hp, logs
        logs.append(f"{attacker.name.title()} unleashed the energy stored by Bide!")

    if defender.volatile_statuses.get("protected", 0) > 0 and chosen_move.damage_class != "status":
        if chosen_move.name == "bide":
            attacker.bide_turns = 0
            attacker.bide_damage = 0
        logs.append(f"{defender.name.title()} protected itself from the move!")
        return attacker_hp, defender_hp, logs

    accuracy_per_hit = getattr(chosen_move, "accuracy_per_hit", False)
    if not accuracy_per_hit and not force_hit and chosen_move.name != "bide" and not accuracy_check(
        chosen_move, attacker, defender
    ):
        if releasing_charge:
            attacker.charging_move = None
        if chosen_move.name in POWER_RAMP_MOVES:
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
        _consume_electric_charge(attacker, chosen_move)
        logs.append("But it missed!")
        return attacker_hp, defender_hp, logs

    if releasing_charge:
        attacker.charging_move = None

    if chosen_move.name == "transform":
        logs.extend(_transform(attacker, defender))
        return attacker_hp, defender_hp, logs

    if chosen_move.damage_class == "status":
        if chosen_move.name == "rest":
            if attacker_hp >= attacker.max_hp:
                logs.append("But it failed!")
                return attacker_hp, defender_hp, logs
            attacker_hp = attacker.max_hp
            attacker.status = "sleep"
            logs.append(f"{attacker.name.title()} restored its HP and fell asleep!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in USER_HALF_HEAL_MOVES:
            fraction = 0.5
            weather = attacker.battle_effects.get("weather", {})
            weather_name = weather.get("name") if isinstance(weather, dict) else None
            if chosen_move.name == "shore-up" and weather_name == "sandstorm":
                fraction = 2 / 3
            elif chosen_move.name in {"synthesis", "moonlight", "morning-sun"}:
                fraction = 2 / 3 if weather_name == "sun" else 1 / 4 if weather_name else 1 / 2
            restored = min(max(1, int(attacker.max_hp * fraction)), attacker.max_hp - attacker_hp)
            if restored <= 0:
                logs.append("But it failed because the user is already at full HP.")
            else:
                attacker_hp += restored
                logs.append(f"{attacker.name.title()} restored {restored} HP!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"heal-pulse", "floral-healing"}:
            restored = min(max(1, defender.max_hp // 2), defender.max_hp - defender_hp)
            if restored <= 0:
                logs.append("But it failed because the target is already at full HP.")
            else:
                defender_hp += restored
                logs.append(f"{defender.name.title()} restored {restored} HP!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"life-dew", "jungle-healing"}:
            restored = min(max(1, attacker.max_hp // 4), attacker.max_hp - attacker_hp)
            if restored > 0:
                attacker_hp += restored
                logs.append(f"{attacker.name.title()} restored {restored} HP!")
            if chosen_move.name == "jungle-healing" and attacker.status is not None:
                old_status = attacker.status
                attacker.status = None
                logs.append(f"{attacker.name.title()} recovered from {old_status}!")
            if restored <= 0 and not logs[1:]:
                logs.append("But it had no effect.")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "purify":
            if defender.status is not None:
                old_status = defender.status
                defender.status = None
                logs.append(f"{defender.name.title()} was cured of {old_status}.")
            restored = min(max(1, attacker.max_hp // 2), attacker.max_hp - attacker_hp)
            if restored > 0:
                attacker_hp += restored
                logs.append(f"{attacker.name.title()} restored {restored} HP!")
            if len(logs) == 1:
                logs.append("But it had no effect.")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"refresh", "aromatherapy", "heal-bell"}:
            if attacker.status in {"burn", "paralysis", "poison"} or (
                chosen_move.name != "refresh" and attacker.status is not None
            ):
                old_status = attacker.status
                attacker.status = None
                logs.append(f"{attacker.name.title()} recovered from {old_status}!")
            else:
                logs.append("But it had no effect.")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "belly-drum":
            if attacker_hp <= attacker.max_hp // 2 or attacker.stat_stages["attack"] >= 6:
                logs.append("But it failed!")
            else:
                attacker_hp -= attacker.max_hp // 2
                attacker.stat_stages["attack"] = 6
                logs.append(f"{attacker.name.title()} maximized its Attack and lost half its HP!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "stockpile":
            if attacker.stockpile_count >= 3:
                logs.append("But it failed; the user cannot stockpile any more power.")
            else:
                attacker.stockpile_count += 1
                logs.extend(_custom_stat_changes(
                    attacker,
                    defender,
                    chosen_move,
                    {"defense": 1, "sp_defense": 1},
                    "user",
                ))
                logs.append(f"{attacker.name.title()} stockpiled energy ({attacker.stockpile_count}/3).")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "swallow":
            fractions = {1: 0.25, 2: 0.5, 3: 1.0}
            fraction = fractions.get(attacker.stockpile_count)
            if fraction is None or attacker_hp >= attacker.max_hp:
                logs.append("But it failed; the user has not stockpiled any energy.")
            else:
                restored = min(
                    max(1, int(attacker.max_hp * fraction)),
                    attacker.max_hp - attacker_hp,
                )
                attacker_hp += restored
                stored = attacker.stockpile_count
                attacker.stockpile_count = 0
                for stat in ("defense", "sp_defense"):
                    attacker.stat_stages[stat] = max(-6, attacker.stat_stages[stat] - stored)
                logs.append(f"{attacker.name.title()} swallowed its stockpile and restored {restored} HP!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "acupressure":
            boostable = [
                stat for stat in ("attack", "defense", "sp_attack", "sp_defense", "speed")
                if attacker.stat_stages.get(stat, 0) < 6
            ]
            if not boostable:
                logs.append("But it failed; all of the user's stats are maximized.")
            else:
                stat = random.choice(boostable)
                logs.extend(_custom_stat_changes(
                    attacker, defender, chosen_move, {stat: 2}, "user"
                ))
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "take-heart":
            logs.extend(_custom_stat_changes(
                attacker, defender, chosen_move,
                {"sp_attack": 1, "sp_defense": 1}, "user"
            ))
            if attacker.status is not None:
                old_status = attacker.status
                attacker.status = None
                logs.append(f"{attacker.name.title()} recovered from {old_status}!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "victory-dance":
            logs.extend(_custom_stat_changes(
                attacker, defender, chosen_move,
                {"attack": 1, "defense": 1, "speed": 1}, "user"
            ))
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "shelter":
            logs.extend(_custom_stat_changes(
                attacker, defender, chosen_move, {"defense": 2}, "user"
            ))
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "haze":
            for pokemon in (attacker, defender):
                for stat in pokemon.stat_stages:
                    pokemon.stat_stages[stat] = 0
            logs.append("All stat stages were reset!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "topsy-turvy":
            for stat in defender.stat_stages:
                defender.stat_stages[stat] *= -1
            logs.append(f"{defender.name.title()}'s stat stages were inverted!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"heart-swap", "power-swap", "guard-swap"}:
            selected_stats = (
                tuple(attacker.stat_stages)
                if chosen_move.name == "heart-swap"
                else ("attack", "sp_attack")
                if chosen_move.name == "power-swap"
                else ("defense", "sp_defense")
            )
            for stat in selected_stats:
                attacker.stat_stages[stat], defender.stat_stages[stat] = (
                    defender.stat_stages.get(stat, 0),
                    attacker.stat_stages.get(stat, 0),
                )
            logs.append("The two Pokémon swapped the selected stat stages!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"power-split", "guard-split"}:
            stat_pairs = (
                ("attack", "sp_attack")
                if chosen_move.name == "power-split"
                else ("defense", "sp_defense")
            )
            for stat in stat_pairs:
                average = (getattr(attacker.stats, stat) + getattr(defender.stats, stat)) // 2
                setattr(attacker.stats, stat, average)
                setattr(defender.stats, stat, average)
            logs.append("The two Pokémon shared their selected base stats!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "power-trick":
            attacker.stats.attack, attacker.stats.defense = (
                attacker.stats.defense, attacker.stats.attack
            )
            logs.append(f"{attacker.name.title()} swapped its Attack and Defense!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {
            "protect", "detect", "baneful-bunker", "burning-bulwark",
            "kings-shield", "max-guard", "obstruct", "spiky-shield",
        }:
            attacker.volatile_statuses["protected"] = 1
            logs.append(f"{attacker.name.title()} protected itself!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "endure":
            attacker.volatile_statuses["endure"] = 1
            logs.append(f"{attacker.name.title()} braced itself to endure any attack!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "wish":
            attacker.volatile_statuses["wish"] = 2
            attacker.volatile_statuses["wish_heal"] = max(1, attacker.max_hp // 2)
            logs.append(f"{attacker.name.title()} made a wish!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"aqua-ring", "ingrain"}:
            attacker.volatile_statuses[chosen_move.name] = 1
            logs.append(f"{attacker.name.title()} planted itself firmly in place.")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "leech-seed":
            if "grass" in defender.types:
                logs.append(f"{defender.name.title()} is immune to Leech Seed.")
            elif "leech-seed" in defender.volatile_statuses:
                logs.append("But it failed; the target is already seeded.")
            else:
                defender.volatile_statuses["leech-seed"] = 1
                logs.append(f"{defender.name.title()} was seeded!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "perish-song":
            attacker.volatile_statuses["perish-song"] = 3
            defender.volatile_statuses["perish-song"] = 3
            logs.append("All affected Pokémon heard the Perish Song!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "curse":
            if "ghost" in attacker.types:
                if attacker_hp <= attacker.max_hp // 2:
                    logs.append("But it failed; the user lacks enough HP to use Curse.")
                else:
                    attacker_hp -= attacker.max_hp // 2
                    defender.volatile_statuses["curse"] = 1
                    logs.append(f"{attacker.name.title()} laid a curse on {defender.name.title()}!")
            else:
                logs.extend(_custom_stat_changes(
                    attacker, defender, chosen_move,
                    {"attack": 1, "defense": 1, "speed": -1}, "user"
                ))
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "taunt":
            defender.volatile_statuses["taunt"] = 3
            logs.append(f"{defender.name.title()} fell for the taunt!")
            return attacker_hp, defender_hp, logs

        weather_moves = {
            "rain-dance": "rain",
            "sunny-day": "sun",
            "sandstorm": "sandstorm",
            "hail": "hail",
            "snowscape": "snow",
            "chilly-reception": "snow",
        }
        if chosen_move.name in weather_moves:
            attacker.battle_effects["weather"] = {
                "name": weather_moves[chosen_move.name],
                "turns": 5,
            }
            logs.append(f"The weather changed to {weather_moves[chosen_move.name]}!")
            return attacker_hp, defender_hp, logs

        terrain_moves = {
            "electric-terrain": "electric",
            "grassy-terrain": "grassy",
            "misty-terrain": "misty",
            "psychic-terrain": "psychic",
        }
        if chosen_move.name in terrain_moves:
            attacker.battle_effects["terrain"] = {
                "name": terrain_moves[chosen_move.name],
                "turns": 5,
            }
            logs.append(f"{terrain_moves[chosen_move.name].title()} Terrain spread across the field!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"reflect", "light-screen", "aurora-veil"}:
            if chosen_move.name == "aurora-veil":
                weather = attacker.battle_effects.get("weather", {})
                if not isinstance(weather, dict) or weather.get("name") not in {"hail", "snow"}:
                    logs.append("Aurora Veil failed because it is not hailing or snowing.")
                    return attacker_hp, defender_hp, logs
            screens = attacker.battle_effects.setdefault("screens", {})
            screens[chosen_move.name] = 5
            logs.append(f"{chosen_move.name.replace('-', ' ').title()} protected the team!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"safeguard", "mist"}:
            attacker.battle_effects[chosen_move.name] = 5
            logs.append(f"{chosen_move.name.title()} protected the team!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"tailwind", "trick-room", "wonder-room", "gravity"}:
            key = chosen_move.name
            turns = 4 if key == "tailwind" else 5
            if key == "trick-room" and attacker.battle_effects.get(key, 0) > 0:
                attacker.battle_effects.pop(key, None)
                logs.append("Trick Room returned the field to normal!")
            else:
                attacker.battle_effects[key] = turns
                logs.append(f"{key.replace('-', ' ').title()} took effect!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"mud-sport", "water-sport"}:
            attacker.battle_effects[chosen_move.name] = 5
            logs.append(f"{chosen_move.name.replace('-', ' ').title()} weakened the affected move type!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"focus-energy", "laser-focus"}:
            if chosen_move.name == "focus-energy":
                attacker.volatile_statuses["critical-stage"] = min(
                    3, attacker.volatile_statuses.get("critical-stage", 0) + 2
                )
            else:
                attacker.volatile_statuses["laser-focus"] = 2
            logs.append(f"{attacker.name.title()} focused its energy for a critical hit!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"soak", "trick-or-treat", "forests-curse"} and defender.volatile_statuses.get("protected", 0) > 0:
            logs.append(f"{defender.name.title()} protected itself from the move!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"reflect-type", "soak", "trick-or-treat", "forests-curse", "camouflage"}:
            if chosen_move.name == "reflect-type":
                attacker.types = list(defender.types)
            elif chosen_move.name == "soak":
                defender.types = ["water"]
            elif chosen_move.name == "trick-or-treat" and "ghost" not in defender.types:
                defender.types.append("ghost")
            elif chosen_move.name == "forests-curse" and "grass" not in defender.types:
                defender.types.append("grass")
            elif chosen_move.name == "camouflage":
                terrain = attacker.battle_effects.get("terrain", {})
                terrain_type = {
                    "electric": "electric", "grassy": "grass",
                    "misty": "fairy", "psychic": "psychic",
                }.get(terrain.get("name") if isinstance(terrain, dict) else None, "normal")
                attacker.types = [terrain_type]
            logs.append("The Pokémon's type changed!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"skill-swap", "entrainment", "worry-seed"} and defender.volatile_statuses.get("protected", 0) > 0:
            logs.append(f"{defender.name.title()} protected itself from the move!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"role-play", "skill-swap", "entrainment", "worry-seed"}:
            if chosen_move.name == "role-play":
                attacker.ability = defender.ability
            elif chosen_move.name == "skill-swap":
                attacker.ability, defender.ability = defender.ability, attacker.ability
            elif chosen_move.name == "entrainment":
                defender.ability = attacker.ability
            else:
                defender.ability = "insomnia"
            logs.append("The Pokémon's ability changed!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "psych-up":
            attacker.stat_stages = dict(defender.stat_stages)
            logs.append(f"{attacker.name.title()} copied the target's stat stages!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "power-shift":
            attacker.stats.attack, attacker.stats.defense = (
                attacker.stats.defense, attacker.stats.attack
            )
            logs.append(f"{attacker.name.title()} swapped its Attack and Defense!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "lock-on":
            if defender.volatile_statuses.get("protected", 0) > 0:
                logs.append(f"{defender.name.title()} protected itself from the move!")
            else:
                defender.volatile_statuses["lock-on"] = 2
                logs.append(f"{attacker.name.title()} took aim at {defender.name.title()}!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name == "telekinesis":
            if defender.volatile_statuses.get("protected", 0) > 0:
                logs.append(f"{defender.name.title()} protected itself from the move!")
            else:
                defender.volatile_statuses["telekinesis"] = 3
                logs.append(f"{defender.name.title()} was lifted into the air!")
            return attacker_hp, defender_hp, logs

        if defender.volatile_statuses.get("protected", 0) > 0 and (
            chosen_move.stat_change_target == "target"
            or chosen_move.ailment_target == "target"
            or chosen_move.name in {"leech-seed", "perish-song", "curse", "taunt", "yawn"}
        ):
            logs.append(f"{defender.name.title()} protected itself from the move!")
            return attacker_hp, defender_hp, logs

        if (
            chosen_move.ailment == "paralysis"
            and chosen_move.move_type == "electric"
            and type_effectiveness(
                chosen_move.move_type,
                defender.types,
                defender.ability.lower(),
            ) == 0
        ):
            logs.append("It doesn't affect the target...")
            return attacker_hp, defender_hp, logs

        stat_logs = apply_stat_changes(
            attacker, defender, chosen_move, force_effect=force_effect
        )
        logs.extend(stat_logs)

        ailment_log = maybe_apply_ailment(
            chosen_move,
            defender,
            attacker=attacker,
            force_effect=force_effect,
        )
        if ailment_log:
            logs.append(ailment_log)

        if chosen_move.name == "charge":
            attacker.charged = True
            attacker.charged_turns = 2
            logs.append(f"{attacker.name.title()} is charged with electricity!")

        if not stat_logs and not ailment_log and chosen_move.name != "charge":
            if chosen_move.name in NO_BATTLE_EFFECT_MOVES:
                logs.append(f"{chosen_move.name.replace('-', ' ').title()} has no battle effect in this simulator.")
            else:
                logs.append(
                    f"{chosen_move.name.replace('-', ' ').title()}'s effect is not implemented yet."
                )
        return attacker_hp, defender_hp, logs

    if chosen_move.name == "spit-up" and attacker.stockpile_count <= 0:
        logs.append("But it failed; the user has not stockpiled any energy.")
        return attacker_hp, defender_hp, logs

    eff = (
        1.0 if chosen_move.name == "bide"
        else type_effectiveness(chosen_move.move_type, defender.types, defender.ability.lower())
    )
    if eff == 0:
        if chosen_move.name in POWER_RAMP_MOVES:
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
        _consume_electric_charge(attacker, chosen_move)
        logs.append("It doesn't affect the target...")
        return attacker_hp, defender_hp, logs

    if chosen_move.name in OHKO_MOVES and attacker.level < defender.level:
        logs.append("The one-hit KO move failed because its user is lower level.")
        return attacker_hp, defender_hp, logs

    if chosen_move.name in {"counter", "mirror-coat", "metal-burst"}:
        last_class = attacker.last_damage_class
        valid_class = (
            chosen_move.name == "metal-burst"
            or chosen_move.name == "counter" and last_class == "physical"
            or chosen_move.name == "mirror-coat" and last_class == "special"
        )
        if attacker.last_damage_taken <= 0 or not valid_class:
            logs.append(f"{chosen_move.name.replace('-', ' ').title()} failed because no matching hit was taken.")
            return attacker_hp, defender_hp, logs

    if (
        chosen_move.power <= 0
        and chosen_move.name not in SUPPORTED_POWERLESS_DAMAGE_MOVES
    ):
        if chosen_move.name in POWER_RAMP_MOVES:
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
        _consume_electric_charge(attacker, chosen_move)
        move_name = chosen_move.name.replace("-", " ").title()
        logs.append(f"{move_name}'s damage effect is not implemented yet.")
        return attacker_hp, defender_hp, logs

    damage_move = chosen_move
    if chosen_move.name == "present":
        roll = random.random()
        if roll >= 0.8:
            healing = max(1, defender.max_hp // 4)
            restored = min(healing, defender.max_hp - defender_hp)
            defender_hp += restored
            logs.append(
                f"Present restored {defender.name.title()}'s HP by {restored}."
                if restored > 0
                else f"Present tried to heal {defender.name.title()}, but its HP was already full."
            )
            return attacker_hp, defender_hp, logs
        damage_move = deepcopy(chosen_move)
        damage_move.power = 40 if roll < 0.4 else 80 if roll < 0.7 else 120

    requested_hits = (
        max(1, int(getattr(chosen_move, "max_hits", 1) or 1))
        if chosen_move.name == "population-bomb"
        else _roll_hit_count(chosen_move)
    )
    hits_landed = 0
    total_damage = 0
    missed_after_hits = False
    hit_ailment_logs: List[str] = []
    combo_count = 0
    power_multiplier = 1
    if chosen_move.name in POWER_RAMP_MOVES:
        previous_count = (
            getattr(attacker, "consecutive_move_count", 0)
            if getattr(attacker, "consecutive_move", None) == chosen_move.name
            else 0
        )
        combo_count = min(5, previous_count + 1)
        power_multiplier = 2 ** (combo_count - 1)
    for _ in range(requested_hits):
        if defender_hp <= 0:
            break
        if accuracy_per_hit and not force_hit and not accuracy_check(
            chosen_move, attacker, defender
        ):
            if hits_landed == 0:
                if chosen_move.name in POWER_RAMP_MOVES:
                    attacker.consecutive_move = None
                    attacker.consecutive_move_count = 0
                _consume_electric_charge(attacker, chosen_move)
                logs.append("But it missed!")
                return attacker_hp, defender_hp, logs
            missed_after_hits = True
            break
        damage = calculate_damage(
            attacker,
            defender,
            damage_move,
            attacker_hp,
            defender_current_hp=defender_hp,
            hit_number=hits_landed + 1,
            power_multiplier=power_multiplier,
        )
        damage = min(defender_hp, max(0, damage))
        if defender.volatile_statuses.get("endure", 0) > 0 and damage >= defender_hp:
            damage = max(0, defender_hp - 1)
        defender_hp -= damage
        total_damage += damage
        hits_landed += 1
        if defender_hp > 0 and getattr(chosen_move, "ailment_target", None) != "user":
            ailment_log = maybe_apply_ailment(
                chosen_move,
                defender,
                attacker=attacker,
                force_effect=force_effect,
            )
            if ailment_log:
                hit_ailment_logs.append(ailment_log)

    _consume_electric_charge(attacker, chosen_move)
    if requested_hits == 1:
        logs.append(f"It dealt {total_damage} damage.")
    else:
        logs.append(f"It hit {hits_landed} times and dealt {total_damage} damage in total.")
    if missed_after_hits:
        hit_word = "hit" if hits_landed == 1 else "hits"
        logs.append(f"It missed after {hits_landed} {hit_word}.")

    if total_damage > 0:
        defender.last_damage_taken = total_damage
        defender.last_damage_class = chosen_move.damage_class
        if defender.bide_turns > 0:
            defender.bide_damage += total_damage
    if chosen_move.name == "bide" and releasing_bide:
        attacker.bide_turns = 0
        attacker.bide_damage = 0

    if chosen_move.name in POWER_RAMP_MOVES:
        if hits_landed > 0:
            if chosen_move.name in LOCKED_COMBO_MOVES and combo_count >= 5:
                attacker.consecutive_move = None
                attacker.consecutive_move_count = 0
            else:
                attacker.consecutive_move = chosen_move.name
                attacker.consecutive_move_count = combo_count
        else:
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
    logs.extend(hit_ailment_logs)

    if eff >= 2:
        logs.append("It's super effective!")
    elif eff < 1:
        logs.append("It's not very effective...")

    # Secondary stat effects and guaranteed self-debuffs on attacking moves
    # happen only after the move hits.
    if eff > 0 and (defender_hp > 0 or chosen_move.stat_change_target == "user"):
        if not (releasing_charge and chosen_move.name in CHARGE_TURN_STAT_MOVES):
            logs.extend(
                apply_stat_changes(
                    attacker, defender, chosen_move, force_effect=force_effect
                )
            )

    if eff > 0 and (defender_hp > 0 or chosen_move.ailment_target == "user"):
        ailment_log = maybe_apply_ailment(
            chosen_move,
            defender,
            attacker=attacker,
            force_effect=force_effect,
        )
        if ailment_log:
            logs.append(ailment_log)

    # Struggle recoil: 1/4 inflicted damage (at least 1)
    if chosen_move.name == "struggle" and total_damage > 0:
        recoil = max(1, total_damage // 4)
        attacker_hp = max(0, attacker_hp - recoil)
        logs.append(f"{attacker.name.title()} is hit by recoil ({recoil})!")
    elif chosen_move.name == "final-gambit" and total_damage > 0:
        attacker_hp = 0
        logs.append(f"{attacker.name.title()} fainted after using Final Gambit!")
    elif chosen_move.name == "shadow-half" and total_damage > 0:
        recoil = max(1, attacker_hp // 2)
        attacker_hp = max(0, attacker_hp - recoil)
        logs.append(f"{attacker.name.title()} lost half its remaining HP ({recoil}).")

    if chosen_move.name in {"spit-up", "swallow"} and attacker.stockpile_count > 0:
        stored = attacker.stockpile_count
        attacker.stockpile_count = 0
        for stat in ("defense", "sp_defense"):
            attacker.stat_stages[stat] = max(-6, attacker.stat_stages[stat] - stored)
        logs.append(f"{attacker.name.title()} released its stockpiled energy.")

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
    if player_move.priority != opponent_move.priority:
        player_first = player_move.priority > opponent_move.priority
    else:
        player_first = _effective_speed(player) >= _effective_speed(opponent)
        if player.battle_effects.get("trick-room", 0) > 0:
            player_first = _effective_speed(player) <= _effective_speed(opponent)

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

    for pokemon, other, hp_key, other_hp_key in (
        (player, opponent, "player_hp", "opponent_hp"),
        (opponent, player, "opponent_hp", "player_hp"),
    ):
        hp = getattr(state, hp_key)
        other_hp = getattr(state, other_hp_key)
        volatile = pokemon.volatile_statuses

        if hp > 0 and ("aqua-ring" in volatile or "ingrain" in volatile):
            restored = min(max(1, pokemon.max_hp // 16), pokemon.max_hp - hp)
            if restored > 0:
                hp += restored
                logs.append(f"{pokemon.name.title()} restored {restored} HP from its roots.")

        if hp > 0 and "leech-seed" in volatile:
            damage = min(hp, max(1, pokemon.max_hp // 8))
            hp -= damage
            restored = min(damage, other.max_hp - other_hp)
            other_hp += restored
            logs.append(f"{pokemon.name.title()} lost {damage} HP to Leech Seed.")
            if restored:
                logs.append(f"{other.name.title()} absorbed {restored} HP.")

        if hp > 0 and "curse" in volatile:
            damage = min(hp, max(1, pokemon.max_hp // 4))
            hp -= damage
            logs.append(f"{pokemon.name.title()} was hurt by the curse ({damage}).")

        if hp > 0 and "nightmare" in volatile and pokemon.status == "sleep":
            damage = min(hp, max(1, pokemon.max_hp // 4))
            hp -= damage
            logs.append(f"{pokemon.name.title()} was hurt by a nightmare ({damage}).")

        if hp > 0 and "wish" in volatile:
            volatile["wish"] -= 1
            if volatile["wish"] <= 0:
                restored = min(volatile.pop("wish_heal", 0), pokemon.max_hp - hp)
                if restored > 0:
                    hp += restored
                    logs.append(f"{pokemon.name.title()}'s wish restored {restored} HP.")
                volatile.pop("wish", None)

        if "yawn" in volatile:
            volatile["yawn"] -= 1
            if volatile["yawn"] <= 0:
                volatile.pop("yawn", None)
                if pokemon.status is None:
                    pokemon.status = "sleep"
                    logs.append(f"{pokemon.name.title()} fell asleep after growing drowsy.")

        if "perish-song" in volatile:
            volatile["perish-song"] -= 1
            if volatile["perish-song"] <= 0:
                hp = 0
                volatile.pop("perish-song", None)
                logs.append(f"{pokemon.name.title()} fainted from Perish Song.")

        for timed_status in ("trap", "taunt", "heal-block", "lock-on", "telekinesis"):
            if volatile.get(timed_status, 0) > 0:
                volatile[timed_status] -= 1
                if volatile[timed_status] <= 0:
                    volatile.pop(timed_status, None)

        volatile.pop("protected", None)
        volatile.pop("endure", None)
        pokemon.last_damage_taken = 0
        pokemon.last_damage_class = None
        setattr(state, hp_key, hp)
        setattr(state, other_hp_key, other_hp)

    _share_battle_effects(player, opponent)
    field = player.battle_effects
    weather = field.get("weather")
    terrain = field.get("terrain")
    for pokemon, hp_key in ((player, "player_hp"), (opponent, "opponent_hp")):
        hp = getattr(state, hp_key)
        if hp <= 0:
            continue
        weather_name = weather.get("name") if isinstance(weather, dict) else None
        if weather_name == "sandstorm" and not any(
            type_name in pokemon.types for type_name in ("rock", "ground", "steel")
        ):
            damage = max(1, pokemon.max_hp // 16)
            hp = max(0, hp - damage)
            logs.append(f"{pokemon.name.title()} was buffeted by the sandstorm ({damage}).")
        elif weather_name == "hail" and "ice" not in pokemon.types:
            damage = max(1, pokemon.max_hp // 16)
            hp = max(0, hp - damage)
            logs.append(f"{pokemon.name.title()} was hurt by hail ({damage}).")
        terrain_name = terrain.get("name") if isinstance(terrain, dict) else None
        if hp > 0 and terrain_name == "grassy" and _is_grounded(pokemon):
            restored = min(max(1, pokemon.max_hp // 16), pokemon.max_hp - hp)
            if restored > 0:
                hp += restored
                logs.append(f"{pokemon.name.title()} restored {restored} HP from Grassy Terrain.")
        setattr(state, hp_key, hp)

    for key in ("weather", "terrain"):
        entry = field.get(key)
        if isinstance(entry, dict):
            entry["turns"] = int(entry.get("turns", 0)) - 1
            if entry["turns"] <= 0:
                field.pop(key, None)
                logs.append(f"The {key} effect wore off.")
    for key in (
        "tailwind", "trick-room", "wonder-room", "gravity", "mud-sport",
        "water-sport", "safeguard", "mist",
    ):
        if field.get(key, 0) > 0:
            field[key] -= 1
            if field[key] <= 0:
                field.pop(key, None)
                logs.append(f"{key.replace('-', ' ').title()} wore off.")
    screens = field.get("screens", {})
    if isinstance(screens, dict):
        for key in list(screens):
            screens[key] -= 1
            if screens[key] <= 0:
                screens.pop(key, None)
                logs.append(f"{key.replace('-', ' ').title()} wore off.")

    for pokemon in (player, opponent):
        charged_turns = getattr(pokemon, "charged_turns", 0)
        if charged_turns > 0:
            pokemon.charged_turns = charged_turns - 1
            if pokemon.charged_turns == 0:
                pokemon.charged = False
                logs.append(f"{pokemon.name.title()}'s stored Charge effect wore off.")

    return logs


def is_battle_over(state: BattleState) -> bool:
    """Return True if either side has fainted."""
    return state.player_hp <= 0 or state.opponent_hp <= 0

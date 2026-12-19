"""
Purpose: Core turn resolution and battle flow.

This module acts as both the turn-execution orchestrator and the stable public
facade for the battle engine. Cohesive subsystems live in sibling modules:

* ``src.battle_constants`` — move tags, switch reasons, and shared ``RngProxy``
* ``src.battle_transform`` — Transform / Imposter snapshot and restore
* ``src.battle_helpers`` — shared low-level battle helpers and Metronome pool
* ``src.battle_switching`` — switching, entry hazards, entry abilities, Baton Pass
* ``src.battle_status_moves`` — special status move resolution
* ``src.battle_end_of_turn`` — residual end-of-turn effects

All previously exported symbols are re-exported here so existing imports and
``patch("src.battle.random.<method>", ...)`` test hooks remain compatible.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Dict, List, Optional, Tuple

from src.battle_constants import (
    BATON_PASS_MOVE,
    BATON_PASS_TRANSFERABLE_VOLATILES,
    CHARGE_TURN_STAT_CHANGES,
    CHARGE_TURN_STAT_MOVES,
    DAMAGE_THEN_FORCE_SWITCH_MOVES,
    DAMAGE_THEN_SWITCH_USER_MOVES,
    DRAIN_HALF_MOVES,
    DRAIN_THREE_QUARTER_MOVES,
    ESCAPE_PREVENTION_MOVES,
    FORCE_TARGET_SWITCH_MOVES,
    LOCKED_COMBO_MOVES,
    METRONOME_EXCLUDED_MOVES,
    NO_BATTLE_EFFECT_MOVES,
    POWER_RAMP_MOVES,
    PROTECT_MOVES,
    PROTECT_VARIANT_KEYS,
    SEMI_INVULNERABLE_CHARGE_MOVES,
    SOUNDPROOF_BLOCKED_MOVES,
    SOUND_MOVES,
    SPREAD_MOVES,
    STATUS_THEN_SWITCH_USER_MOVES,
    SWITCH_BATON_PASS,
    SWITCH_FORCED,
    SWITCH_MANUAL,
    SWITCH_PIVOT,
    TARGETED_SELF_STATUS_MOVES,
    USER_HALF_HEAL_MOVES,
    USER_HEALING_MOVES,
    battle_random as random,
)
from src.battle_end_of_turn import apply_end_of_turn_effects
from src.battle_events import (
    BATTLE_END,
    DAMAGE,
    FAINT,
    FIELD_CHANGE,
    HEAL,
    ITEM_EFFECT,
    MOVE_FAILED,
    MOVE_HIT,
    MOVE_MISS,
    MOVE_START,
    STATUS_DAMAGE,
    STAT_CHANGE,
    STATUS_APPLY,
    SWITCH_IN,
    SWITCH_OUT,
    WEATHER_CHANGE,
    _record,
    _side_of,
)
from src.battle_helpers import (
    _apply_charge_turn_stat_change,
    _consume_berry,
    _consume_electric_charge,
    _copied_move,
    _custom_stat_changes,
    _effective_speed,
    _item_is_active,
    _move_bypasses_substitute,
    _protection_blocks,
    _roll_hit_count,
    _share_battle_effects,
    _status_move_targets_defender,
    _struggle_move,
    build_metronome_pool,
    effective_move_priority,
)
from src.battle_status_moves import (
    _perform_special_status_move as _impl_perform_special_status_move,
)
from src.battle_switching import (
    BatonPassState,
    _apply_entry_abilities,
    _apply_entry_hazards,
    _force_switch,
    _reset_on_switch_out,
    _switch_active,
    _switch_block_reason,
    _try_imposter,
    switch_member,
)
from src.battle_transform import (
    _restore_transform,
    _transform,
    _transform_target_blocked,
)
from src.damage import (
    NATURAL_GIFT_BERRIES,
    OHKO_MOVES,
    SUPPORTED_POWERLESS_DAMAGE_MOVES,
    _is_grounded,
    battle_type_effectiveness,
    calculate_damage,
    stage_multiplier,
    type_effectiveness,
)
from src.effects import (
    accuracy_check,
    apply_stat_changes,
    can_act,
    maybe_apply_ailment,
)
from src.models import (
    BattleState,
    Move,
    PokemonBattleData,
    Stats,
    title_name,
)
from src.party import PartyState, party_from_pokemon


def _perform_special_status_move(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move,
    attacker_hp: int,
    defender_hp: int,
    *,
    force_hit: bool,
    force_effect: bool,
    attacker_party: PartyState | None = None,
    defender_party: PartyState | None = None,
    attacker_idx: List[int] | None = None,
    defender_idx: List[int] | None = None,
    metronome_catalog: dict[str, Move] | None = None,
) -> Tuple[int, int, List[str]] | None:
    """Delegate special status move resolution while injecting ``_perform_attack``."""
    return _impl_perform_special_status_move(
        attacker,
        defender,
        move,
        attacker_hp,
        defender_hp,
        force_hit=force_hit,
        force_effect=force_effect,
        attacker_party=attacker_party,
        defender_party=defender_party,
        attacker_idx=attacker_idx,
        defender_idx=defender_idx,
        metronome_catalog=metronome_catalog,
        perform_attack_fn=_perform_attack,
    )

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
    skip_pp: bool = False,
    skip_reflection: bool = False,
    attacker_party: PartyState | None = None,
    defender_party: PartyState | None = None,
    attacker_idx: List[int] | None = None,
    defender_idx: List[int] | None = None,
    metronome_catalog: dict[str, Move] | None = None,
    pursuit_switching: bool = False,
) -> Tuple[int, int, List[str]]:
    """Execute one move from attacker to defender."""
    # Ensure a team context for the switch effects (Dragon Tail / U-turn). When
    # the caller passes no party (legacy direct calls / tests), build temporary
    # ones from the Pokémon's own ``reserves`` view so the same team-index
    # switch path runs everywhere.
    if attacker_party is None:
        attacker_party = party_from_pokemon(attacker)
        attacker_idx = [0]
    if defender_party is None:
        defender_party = party_from_pokemon(defender)
        defender_idx = [0]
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
    elif attacker.encore_turns > 0 and attacker.encored_move:
        pending_move = next(
            (candidate for candidate in attacker.moves if candidate.name == attacker.encored_move),
            _copied_move(attacker.last_used_move) if attacker.last_used_move is not None else None,
        )
        if pending_move is not None and pending_move.name == attacker.encored_move:
            chosen_move = pending_move
            logs.append(f"{attacker.name.title()} must repeat {chosen_move.name.replace('-', ' ').title()} due to Encore!")

    if chosen_move.name != "rage":
        attacker.volatile_statuses.pop("rage", None)

    disabled_turns = attacker.disabled_moves.get(chosen_move.name, 0)
    if disabled_turns > 0:
        logs.append(f"{chosen_move.name.replace('-', ' ').title()} is disabled!")
        return attacker_hp, defender_hp, logs
    if (
        attacker.volatile_statuses.get("torment", 0) > 0
        and attacker.last_used_move is not None
        and attacker.last_used_move.name == chosen_move.name
        and not releasing_charge
        and not releasing_combo
    ):
        logs.append(f"{attacker.name.title()} cannot use the same move twice while tormented!")
        return attacker_hp, defender_hp, logs
    if (
        defender.volatile_statuses.get("imprison", 0) > 0
        and chosen_move.name in {candidate.name for candidate in defender.moves}
    ):
        logs.append(f"{defender.name.title()}'s Imprison prevents that move!")
        return attacker_hp, defender_hp, logs

    if attacker.volatile_statuses.get("electrify", 0) > 0:
        chosen_move = deepcopy(chosen_move)
        chosen_move.move_type = "electric"
        attacker.volatile_statuses.pop("electrify", None)
        logs.append("Electrify changed the move to Electric type!")
    elif attacker.battle_effects.get("ion-deluge", 0) > 0 and chosen_move.move_type == "normal":
        chosen_move = deepcopy(chosen_move)
        chosen_move.move_type = "electric"
        logs.append("Ion Deluge changed the Normal move to Electric type!")

    # PP is spent on the first charge/locked-combo turn, not on forced repeats.
    if (
        not skip_pp
        and not releasing_charge
        and not releasing_combo
        and not releasing_bide
        and chosen_move.name != "struggle"
    ):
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
    _record(
        MOVE_START,
        actor=_side_of(attacker),
        target=_side_of(defender),
        move=chosen_move.name,
        text=f"{attacker.name.title()} used {chosen_move.name.replace('-', ' ').title()}!",
    )

    if chosen_move.name == "sleep-talk" and attacker.status != "sleep":
        logs.append("Sleep Talk failed because the user is not asleep.")
        return attacker_hp, defender_hp, logs

    if (
        chosen_move.name in SOUND_MOVES
        and attacker.volatile_statuses.get("silence", 0) > 0
    ):
        logs.append(
            f"{attacker.name.title()} can't use sound-based moves because of Throat Chop!"
        )
        return attacker_hp, defender_hp, logs

    # Soundproof makes the defender immune to sound-based moves that target it
    # (e.g. Roar, Parting Shot, Bug Buzz), but not to wind-based phazing such as
    # Whirlwind or to the user's own self-targeting sound moves.
    if (
        chosen_move.name in SOUNDPROOF_BLOCKED_MOVES
        and (defender.ability or "").lower() == "soundproof"
    ):
        logs.append(
            f"{defender.name.title()} is protected from the sound-based move by Soundproof!"
        )
        return attacker_hp, defender_hp, logs

    can_move, reason = can_act(
        attacker,
        ignore_status_restrictions=(
            ignore_status_restrictions
            or chosen_move.name == "sleep-talk" and attacker.status == "sleep"
        ),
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

    attacker.last_used_move = chosen_move
    if chosen_move.damage_class != "status" or _status_move_targets_defender(chosen_move):
        defender.last_move_received_type = chosen_move.move_type

    if attacker.volatile_statuses.get("powder", 0) > 0 and chosen_move.move_type == "fire":
        attacker.volatile_statuses.pop("powder", None)
        damage = min(attacker_hp, max(1, attacker.max_hp // 4))
        attacker_hp -= damage
        logs.append(f"Powder exploded, prevented the Fire move, and dealt {damage} damage!")
        return attacker_hp, defender_hp, logs

    if not skip_reflection and chosen_move.damage_class == "status":
        if defender.volatile_statuses.get("magic-coat", 0) > 0 and _status_move_targets_defender(chosen_move):
            defender.volatile_statuses.pop("magic-coat", None)
            logs.append(f"{defender.name.title()}'s Magic Coat reflected the move!")
            reflected = _copied_move(chosen_move)
            target_hp, user_hp, reflected_logs = _perform_attack(
                defender, attacker, reflected, defender_hp, attacker_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=defender_party, defender_party=attacker_party,
                attacker_idx=defender_idx, defender_idx=attacker_idx,
                metronome_catalog=metronome_catalog,
            )
            logs.extend(reflected_logs)
            return user_hp, target_hp, logs
        if (
            defender.volatile_statuses.get("snatch", 0) > 0
            and (
                chosen_move.stat_change_target == "user"
                or chosen_move.name in TARGETED_SELF_STATUS_MOVES
            )
        ):
            defender.volatile_statuses.pop("snatch", None)
            logs.append(f"{defender.name.title()} snatched the move!")
            stolen = _copied_move(chosen_move)
            target_hp, user_hp, stolen_logs = _perform_attack(
                defender, attacker, stolen, defender_hp, attacker_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=defender_party, defender_party=attacker_party,
                attacker_idx=defender_idx, defender_idx=attacker_idx,
                metronome_catalog=metronome_catalog,
            )
            logs.extend(stolen_logs)
            return user_hp, target_hp, logs

    if attacker.volatile_statuses.get("taunt", 0) > 0 and chosen_move.damage_class == "status":
        logs.append(f"{attacker.name.title()} can't use status moves while taunted!")
        return attacker_hp, defender_hp, logs

    defender_charge = getattr(defender, "charging_move", None)
    # Only a *semi-invulnerable* charge (Fly / Dig / Dive / Bounce / Sky Drop /
    # Phantom Force / Shadow Force) makes the defender dodge incoming moves. A
    # plain charge (Solar Beam, Sky Attack, Razor Wind, ...) leaves the defender
    # fully targetable, so non-piercing moves must still connect.
    piercing_moves = SEMI_INVULNERABLE_CHARGE_MOVES.get(defender_charge, set())
    if defender_charge in SEMI_INVULNERABLE_CHARGE_MOVES and chosen_move.name not in piercing_moves:
        if chosen_move.name in POWER_RAMP_MOVES:
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
        _consume_electric_charge(attacker, chosen_move)
        miss_text = (
            f"{defender.name.title()} avoided the attack while charging "
            f"{defender_charge.replace('-', ' ').title()}!"
        )
        logs.append(miss_text)
        _record(MOVE_MISS, actor=_side_of(attacker), move=chosen_move.name, text=miss_text)
        return attacker_hp, defender_hp, logs

    weather = attacker.battle_effects.get("weather")
    weather_name = weather.get("name") if isinstance(weather, dict) else None
    solar_instant = chosen_move.name in {"solar-beam", "solar-blade"} and weather_name == "sun"
    if getattr(chosen_move, "is_charge_move", False) and not releasing_charge and not solar_instant:
        attacker.charging_move = chosen_move.name
        charge_text = f"{attacker.name.title()} began charging {chosen_move.name.replace('-', ' ').title()}!"
        logs.append(charge_text)
        _record(MOVE_HIT, actor=_side_of(attacker), move=chosen_move.name, text=charge_text)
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

    protection_log = _protection_blocks(chosen_move, attacker, defender)
    if protection_log:
        logs.append(protection_log)
        _record(MOVE_FAILED, actor=_side_of(attacker), move=chosen_move.name, text=protection_log)
        return attacker_hp, defender_hp, logs

    if defender.volatile_statuses.get("protected", 0) > 0 and chosen_move.damage_class != "status":
        if chosen_move.name == "feint":
            # Feint pierces protection (and breaks it) rather than being blocked.
            defender.volatile_statuses.pop("protected", None)
            for protect_key in PROTECT_VARIANT_KEYS:
                defender.volatile_statuses.pop(protect_key, None)
            logs.append("Feint pierced the target's protection!")
        else:
            if chosen_move.name == "bide":
                attacker.bide_turns = 0
                attacker.bide_damage = 0
            logs.append(f"{defender.name.title()} protected itself from the move!")
            if defender.volatile_statuses.get("spiky-shield", 0) > 0 and attacker_hp > 0:
                recoil = min(attacker_hp, max(1, attacker.max_hp // 8))
                attacker_hp -= recoil
                logs.append(f"{attacker.name.title()} was hurt by Spiky Shield ({recoil})!")
            elif defender.volatile_statuses.get("kings-shield", 0) > 0:
                logs.extend(
                    _custom_stat_changes(defender, attacker, chosen_move, {"attack": -1}, "target")
                )
            elif defender.volatile_statuses.get("obstruct", 0) > 0:
                logs.extend(
                    _custom_stat_changes(defender, attacker, chosen_move, {"defense": -2}, "target")
                )
            elif defender.volatile_statuses.get("silk-trap", 0) > 0:
                logs.extend(
                    _custom_stat_changes(defender, attacker, chosen_move, {"speed": -1}, "target")
                )
            elif (
                defender.volatile_statuses.get("baneful-bunker", 0) > 0
                and attacker.status is None
                and not any(t in attacker.types for t in ("poison", "steel"))
            ):
                attacker.status = "poison"
                logs.append(f"{attacker.name.title()} was poisoned by Baneful Bunker!")
            elif (
                defender.volatile_statuses.get("burning-bulwark", 0) > 0
                and attacker.status is None
                and "fire" not in attacker.types
            ):
                attacker.status = "burn"
                logs.append(f"{attacker.name.title()} was burned by Burning Bulwark!")
            return attacker_hp, defender_hp, logs

    # Fake Out and First Impression only work on the user's first turn in battle.
    if chosen_move.name in {"fake-out", "first-impression"} and attacker.turns_active > 0:
        logs.append(f"{chosen_move.name.replace('-', ' ').title()} failed because it is not the user's first turn!")
        return attacker_hp, defender_hp, logs

    # Sucker Punch fails if the target is not using a damaging move.
    if chosen_move.name == "sucker-punch":
        target_move = getattr(defender, "selected_move", None)
        if target_move is None or target_move.damage_class == "status":
            logs.append("Sucker Punch failed because the target is not attacking!")
            return attacker_hp, defender_hp, logs

    # Upper Hand fails unless the target selected a priority damaging move.
    if chosen_move.name == "upper-hand":
        target_move = getattr(defender, "selected_move", None)
        if (
            target_move is None
            or target_move.damage_class == "status"
            or effective_move_priority(target_move, defender) <= 0
        ):
            logs.append("Upper Hand failed because the target is not using a priority move!")
            return attacker_hp, defender_hp, logs

    # Focus Punch fails if the user was hit this turn (before it finished).
    if chosen_move.name == "focus-punch" and getattr(attacker, "last_damage_taken", 0) > 0:
        logs.append(f"{attacker.name.title()} lost focus and Focus Punch failed!")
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
        attacker.last_move_failed = True
        logs.append("But it missed!")
        _record(MOVE_MISS, actor=_side_of(attacker), move=chosen_move.name, text="But it missed!")
        return attacker_hp, defender_hp, logs

    if releasing_charge:
        attacker.charging_move = None

    if chosen_move.name == "transform":
        logs.extend(_transform(attacker, defender))
        _record(MOVE_HIT, actor=_side_of(attacker), target=_side_of(defender), move="transform")
        return attacker_hp, defender_hp, logs

    if chosen_move.damage_class == "status":
        special_result = _perform_special_status_move(
            attacker, defender, chosen_move, attacker_hp, defender_hp,
            force_hit=force_hit, force_effect=force_effect,
            attacker_party=attacker_party, defender_party=defender_party,
            attacker_idx=attacker_idx, defender_idx=defender_idx,
            metronome_catalog=metronome_catalog,
        )
        if special_result is not None:
            special_attacker_hp, special_defender_hp, special_logs = special_result
            logs.extend(special_logs)
            # A status move may have switched the user/target out; re-bind.
            attacker = attacker_party.pokemon_at(attacker_idx[0])
            defender = defender_party.pokemon_at(defender_idx[0])
            return special_attacker_hp, special_defender_hp, logs

        if (
            chosen_move.name in USER_HEALING_MOVES
            and attacker.volatile_statuses.get("heal-block", 0) > 0
        ):
            logs.append(f"{attacker.name.title()} cannot heal while Heal Block is active.")
            return attacker_hp, defender_hp, logs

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
                _record(
                    HEAL,
                    target=_side_of(attacker),
                    move=chosen_move.name,
                    amount=restored,
                    hp_updates={_side_of(attacker): attacker_hp} if _side_of(attacker) else None,
                )
                logs.append(f"{attacker.name.title()} restored {restored} HP!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"heal-pulse", "floral-healing"}:
            if defender.volatile_statuses.get("heal-block", 0) > 0:
                logs.append(f"{defender.name.title()} cannot heal while Heal Block is active.")
                return attacker_hp, defender_hp, logs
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
                # Track only the boosts that actually take effect: a Stockpile
                # that hits the +6 cap does not change the stat and must not be
                # counted later when Spit Up / Swallow removes the boost.
                for stat in ("defense", "sp_defense"):
                    if attacker.stat_stages.get(stat, 0) < 6:
                        attacker.stockpile_stat_boosts[stat] = (
                            attacker.stockpile_stat_boosts.get(stat, 0) + 1
                        )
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
                attacker.stockpile_count = 0
                for stat in ("defense", "sp_defense"):
                    boost = attacker.stockpile_stat_boosts.get(stat, 0)
                    attacker.stat_stages[stat] = max(-6, attacker.stat_stages[stat] - boost)
                    attacker.stockpile_stat_boosts[stat] = 0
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

        if chosen_move.name in PROTECT_MOVES:
            attacker.volatile_statuses["protected"] = 1
            if chosen_move.name in PROTECT_VARIANT_KEYS:
                attacker.volatile_statuses[chosen_move.name] = 1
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
            _record(
                WEATHER_CHANGE,
                actor=_side_of(attacker),
                status=weather_moves[chosen_move.name],
                text=f"The weather changed to {weather_moves[chosen_move.name]}!",
            )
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
            _record(
                FIELD_CHANGE,
                actor=_side_of(attacker),
                status=terrain_moves[chosen_move.name],
                text=f"{terrain_moves[chosen_move.name].title()} Terrain spread across the field!",
            )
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
                _record(FIELD_CHANGE, actor=_side_of(attacker), status="trick-room-end",
                        text="Trick Room returned the field to normal!")
            else:
                attacker.battle_effects[key] = turns
                logs.append(f"{key.replace('-', ' ').title()} took effect!")
                _record(FIELD_CHANGE, actor=_side_of(attacker), status=key,
                        text=f"{key.replace('-', ' ').title()} took effect!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"mud-sport", "water-sport"}:
            attacker.battle_effects[chosen_move.name] = 5
            logs.append(f"{chosen_move.name.replace('-', ' ').title()} weakened the affected move type!")
            return attacker_hp, defender_hp, logs

        if chosen_move.name in {"focus-energy", "laser-focus"}:
            if chosen_move.name == "focus-energy":
                # Focus Energy raises the critical-hit stage by 2 and lasts until
                # the user switches out. Reusing it fails instead of stacking.
                if "focus-energy" in attacker.volatile_statuses:
                    logs.append("But it failed!")
                    return attacker_hp, defender_hp, logs
                attacker.volatile_statuses["focus-energy"] = 1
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

    if chosen_move.name == "fling" and not _item_is_active(attacker):
        logs.append("Fling failed because the user holds no usable item.")
        return attacker_hp, defender_hp, logs

    # Doom Desire and Future Sight do not deal damage immediately; they strike
    # the target two turns later. Store a pending strike and defer the damage.
    if chosen_move.name in {"doom-desire", "future-sight"}:
        _consume_electric_charge(attacker, chosen_move)
        pending = defender.battle_effects.get("pending-strikes", [])
        if not isinstance(pending, list):
            pending = []
        pending.append({
            "move_name": chosen_move.name,
            "move_type": chosen_move.move_type,
            "power": chosen_move.power,
            "damage_class": chosen_move.damage_class,
            "attacker_name": attacker.name,
            "turns_left": 2,
        })
        defender.battle_effects["pending-strikes"] = pending
        logs.append(
            f"{chosen_move.name.replace('-', ' ').title()} was forecast! "
            "It will strike two turns later."
        )
        return attacker_hp, defender_hp, logs

    # Thousand Arrows ignores Ground immunity (it can hit Flying/levitating
    # targets and grounds them), so treat it as always effective.
    eff = (
        1.0
        if chosen_move.name in {"bide", "thousand-arrows"}
        else battle_type_effectiveness(chosen_move.move_type, defender)
    )
    if eff == 0:
        if chosen_move.name in POWER_RAMP_MOVES:
            attacker.consecutive_move = None
            attacker.consecutive_move_count = 0
        _consume_electric_charge(attacker, chosen_move)
        attacker.last_move_failed = True
        logs.append("It doesn't affect the target...")
        _record(MOVE_FAILED, actor=_side_of(attacker), move=chosen_move.name, text="It doesn't affect the target...")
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
    body_damage = 0
    missed_after_hits = False
    hit_ailment_logs: List[str] = []
    hit_substitute_absorbed = False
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
    elif chosen_move.name == "pursuit" and pursuit_switching:
        power_multiplier = 2
    _record(MOVE_HIT, actor=_side_of(attacker), target=_side_of(defender), move=chosen_move.name)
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
                _record(MOVE_MISS, actor=_side_of(attacker), move=chosen_move.name, text="But it missed!")
                return attacker_hp, defender_hp, logs
            missed_after_hits = True
            break
        raw_damage = max(0, calculate_damage(
            attacker,
            defender,
            damage_move,
            attacker_hp,
            defender_current_hp=defender_hp,
            hit_number=hits_landed + 1,
            power_multiplier=power_multiplier,
        ))

        # Substitute absorbs the hit. Per the target generation, damage beyond
        # the substitute's remaining HP does NOT overflow onto the body for this
        # hit — only subsequent hits of a multi-hit move may strike the body.
        sub_absorbed = (
            defender.substitute_hp > 0
            and not _move_bypasses_substitute(attacker, chosen_move)
        )
        if sub_absorbed:
            absorbed = min(raw_damage, defender.substitute_hp)
            defender.substitute_hp -= absorbed
            total_damage += absorbed
            hits_landed += 1
            hit_substitute_absorbed = True
            if defender.substitute_hp <= 0:
                defender.substitute_hp = 0
                logs.append(f"{defender.name.title()}'s substitute faded!")
                _record(
                    FIELD_CHANGE,
                    actor=_side_of(defender),
                    status="substitute-broke",
                    text=f"{defender.name.title()}'s substitute faded!",
                )
            # The body took no HP damage, so record a zero-damage hit.
            _record(
                DAMAGE,
                actor=_side_of(attacker),
                target=_side_of(defender),
                move=chosen_move.name,
                amount=0,
                hp_updates={_side_of(defender): defender_hp} if _side_of(defender) else None,
            )
        else:
            damage = min(defender_hp, raw_damage)
            if defender.volatile_statuses.get("endure", 0) > 0 and damage >= defender_hp:
                damage = max(0, defender_hp - 1)
            defender_hp -= damage
            total_damage += damage
            body_damage += damage
            hits_landed += 1
            _record(
                DAMAGE,
                actor=_side_of(attacker),
                target=_side_of(defender),
                move=chosen_move.name,
                amount=damage,
                hp_updates={_side_of(defender): defender_hp} if _side_of(defender) else None,
            )
        # Secondary effects of a damaging move never apply through a Substitute.
        if not sub_absorbed and defender_hp > 0 and getattr(chosen_move, "ailment_target", None) != "user":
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
        defender.last_damage_class = chosen_move.damage_class
        if defender.bide_turns > 0:
            defender.bide_damage += total_damage
        # Counter / Mirror Coat / Metal Burst / Assurance / Avalanche / Revenge /
        # Focus Punch all read ``last_damage_taken`` to mean "the body actually
        # lost HP this turn". Damage absorbed by a Substitute must NOT count,
        # otherwise those moves would treat a Substitute-only hit as real damage.
        if body_damage > 0:
            defender.last_damage_taken = body_damage
            if defender.volatile_statuses.get("rage", 0) > 0 and defender_hp > 0:
                logs.extend(
                    _custom_stat_changes(attacker, defender, chosen_move, {"attack": 1}, "target")
                )
    if chosen_move.name == "bide" and releasing_bide:
        attacker.bide_turns = 0
        attacker.bide_damage = 0

    # Draining moves heal the user for a fraction of the damage dealt.
    if total_damage > 0 and chosen_move.name in DRAIN_HALF_MOVES | DRAIN_THREE_QUARTER_MOVES:
        if attacker.volatile_statuses.get("heal-block", 0) > 0:
            logs.append(f"{attacker.name.title()} couldn't recover HP because of Heal Block.")
        else:
            ratio = 0.75 if chosen_move.name in DRAIN_THREE_QUARTER_MOVES else 0.5
            drained = max(1, int(total_damage * ratio))
            drained = min(drained, attacker.max_hp - attacker_hp)
            if drained > 0:
                attacker_hp += drained
                _record(
                    HEAL,
                    target=_side_of(attacker),
                    move=chosen_move.name,
                    amount=drained,
                    hp_updates={_side_of(attacker): attacker_hp} if _side_of(attacker) else None,
                )
                logs.append(f"{attacker.name.title()} drained {drained} HP!")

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
    # happen only after the move hits. When a Substitute absorbed the hit, only
    # the user's own effects (e.g. Close Combat's self-debuff) still apply —
    # effects targeting the defender are blocked by the Substitute.
    if eff > 0 and not hit_substitute_absorbed:
        if not (releasing_charge and chosen_move.name in CHARGE_TURN_STAT_MOVES):
            logs.extend(
                apply_stat_changes(
                    attacker, defender, chosen_move, force_effect=force_effect
                )
            )
        ailment_log = maybe_apply_ailment(
            chosen_move,
            defender,
            attacker=attacker,
            force_effect=force_effect,
        )
        if ailment_log:
            logs.append(ailment_log)
    elif eff > 0:
        if chosen_move.stat_change_target == "user" and not (
            releasing_charge and chosen_move.name in CHARGE_TURN_STAT_MOVES
        ):
            logs.extend(
                apply_stat_changes(
                    attacker, defender, chosen_move, force_effect=force_effect
                )
            )
        if chosen_move.ailment_target == "user":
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
        attacker.stockpile_count = 0
        for stat in ("defense", "sp_defense"):
            boost = attacker.stockpile_stat_boosts.get(stat, 0)
            attacker.stat_stages[stat] = max(-6, attacker.stat_stages[stat] - boost)
            attacker.stockpile_stat_boosts[stat] = 0
        logs.append(f"{attacker.name.title()} released its stockpiled energy.")

    if chosen_move.name in {"fling", "natural-gift"} and total_damage > 0:
        flung_item = attacker.held_item
        attacker.consumed_item = attacker.held_item
        attacker.held_item = None
        if flung_item:
            logs.append(f"{attacker.name.title()} flung away its {flung_item.replace('-', ' ')}!")

    # Knock Off removes the target's held item after dealing damage (unless the
    # target holds a Z-Crystal, Mega Stone, etc., which this simulator does not
    # model — every held item is knockable-off).
    if chosen_move.name == "knock-off" and total_damage > 0 and not hit_substitute_absorbed and defender.held_item:
        knocked = defender.held_item
        defender.consumed_item = knocked
        defender.held_item = None
        logs.append(f"{defender.name.title()}'s {knocked.replace('-', ' ')} was knocked off!")

    # Smelling Salts and Wake-Up Slap cure the condition that boosted their
    # power, but only if the target still has that condition after the hit.
    if chosen_move.name == "smelling-salts" and defender.status == "paralysis" and total_damage > 0 and not hit_substitute_absorbed:
        defender.status = None
        logs.append(f"{defender.name.title()} was cured of paralysis!")
    elif chosen_move.name == "wake-up-slap" and defender.status == "sleep" and total_damage > 0 and not hit_substitute_absorbed:
        defender.status = None
        logs.append(f"{defender.name.title()} woke up!")

    # Throat Chop prevents the target from using sound-based moves for 2 turns.
    if chosen_move.name == "throat-chop" and total_damage > 0 and not hit_substitute_absorbed:
        defender.volatile_statuses["silence"] = 2
        logs.append(f"{defender.name.title()} can't use sound-based moves for two turns!")

    # Core Enforcer suppresses the target's ability if the target already acted this turn.
    if (
        chosen_move.name == "core-enforcer"
        and total_damage > 0
        and defender_hp > 0
        and not hit_substitute_absorbed
        and defender.acted_this_turn
        and defender.ability.lower() not in {"none", "unknown"}
    ):
        defender.original_ability = defender.original_ability or defender.ability
        defender.ability = "none"
        defender.volatile_statuses["ability-suppressed"] = 1
        logs.append(f"{defender.name.title()}'s ability was suppressed by Core Enforcer!")

    # Rapid Spin clears entry hazards, Leech Seed, and binding moves from the user.
    if chosen_move.name == "rapid-spin" and total_damage > 0 and attacker_hp > 0:
        for hazard in ("spikes", "toxic-spikes", "stealth-rock", "sticky-web"):
            if attacker.side_conditions.pop(hazard, None) is not None:
                logs.append(f"{attacker.name.title()} blew away {hazard.replace('-', ' ')}!")
        for binding in ("leech-seed", "trap"):
            if attacker.volatile_statuses.pop(binding, None) is not None:
                logs.append(f"{attacker.name.title()} shook off {binding.replace('-', ' ')}!")

    # Upper Hand always flinches the target when it connects.
    if chosen_move.name == "upper-hand" and total_damage > 0 and defender_hp > 0 and not hit_substitute_absorbed:
        defender.volatile_statuses["flinch"] = 1
        logs.append(f"{defender.name.title()} flinched!")

    # Rage stays active until the user selects another move or switches out.
    if chosen_move.name == "rage" and hits_landed > 0:
        attacker.volatile_statuses["rage"] = 1

    # Syrup Bomb coats the target, lowering its Speed at end of turn for 3 turns.
    if chosen_move.name == "syrup-bomb" and total_damage > 0 and defender_hp > 0 and not hit_substitute_absorbed:
        defender.volatile_statuses["syrup-bomb"] = 3
        logs.append(f"{defender.name.title()} was coated in sticky syrup!")

    # Smack Down and Thousand Arrows ground the target (removing its immunity
    # to Ground moves) until it switches out.
    if chosen_move.name in {"smack-down", "thousand-arrows"} and total_damage > 0 and not hit_substitute_absorbed:
        defender.volatile_statuses["smacked-down"] = 1
        logs.append(f"{defender.name.title()} was knocked down!")

    # Tri Attack has a 20% chance to inflict burn, paralysis, or freeze.
    if chosen_move.name == "tri-attack" and total_damage > 0 and not hit_substitute_absorbed and defender.status is None:
        if force_effect or random.randint(1, 100) <= 20:
            defender.status = random.choice(["burn", "paralysis", "freeze"])
            logs.append(f"{defender.name.title()} was {defender.status}ed by Tri Attack!")

    # Damage-then-force-switch (Dragon Tail / Circle Throw): after a successful
    # hit the target is forced out, unless it fainted or was behind a Substitute
    # (which blocks the phazing effect even if the damage broke it).
    if (
        chosen_move.name in DAMAGE_THEN_FORCE_SWITCH_MOVES
        and total_damage > 0
        and defender_hp > 0
        and not hit_substitute_absorbed
    ):
        defender_idx[0], defender_hp, switch_logs, switched = _force_switch(
            defender_party, defender_idx[0], reason=SWITCH_FORCED,
            opponent=attacker, active_hp=defender_hp
        )
        logs.extend(switch_logs)
        defender = defender_party.pokemon_at(defender_idx[0])

    # Damage-then-switch-user (U-turn / Volt Switch / Flip Turn): after a
    # successful hit the user switches out to a random conscious reserve.
    if (
        chosen_move.name in DAMAGE_THEN_SWITCH_USER_MOVES
        and total_damage > 0
        and attacker_hp > 0
    ):
        attacker_idx[0], attacker_hp, switch_logs, switched = _force_switch(
            attacker_party, attacker_idx[0], reason=SWITCH_PIVOT,
            opponent=defender, active_hp=attacker_hp
        )
        logs.extend(switch_logs)
        attacker = attacker_party.pokemon_at(attacker_idx[0])

    # A damaging move that reached this point dealt damage (or a supported
    # fixed-damage effect), so it did not "fail" for Stomping Tantrum purposes.
    attacker.last_move_failed = False
    return attacker_hp, defender_hp, logs


def execute_turn(
    state: BattleState,
    player: PokemonBattleData,
    opponent: PokemonBattleData,
    player_move: Move,
    opponent_move: Move,
    *,
    player_party: PartyState | None = None,
    opponent_party: PartyState | None = None,
    player_idx: List[int] | None = None,
    opponent_idx: List[int] | None = None,
    metronome_catalog: dict[str, Move] | None = None,
) -> List[str]:
    """Resolve one full turn according to speed order.

    ``player_party``/``opponent_party`` (with their mutable single-element index
    lists ``player_idx``/``opponent_idx``) carry the team context so a move that
    switches the user or target out updates the active index instead of
    overwriting the Pokémon object. When omitted, temporary parties are built
    from each Pokémon's ``reserves`` view.
    """
    if player_party is None:
        player_party = party_from_pokemon(player)
        player_idx = [0]
    if opponent_party is None:
        opponent_party = party_from_pokemon(opponent)
        opponent_idx = [0]

    logs: List[str] = []
    player_priority = effective_move_priority(player_move, player)
    opponent_priority = effective_move_priority(opponent_move, opponent)
    if player_priority != opponent_priority:
        player_first = player_priority > opponent_priority
    else:
        player_first = _effective_speed(player) >= _effective_speed(opponent)
        if player.battle_effects.get("trick-room", 0) > 0:
            player_first = _effective_speed(player) <= _effective_speed(opponent)

    prev_player_selected = player.selected_move
    prev_opponent_selected = opponent.selected_move
    player.selected_move = player_move
    opponent.selected_move = opponent_move
    try:
        if player_first:
            player.acted_this_turn = False
            state.player_hp, state.opponent_hp, l1 = _perform_attack(
                player, opponent, player_move, state.player_hp, state.opponent_hp,
                attacker_party=player_party, defender_party=opponent_party,
                attacker_idx=player_idx, defender_idx=opponent_idx,
                metronome_catalog=metronome_catalog,
            )
            player = player_party.pokemon_at(player_idx[0])
            opponent = opponent_party.pokemon_at(opponent_idx[0])
            player.acted_this_turn = True
            logs.extend(l1)
            if state.opponent_hp > 0 and state.player_hp > 0:
                opponent.acted_this_turn = False
                state.opponent_hp, state.player_hp, l2 = _perform_attack(
                    opponent, player, opponent_move, state.opponent_hp, state.player_hp,
                    attacker_party=opponent_party, defender_party=player_party,
                    attacker_idx=opponent_idx, defender_idx=player_idx,
                    metronome_catalog=metronome_catalog,
                )
                opponent = opponent_party.pokemon_at(opponent_idx[0])
                player = player_party.pokemon_at(player_idx[0])
                opponent.acted_this_turn = True
                logs.extend(l2)
        else:
            opponent.acted_this_turn = False
            state.opponent_hp, state.player_hp, l1 = _perform_attack(
                opponent, player, opponent_move, state.opponent_hp, state.player_hp,
                attacker_party=opponent_party, defender_party=player_party,
                attacker_idx=opponent_idx, defender_idx=player_idx,
                metronome_catalog=metronome_catalog,
            )
            opponent = opponent_party.pokemon_at(opponent_idx[0])
            player = player_party.pokemon_at(player_idx[0])
            opponent.acted_this_turn = True
            logs.extend(l1)
            if state.player_hp > 0 and state.opponent_hp > 0:
                player.acted_this_turn = False
                state.player_hp, state.opponent_hp, l2 = _perform_attack(
                    player, opponent, player_move, state.player_hp, state.opponent_hp,
                    attacker_party=player_party, defender_party=opponent_party,
                    attacker_idx=player_idx, defender_idx=opponent_idx,
                    metronome_catalog=metronome_catalog,
                )
                player = player_party.pokemon_at(player_idx[0])
                opponent = opponent_party.pokemon_at(opponent_idx[0])
                player.acted_this_turn = True
                logs.extend(l2)
    finally:
        player_party.pokemon_at(player_idx[0]).selected_move = prev_player_selected
        opponent_party.pokemon_at(opponent_idx[0]).selected_move = prev_opponent_selected

    return logs


def execute_switch_turn(
    state: BattleState,
    player: PokemonBattleData,
    opponent: PokemonBattleData,
    target_idx: int,
    opponent_move: Move,
    *,
    player_party: PartyState | None = None,
    opponent_party: PartyState | None = None,
    player_idx: List[int] | None = None,
    opponent_idx: List[int] | None = None,
    metronome_catalog: dict[str, Move] | None = None,
) -> List[str]:
    """Resolve a turn in which the player manually switches to ``target_idx``.

    A manual switch consumes the player's action for the turn: the outgoing
    Pokémon is benched (clearing its transient state) and the chosen member
    enters immediately, triggering entry hazards and entry abilities. The
    replacement does not attack this turn, but the opponent still acts and its
    move targets the newly switched-in Pokémon.

    ``target_idx`` is an index into ``player_party`` (not a ``reserves`` index).
    Unlike :func:`execute_turn`, there is no priority comparison — a manual
    switch has the highest action priority and always happens before any move.
    """
    if player_party is None:
        player_party = party_from_pokemon(player)
        player_idx = [0]
    if opponent_party is None:
        opponent_party = party_from_pokemon(opponent)
        opponent_idx = [0]

    logs: List[str] = []

    blocked = _switch_block_reason(player, reason=SWITCH_MANUAL)
    pursuit_struck = False
    if blocked:
        logs.append(f"{player.name.title()} is {blocked}!")
    else:
        if opponent_move.name == "pursuit" and state.opponent_hp > 0 and state.player_hp > 0:
            pursuit_struck = True
            opponent.acted_this_turn = False
            state.opponent_hp, state.player_hp, pursuit_logs = _perform_attack(
                opponent, player, opponent_move, state.opponent_hp, state.player_hp,
                attacker_party=opponent_party, defender_party=player_party,
                attacker_idx=opponent_idx, defender_idx=player_idx,
                metronome_catalog=metronome_catalog,
                pursuit_switching=True,
            )
            opponent = opponent_party.pokemon_at(opponent_idx[0])
            player = player_party.pokemon_at(player_idx[0])
            opponent.acted_this_turn = True
            logs.extend(pursuit_logs)
        if state.player_hp > 0:
            player_idx[0], state.player_hp, switch_logs = _switch_active(
                player_party, player_idx[0], target_idx, reason=SWITCH_MANUAL,
                opponent=opponent, active_hp=state.player_hp,
            )
            player = player_party.pokemon_at(player_idx[0])
            logs.extend(switch_logs)

    if not pursuit_struck and state.opponent_hp > 0 and state.player_hp > 0:
        opponent.acted_this_turn = False
        state.opponent_hp, state.player_hp, attack_logs = _perform_attack(
            opponent, player, opponent_move, state.opponent_hp, state.player_hp,
            attacker_party=opponent_party, defender_party=player_party,
            attacker_idx=opponent_idx, defender_idx=player_idx,
            metronome_catalog=metronome_catalog,
        )
        opponent = opponent_party.pokemon_at(opponent_idx[0])
        player = player_party.pokemon_at(player_idx[0])
        opponent.acted_this_turn = True
        logs.extend(attack_logs)

    return logs


def is_battle_over(state: BattleState) -> bool:
    """Return True if either side has fainted."""
    return state.player_hp <= 0 or state.opponent_hp <= 0

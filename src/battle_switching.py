"""Switching, entry hazards, entry abilities, and Baton Pass state transfer."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from src.battle_constants import (
    SWITCH_FORCED,
    SWITCH_MANUAL,
    battle_random as random,
)
from src.battle_events import (
    DAMAGE,
    STAT_CHANGE,
    STATUS_APPLY,
    SWITCH_IN,
    SWITCH_OUT,
    _record,
    _side_of,
    active_recorder,
)
from src.battle_helpers import _custom_stat_changes
from src.battle_transform import (
    _restore_transform,
    _transform,
    _transform_target_blocked,
)
from src.damage import _is_grounded, type_effectiveness
from src.models import Move, PokemonBattleData, title_name
from src.party import PartyState


def _apply_entry_hazards(pokemon: PokemonBattleData, current_hp: int) -> Tuple[int, List[str]]:
    """Apply stored side conditions when a replacement enters battle."""
    logs: List[str] = []
    conditions = pokemon.side_conditions
    spikes = int(conditions.get("spikes", 0) or 0)
    if spikes and _is_grounded(pokemon):
        fraction = {1: 1 / 8, 2: 1 / 6, 3: 1 / 4}[min(3, spikes)]
        damage = min(current_hp, max(1, int(pokemon.max_hp * fraction)))
        current_hp -= damage
        _record(
            DAMAGE,
            actor=_side_of(pokemon),
            target=_side_of(pokemon),
            amount=damage,
            hp_updates={_side_of(pokemon): current_hp} if _side_of(pokemon) else None,
        )
        logs.append(f"{pokemon.name.title()} took {damage} damage from Spikes.")

    if current_hp > 0 and conditions.get("stealth-rock"):
        effectiveness = type_effectiveness("rock", pokemon.types)
        damage = min(current_hp, max(1, int(pokemon.max_hp / 8 * effectiveness)))
        current_hp -= damage
        _record(
            DAMAGE,
            actor=_side_of(pokemon),
            target=_side_of(pokemon),
            amount=damage,
            hp_updates={_side_of(pokemon): current_hp} if _side_of(pokemon) else None,
        )
        logs.append(f"{pokemon.name.title()} took {damage} damage from Stealth Rock.")

    if current_hp > 0 and conditions.get("sticky-web") and _is_grounded(pokemon):
        old = pokemon.stat_stages["speed"]
        pokemon.stat_stages["speed"] = max(-6, old - 1)
        _record(STAT_CHANGE, actor=_side_of(pokemon), target=_side_of(pokemon), stat="speed", delta=-1)
        logs.append(f"{pokemon.name.title()}'s Speed fell upon entering Sticky Web.")

    toxic_spikes = int(conditions.get("toxic-spikes", 0) or 0)
    if current_hp > 0 and toxic_spikes and _is_grounded(pokemon):
        if "poison" in pokemon.types:
            conditions.pop("toxic-spikes", None)
            logs.append(f"{pokemon.name.title()} absorbed the Toxic Spikes.")
        elif not any(type_name in pokemon.types for type_name in ("poison", "steel")) and pokemon.status is None:
            pokemon.status = "poison"
            _record(STATUS_APPLY, actor=_side_of(pokemon), target=_side_of(pokemon), status="poison")
            logs.append(f"{pokemon.name.title()} was poisoned by Toxic Spikes.")
    return current_hp, logs


def _reset_on_switch_out(pokemon: PokemonBattleData) -> None:
    """Clear battle-transient state when a Pokémon is benched.

    If the Pokémon transformed (Transform / Imposter), its copied species data
    is reverted to the original snapshot first. Reverting only restores the
    copied attributes — current HP (tracked outside this object), permanent
    status, held item and any damage taken are preserved, and a fainted Pokémon
    is not revived. Stat stages return to zero and volatile statuses are
    removed, matching the core games. Persistent state — species, base stats,
    ability, permanent status condition, moves/PP and held item — is preserved
    so the benched Pokémon is clean when it later returns.
    """
    _restore_transform(pokemon)
    pokemon.stat_stages = {key: 0 for key in pokemon.stat_stages}
    pokemon.volatile_statuses = {}
    pokemon.substitute_hp = 0
    pokemon.stockpile_count = 0
    pokemon.stockpile_stat_boosts = {}
    pokemon.charging_move = None
    pokemon.charged = False
    pokemon.charged_turns = 0
    pokemon.consecutive_move = None
    pokemon.consecutive_move_count = 0
    pokemon.bide_turns = 0
    pokemon.bide_damage = 0
    pokemon.last_damage_taken = 0
    pokemon.last_damage_class = None
    pokemon.encored_move = None
    pokemon.encore_turns = 0
    pokemon.disabled_moves = {}
    pokemon.original_ability = None
    pokemon.last_move_received_type = None
    pokemon.selected_move = None
    pokemon.last_used_move = None
    pokemon.acted_this_turn = False
    pokemon.last_move_failed = False
    pokemon.stat_lowered_this_turn = False
    pokemon.turns_active = 0


def _try_imposter(ditto: PokemonBattleData, opponent: PokemonBattleData | None) -> List[str]:
    """Attempt an Imposter auto-transform when ``ditto`` enters battle.

    Imposter only fires on entry. It stays in the original form (silently) if
    there is no opponent, the opponent is disguised by Illusion, or any of the
    regular Transform restrictions apply. Because the ability is evaluated fresh
    each time the Pokémon switches in, re-entry triggers it again.
    """
    if opponent is None:
        return []
    if getattr(opponent, "illusion_disguise", None):
        return []
    if _transform_target_blocked(opponent):
        return []
    return _transform(ditto, opponent)


def _apply_entry_abilities(
    incoming: PokemonBattleData,
    opponent: PokemonBattleData,
) -> List[str]:
    """Trigger the incoming Pokémon's entry ability (called after it switches in).

    Only abilities with an immediate on-entry effect are handled. Intimidate and
    Imposter are the representative cases; additional entry abilities can be
    added here. The hook is kept separate so the switch path stays readable and
    extensible.
    """
    logs: List[str] = []
    ability = (incoming.ability or "").lower()
    if ability == "intimidate":
        logs.extend(
            _custom_stat_changes(
                incoming,
                opponent,
                Move(
                    name="intimidate", power=0, accuracy=100, pp=10, current_pp=10,
                    move_type="normal", damage_class="status", effect_chance=100,
                ),
                {"attack": -1},
                "target",
            )
        )
    elif ability == "imposter":
        logs.extend(_try_imposter(incoming, opponent))
    return logs


@dataclass
class BatonPassState:
    """State Baton Pass transfers to the incoming member on a switch.

    Carried by ``switch_member`` (via ``_force_switch`` / ``_switch_active``) so
    it is applied *after* switch-out cleanup but *before* entry hazards and entry
    abilities — matching the target generation's switch-in ordering. Each field
    is an independent copy, never shared mutable state with the outgoing member.
    """

    stat_stages: Dict[str, int]
    substitute_hp: int
    volatiles: Dict[str, int]


def switch_member(
    party: PartyState,
    active_idx: int,
    target_idx: int,
    *,
    reason: str = SWITCH_MANUAL,
    opponent: PokemonBattleData | None = None,
    active_hp: int | None = None,
    side: str | None = None,
    baton_pass: Optional[BatonPassState] = None,
) -> Tuple[int, int, List[str]]:
    """Switch the active member of ``party`` to ``target_idx`` (team-index model).

    This is the single low-level switch primitive. It **never overwrites another
    Pokémon object's fields** — it only updates the party's persistent
    ``current_hp`` and returns the new active index. The outgoing member keeps
    its identity (and its HP is preserved, never healed); the incoming member is
    the very object already stored in the party, so its PP, status, stat stages
    and special state are untouched.

    Responsibilities (in order): validate the target → persist the outgoing
    member's HP → switch-out cleanup (including Transform restore) → apply any
    ``baton_pass`` state → entry hazards → entry ability → write the final HP
    back → emit SWITCH_OUT / SWITCH_IN events → refresh the engine-compat
    ``reserves`` view.

    Returns ``(new_idx, new_hp, logs)``.
    """
    if not (0 <= target_idx < len(party)):
        raise ValueError(f"invalid team index: {target_idx}")
    if target_idx == active_idx:
        raise ValueError("cannot switch to the active Pokémon")

    old_pokemon = party.pokemon_at(active_idx)
    new_pokemon = party.pokemon_at(target_idx)
    if new_pokemon.current_hp <= 0:
        raise ValueError("the chosen Pokémon has fainted")

    if side is None:
        side = _side_of(old_pokemon) or "player"

    # Persist the outgoing member's HP (it is benched, never healed).
    if active_hp is None:
        active_hp = old_pokemon.current_hp
    old_pokemon.current_hp = int(active_hp)

    # The replacement inherits the side's entry hazards and shared field
    # effects (weather / terrain / screens), exactly like the engine's path.
    new_pokemon.side_conditions = old_pokemon.side_conditions
    new_pokemon.battle_effects = old_pokemon.battle_effects

    _record(SWITCH_OUT, actor=side, text=f"Come back, {title_name(old_pokemon)}!")
    _reset_on_switch_out(old_pokemon)

    # Apply Baton Pass state after switch-out cleanup and BEFORE entry hazards /
    # entry abilities, matching the target generation's switch-in ordering.
    if baton_pass is not None:
        new_pokemon.stat_stages = dict(baton_pass.stat_stages)
        new_pokemon.substitute_hp = baton_pass.substitute_hp
        new_pokemon.volatile_statuses.update(baton_pass.volatiles)

    new_hp = new_pokemon.current_hp
    recorder = active_recorder()
    if recorder is not None:
        recorder.remap(**{side: new_pokemon})
    _record(SWITCH_IN, actor=side, text=f"Go! {title_name(new_pokemon)}!",
            hp_updates={side: new_hp})

    logs = [
        f"Come back, {title_name(old_pokemon)}!",
        f"Go! {title_name(new_pokemon)}!",
    ]

    new_hp, hazard_logs = _apply_entry_hazards(new_pokemon, new_hp)
    logs.extend(hazard_logs)
    logs.extend(_apply_entry_abilities(new_pokemon, opponent))

    # Persist post-hazard HP and refresh the engine-compat reserves view.
    new_pokemon.current_hp = int(new_hp)
    party.rebuild_reserves()

    return target_idx, new_hp, logs


def _switch_block_reason(pokemon: PokemonBattleData, *, reason: str) -> str | None:
    """Return a human-readable reason the Pokémon cannot switch, or None.

    Trapping (Mean Look / Block / etc.) and Fairy Lock prevent every kind of
    switch. Suction Cups only blocks being forced out (phazing), while Ingrain
    roots the Pokémon in place and blocks both forced and voluntary switches.
    """
    if pokemon.volatile_statuses.get("escape-prevention", 0) > 0:
        return "trapped and cannot switch"
    if pokemon.volatile_statuses.get("fairy-lock", 0) > 0:
        return "prevented from switching by Fairy Lock"
    if reason == SWITCH_FORCED and (pokemon.ability or "").lower() == "suction-cups":
        return "anchored by Suction Cups"
    if pokemon.volatile_statuses.get("ingrain", 0) > 0:
        return "rooted by Ingrain"
    return None


def _switch_active(
    party: PartyState,
    active_idx: int,
    target_idx: int,
    *,
    reason: str = SWITCH_MANUAL,
    opponent: PokemonBattleData | None = None,
    active_hp: int | None = None,
    baton_pass: Optional[BatonPassState] = None,
) -> Tuple[int, int, List[str]]:
    """Switch the active member of ``party`` to ``target_idx`` (team-index model).

    Returns ``(new_idx, new_hp, logs)``. This no longer overwrites any Pokémon
    object's fields — it delegates to :func:`switch_member`. An out-of-range or
    fainted target returns a failure log (and the unchanged index/HP) instead of
    raising, matching the engine's historical behaviour.
    """
    if not (0 <= target_idx < len(party)):
        if active_hp is None:
            active_hp = party.hp_at(active_idx)
        return active_idx, active_hp, ["But there is no Pokémon available to switch in."]
    if party.hp_at(target_idx) <= 0:
        if active_hp is None:
            active_hp = party.hp_at(active_idx)
        return active_idx, active_hp, ["But the selected reserve Pokémon has fainted."]
    return switch_member(
        party, active_idx, target_idx, reason=reason, opponent=opponent,
        active_hp=active_hp, baton_pass=baton_pass,
    )


def _force_switch(
    party: PartyState,
    active_idx: int,
    *,
    reason: str = SWITCH_FORCED,
    opponent: PokemonBattleData | None = None,
    active_hp: int | None = None,
    baton_pass: Optional[BatonPassState] = None,
) -> Tuple[int, int, List[str], bool]:
    """Force the active member of ``party`` out and switch in a random conscious reserve.

    Returns ``(new_idx, new_hp, logs, switched)``; ``switched`` is False when the
    switch is blocked (trapping, Suction Cups, Ingrain) or no reserve is
    available, so callers can distinguish a successful switch from a failed one.
    """
    pokemon = party.pokemon_at(active_idx)
    if active_hp is None:
        active_hp = pokemon.current_hp
    blocked = _switch_block_reason(pokemon, reason=reason)
    if blocked:
        return active_idx, active_hp, [f"{pokemon.name.title()} is {blocked}!"], False
    candidates = party.alive_indices(exclude=active_idx)
    if not candidates:
        return active_idx, active_hp, ["But it failed because there is no available replacement."], False
    new_idx, new_hp, logs = switch_member(
        party, active_idx, random.choice(candidates), reason=reason,
        opponent=opponent, active_hp=active_hp, baton_pass=baton_pass,
    )
    return new_idx, new_hp, logs, True

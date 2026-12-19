"""Shared low-level helpers used across battle engine modules."""

from __future__ import annotations

from copy import deepcopy
from typing import List, Tuple

from src.battle_constants import (
    CHARGE_TURN_STAT_CHANGES,
    METRONOME_EXCLUDED_MOVES,
    SOUND_MOVES,
    SPREAD_MOVES,
    STATUS_TARGETING_DEFENDER_MOVES,
    battle_random as random,
)
from src.battle_events import (
    ITEM_EFFECT,
    _record,
    _side_of,
)
from src.damage import (
    NATURAL_GIFT_BERRIES,
    _is_grounded,
    stage_multiplier,
)
from src.effects import apply_stat_changes
from src.models import Move, PokemonBattleData


def _item_is_active(pokemon: PokemonBattleData) -> bool:
    """Return True when the Pokémon's held item is currently usable (no Embargo/Magic Room)."""
    return bool(
        pokemon.held_item
        and pokemon.volatile_statuses.get("embargo", 0) <= 0
        and pokemon.battle_effects.get("magic-room", 0) <= 0
    )


def _consume_berry(pokemon: PokemonBattleData, current_hp: int) -> Tuple[int, List[str], bool]:
    """Apply the battle-relevant effect of a consumed berry."""
    berry = (pokemon.held_item or "").lower()
    if berry not in NATURAL_GIFT_BERRIES:
        return current_hp, [], False

    logs: List[str] = []
    pokemon.consumed_item = pokemon.held_item
    pokemon.held_item = None
    healing = 10 if berry == "oran-berry" else pokemon.max_hp // 4 if berry == "sitrus-berry" else 0
    if healing > 0:
        restored = min(healing, pokemon.max_hp - current_hp)
        current_hp += restored
        logs.append(f"{pokemon.name.title()} restored {restored} HP from its berry.")

    cures = {
        "cheri-berry": {"paralysis"},
        "chesto-berry": {"sleep"},
        "pecha-berry": {"poison"},
        "rawst-berry": {"burn"},
        "aspear-berry": {"freeze"},
        "lum-berry": {"burn", "poison", "paralysis", "sleep", "freeze"},
    }
    if pokemon.status in cures.get(berry, set()):
        old_status = pokemon.status
        pokemon.status = None
        logs.append(f"{pokemon.name.title()} recovered from {old_status} with its berry.")
    if berry == "persim-berry" and "confusion" in pokemon.volatile_statuses:
        pokemon.volatile_statuses.pop("confusion", None)
        logs.append(f"{pokemon.name.title()} snapped out of confusion with its berry.")
    if not logs:
        logs.append(f"{pokemon.name.title()} ate its {berry.replace('-', ' ')}.")
    _record(
        ITEM_EFFECT,
        actor=_side_of(pokemon),
        status=berry,
        amount=healing or None,
        text=logs[0],
    )
    return current_hp, logs, True


def _copied_move(source: Move | None) -> Move | None:
    """Return a deep copy of a move with full PP and its charge flag cleared."""
    if source is None:
        return None
    copied = deepcopy(source)
    copied.current_pp = copied.pp
    copied.is_charge_move = False
    return copied


def _status_move_targets_defender(move: Move) -> bool:
    """Return True when a status move's effect applies to the defender."""
    return (
        move.stat_change_target == "target"
        or move.ailment_target == "target"
        or move.name in STATUS_TARGETING_DEFENDER_MOVES
    )


def _move_bypasses_substitute(attacker: PokemonBattleData, move: Move) -> bool:
    """Return True when a move ignores the target's Substitute.

    Per Generation 6+ rules, sound-based moves (including sound status moves
    such as Screech or Sing) and moves used by a Pokémon with the Infiltrator
    ability hit straight through a Substitute. This applies to both damaging and
    status moves.
    """
    if getattr(attacker, "ability", "").lower() == "infiltrator":
        return True
    if move.name in SOUND_MOVES:
        return True
    return False


def effective_move_priority(move: Move, attacker: PokemonBattleData | None = None) -> int:
    """Return a move's effective priority, accounting for terrain bonuses."""
    priority = int(getattr(move, "priority", 0) or 0)
    if attacker is not None and move.name == "grassy-glide":
        terrain = attacker.battle_effects.get("terrain")
        terrain_name = terrain.get("name") if isinstance(terrain, dict) else None
        if terrain_name == "grassy" and _is_grounded(attacker):
            priority += 1
    return priority


def _protection_blocks(
    move: Move,
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
) -> str | None:
    """Return the blocking message if a protection effect stops ``move``, else None."""
    if defender.volatile_statuses.get("quick-guard", 0) > 0 and effective_move_priority(move, attacker) > 0:
        return "Quick Guard blocked the priority move!"
    if defender.volatile_statuses.get("wide-guard", 0) > 0 and move.name in SPREAD_MOVES:
        return "Wide Guard blocked the spread move!"
    if move.damage_class == "status" and _status_move_targets_defender(move):
        if defender.volatile_statuses.get("crafty-shield", 0) > 0:
            return "Crafty Shield blocked the status move!"
        if defender.substitute_hp > 0 and not _move_bypasses_substitute(attacker, move):
            return f"{defender.name.title()}'s substitute blocked the status effect!"
    if move.damage_class != "status" and defender.volatile_statuses.get("mat-block", 0) > 0:
        return "Mat Block blocked the damaging move!"
    return None


def _custom_stat_changes(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move,
    changes: dict[str, int],
    target: str,
) -> List[str]:
    """Apply an explicit stat-change dict through the standard stat-change path."""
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
    """Clear the Charge boost when an Electric damaging move is used."""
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
    """Unify the two Pokémon's ``battle_effects`` dicts so field state is shared."""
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


def build_metronome_pool(
    known_moves: List[Move],
    move_catalog: dict[str, Move] | None = None,
) -> List[Move]:
    """Return the moves Metronome may randomly call.

    A move is eligible when it is present in ``move_catalog`` (or, by default,
    the supplied ``move_catalog``), is not in
    :data:`METRONOME_EXCLUDED_MOVES`, and is not already among the user's
    ``known_moves`` — the moves it carries into battle. The returned objects are
    the catalog's own ``Move`` instances; the caller deep-copies the one it
    picks, so the catalog is never mutated. When no catalog is supplied the pool
    is empty and Metronome fails gracefully rather than fabricating move data.
    """
    catalog = move_catalog
    if not catalog:
        return []
    known_names = {move.name for move in known_moves}
    return [
        move
        for name, move in catalog.items()
        if name not in METRONOME_EXCLUDED_MOVES and name not in known_names
    ]

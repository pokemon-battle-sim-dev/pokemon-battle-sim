"""Transform and Imposter snapshot/restore mechanics."""

from __future__ import annotations

from copy import deepcopy
from typing import List

from src.models import PokemonBattleData, TransformSnapshot


def _transform_target_blocked(target: PokemonBattleData | None) -> str | None:
    """Return why Transform/Imposter cannot copy ``target``, or None if allowed.

    Transform cannot be used against a non-existent opponent, one that has
    already transformed, one hiding behind a Substitute, or one that is
    currently Dynamaxed / Gigantamaxed (the Generation VIII+ rule). A Boss is
    otherwise a valid target — its boss-only attributes are simply never copied,
    so being a Boss alone must not block the transform.
    """
    if target is None:
        return "there is no opponent to transform into"
    if target.transformed_into:
        return "the target has already transformed"
    if getattr(target, "substitute_hp", 0) > 0:
        return "the target is protected by a substitute"
    if getattr(target, "dynamax", False) or getattr(target, "gigantamax", False):
        return "the target is Dynamaxed and cannot be copied"
    return None


def _transform(attacker: PokemonBattleData, defender: PokemonBattleData) -> List[str]:
    """Copy the battle-relevant attributes of ``defender`` onto ``attacker``.

    The user keeps its own species identity (``name`` / ``nickname``), level,
    current and maximum HP, held item and permanent status. It copies the
    target's types, ability, base stats, weight, current stat stages and moves
    (each with 5 PP), and the target's battle stats except the HP stat. The
    originals are snapshotted into ``transform_snapshot`` and restored on switch
    out, so the Pokémon's base data is never permanently mutated.
    """
    if attacker.transformed_into:
        return [f"{attacker.name.title()} is already transformed!"]

    blocked = _transform_target_blocked(defender)
    if blocked:
        return [f"{attacker.name.title()}'s Transform failed: {blocked}!"]

    attacker.transform_snapshot = TransformSnapshot(
        types=list(attacker.types),
        ability=attacker.ability,
        stats=deepcopy(attacker.stats),
        base_stats=deepcopy(attacker.base_stats),
        weight=attacker.weight,
        moves=deepcopy(attacker.moves),
        stat_stages=deepcopy(attacker.stat_stages),
    )

    own_hp_stat = attacker.stats.hp
    copied_stats = deepcopy(defender.stats)
    copied_stats.hp = own_hp_stat
    attacker.stats = copied_stats
    attacker.types = list(defender.types)
    attacker.ability = defender.ability
    attacker.base_stats = deepcopy(defender.base_stats)
    attacker.weight = defender.weight
    attacker.stat_stages = deepcopy(defender.stat_stages)

    attacker.moves = deepcopy(defender.moves)
    for move in attacker.moves:
        move.pp = 5
        move.current_pp = 5

    attacker.transformed_into = defender.transformed_into or defender.name
    return [f"{attacker.name.title()} transformed into {attacker.transformed_into.title()}!"]


def _restore_transform(pokemon: PokemonBattleData) -> None:
    """Revert a transformed Pokémon to its pre-Transform form, if any.

    Only the copied attributes (types, ability, stats, base stats, weight, moves
    and stat stages) are reverted. HP, level, held item, permanent status and
    any damage taken are deliberately left untouched, so reverting never heals
    or revives the Pokémon.
    """
    pokemon.transformed_into = None
    snapshot = pokemon.transform_snapshot
    if snapshot is None:
        return
    pokemon.types = list(snapshot.types)
    pokemon.ability = snapshot.ability
    pokemon.stats = deepcopy(snapshot.stats)
    pokemon.base_stats = deepcopy(snapshot.base_stats)
    pokemon.weight = snapshot.weight
    pokemon.moves = deepcopy(snapshot.moves)
    pokemon.stat_stages = deepcopy(snapshot.stat_stages)
    pokemon.transform_snapshot = None

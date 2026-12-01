"""
AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
Purpose: Core turn resolution and battle flow.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from src.rng import RngProxy

random = RngProxy()

from src.damage import (
    _is_grounded,
    NATURAL_GIFT_BERRIES,
    OHKO_MOVES,
    SUPPORTED_POWERLESS_DAMAGE_MOVES,
    battle_type_effectiveness,
    calculate_damage,
    stage_multiplier,
    type_effectiveness,
)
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
    active_recorder,
)
from src.effects import (
    accuracy_check,
    apply_stat_changes,
    can_act,
    end_of_turn_status_damage,
    maybe_apply_ailment,
)
from src.models import (
    BattleState,
    Move,
    PokemonBattleData,
    Stats,
    TransformSnapshot,
    title_name,
)
from src.party import PartyState, party_from_pokemon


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
USER_HEALING_MOVES = USER_HALF_HEAL_MOVES | {
    "rest", "life-dew", "jungle-healing", "lunar-blessing", "swallow",
}
SPREAD_MOVES = {
    "blizzard", "dazzling-gleam", "discharge", "earthquake", "heat-wave",
    "icy-wind", "muddy-water", "razor-leaf", "rock-slide", "snarl", "surf",
}
ESCAPE_PREVENTION_MOVES = {"block", "mean-look", "shadow-hold", "spider-web"}
# Draining moves heal the user for a fraction of the damage they inflict.
# Most drain half; a few drain three-quarters. bouncy-bubble and parabolic-charge
# also heal half of the damage dealt (bouncy-bubble heals half per target in
# doubles, but in singles it is equivalent to a half-drain).
DRAIN_HALF_MOVES = {
    "absorb", "bouncy-bubble", "drain-punch", "dream-eater", "giga-drain",
    "horn-leech", "leech-life", "mega-drain", "parabolic-charge",
}
DRAIN_THREE_QUARTER_MOVES = {"draining-kiss", "oblivion-wing"}
TARGETED_SELF_STATUS_MOVES = USER_HEALING_MOVES | {
    "acupressure", "aqua-ring", "belly-drum", "charge", "conversion",
    "curse", "endure", "focus-energy", "ingrain", "laser-focus", "magnet-rise",
    "power-shift", "power-trick", "protect", "stockpile", "substitute",
}

# Sound-based moves. A Pokémon affected by Throat Chop's "silence" effect
# cannot use any of these until the effect wears off.
SOUND_MOVES = {
    "boomburst", "bug-buzz", "chatter", "clanging-scales", "clangorous-soul",
    "clangorous-soulblaze", "confide", "disarming-voice", "echoed-voice",
    "eerie-spell", "grass-whistle", "growl", "heal-bell", "howl",
    "hyper-voice", "metal-sound", "noble-roar", "overdrive", "parting-shot",
    "perish-song", "relic-song", "roar", "round", "screech", "sing",
    "snarl", "snore", "sparkling-aria", "supersonic", "uproar",
}

# Sound-based moves that target the defender (and are therefore blocked by the
# Soundproof ability). Self-/team-targeting sound moves such as Howl, Heal Bell
# and Clangorous Soul are excluded because Soundproof only grants immunity to
# sound moves that hit the Pokémon with the ability.
SOUNDPROOF_BLOCKED_MOVES = SOUND_MOVES - {
    "clangorous-soul", "clangorous-soulblaze", "heal-bell", "howl",
}

# ---------------------------------------------------------------------------
# Switching / phazing
# ---------------------------------------------------------------------------
# PokéAPI's ``meta.category`` cannot fully express switch behaviour: Dragon Tail
# and Circle Throw are classified "damage" yet force the target out after the
# hit, and U-turn / Volt Switch / Flip Turn are "damage" yet switch the user.
# This name-keyed mapping is the single source of truth for switch effects; the
# move's power/accuracy/priority still come from the local PokéAPI data.
FORCE_TARGET_SWITCH_MOVES = {"roar", "whirlwind"}
DAMAGE_THEN_FORCE_SWITCH_MOVES = {"dragon-tail", "circle-throw"}
DAMAGE_THEN_SWITCH_USER_MOVES = {"u-turn", "volt-switch", "flip-turn"}
STATUS_THEN_SWITCH_USER_MOVES = {"parting-shot"}
BATON_PASS_MOVE = "baton-pass"

# Reasons a Pokémon leaves the field, used by the unified switch path.
SWITCH_MANUAL = "manual"
SWITCH_FORCED = "forced"
SWITCH_PIVOT = "pivot"
SWITCH_BATON_PASS = "baton-pass"

# Volatile conditions Baton Pass carries over to the replacement (stat stages
# are always passed). Permanent status (burn/poison/etc.) is intentionally
# excluded. See Bulbapedia "Baton Pass" for the transferable set.
BATON_PASS_TRANSFERABLE_VOLATILES = {
    "aqua-ring", "confusion", "critical-stage", "curse", "embargo",
    "escape-prevention", "focus-energy", "heal-block", "ingrain",
    "leech-seed", "lock-on", "magnet-rise", "perish-song", "power-trick",
    "substitute", "taunt", "telekinesis", "torment",
}

# ---------------------------------------------------------------------------
# Metronome
# ---------------------------------------------------------------------------
# Moves Metronome may never call, per the local PokéAPI effect text. This is a
# name-keyed set (English slugs); "moves the user already knows are not
# eligible" is enforced separately by filtering against the user's moveset.
METRONOME_EXCLUDED_MOVES = {
    "assist", "chatter", "copycat", "counter", "covet", "destiny-bond",
    "detect", "endure", "feint", "focus-punch", "follow-me", "helping-hand",
    "me-first", "metronome", "mimic", "mirror-coat", "mirror-move", "protect",
    "quick-guard", "sketch", "sleep-talk", "snatch", "struggle", "switcheroo",
    "thief", "trick", "wide-guard",
}

# Injectable full move catalog (move name -> Move) used to build Metronome's
# random pool. The UI layer sets this from the local PokéAPI when a battle
# starts; tests inject a small fixed catalog. When unset, Metronome fails
# gracefully instead of fabricating move data.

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
        or move.name in {
            "bestow", "block", "conversion-2", "corrosive-gas", "curse", "disable",
            "electrify", "embargo", "encore", "foresight", "gastro-acid", "heal-block",
            "leech-seed", "magic-powder", "mean-look", "miracle-eye", "octolock",
            "odor-sleuth", "pain-split", "perish-song", "powder", "psycho-shift", "quash",
            "shadow-down", "shadow-hold", "shadow-mist", "shadow-panic", "simple-beam",
            "soak", "spider-web", "spite", "switcheroo", "taunt", "torment", "trick",
            "yawn",
        }
    )


def _protection_blocks(
    move: Move,
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
) -> str | None:
    """Return the blocking message if a protection effect stops ``move``, else None."""
    if defender.volatile_statuses.get("quick-guard", 0) > 0 and move.priority > 0:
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
    """Resolve status moves that need state beyond ordinary stats and ailments."""
    # Ensure a team context for switch effects. When the caller does not pass a
    # party (legacy direct calls / tests), build a temporary one from the
    # Pokémon's own ``reserves`` view so the same team-index switch path runs.
    if attacker_party is None:
        attacker_party = party_from_pokemon(attacker)
        attacker_idx = [0]
    if defender_party is None:
        defender_party = party_from_pokemon(defender)
        defender_idx = [0]
    name = move.name
    logs: List[str] = []

    if name in {"after-you", "quash"}:
        key = "act-next" if name == "after-you" else "act-last"
        defender.volatile_statuses[key] = 1
        logs.append(
            f"{defender.name.title()} will act {'next' if name == 'after-you' else 'last'} this turn."
        )
    elif name == "ally-switch":
        logs.append("Ally Switch requires an active ally, so it failed in a single battle.")
    elif name in {"block", "mean-look", "shadow-hold", "spider-web"}:
        defender.volatile_statuses["escape-prevention"] = 1
        logs.append(f"{defender.name.title()} can no longer escape or switch out!")
    elif name == "conversion":
        candidates = [candidate.move_type for candidate in attacker.moves if candidate.name != name]
        if not candidates:
            logs.append("Conversion failed because the user has no move type to copy.")
        else:
            attacker.types = [random.choice(candidates)]
            logs.append(f"{attacker.name.title()} became {attacker.types[0]} type!")
    elif name == "conversion-2":
        if not defender.last_move_received_type and not attacker.last_move_received_type:
            logs.append("Conversion 2 failed because no opposing move was recorded.")
        else:
            attacking_type = attacker.last_move_received_type or defender.last_move_received_type
            all_types = (
                "normal", "fire", "water", "electric", "grass", "ice", "fighting",
                "poison", "ground", "flying", "psychic", "bug", "rock", "ghost",
                "dragon", "dark", "steel", "fairy",
            )
            candidates = [
                candidate for candidate in all_types
                if type_effectiveness(attacking_type, [candidate]) < 1
            ]
            if not candidates:
                logs.append("Conversion 2 could not find a resistant type.")
            else:
                attacker.types = [random.choice(candidates)]
                logs.append(f"{attacker.name.title()} became resistant with {attacker.types[0]} type!")
    elif name in {"copycat", "mirror-move"}:
        copied = _copied_move(defender.last_used_move)
        if copied is None or copied.name == name:
            logs.append(f"{name.replace('-', ' ').title()} failed because the target has no usable last move.")
        else:
            logs.append(f"{attacker.name.title()} copied {copied.name.replace('-', ' ').title()}!")
            return _perform_attack(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
    elif name == "assist":
        candidates = [
            candidate
            for idx in attacker_party.alive_indices(exclude=attacker_idx[0])
            for candidate in attacker_party.pokemon_at(idx).moves
            if candidate.name != "assist"
        ]
        if not candidates:
            logs.append("Assist failed because no conscious ally knows a usable move.")
        else:
            copied = _copied_move(random.choice(candidates))
            logs.append(f"Assist called {copied.name.replace('-', ' ').title()}!")
            return _perform_attack(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
    elif name == "metronome":
        # Metronome calls a random move from the full generation move pool,
        # excluding the banned moves and any move the user already knows. The
        # pool is built from the locally-injected PokéAPI catalog; with no
        # catalog injected the move fails gracefully rather than fabricating.
        pool = build_metronome_pool(attacker.moves, move_catalog=metronome_catalog)
        if not pool:
            logs.append("Metronome failed because no move is available to call.")
        else:
            copied = _copied_move(random.choice(pool))
            new_hp, new_defender_hp, called_logs = _perform_attack(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
            return new_hp, new_defender_hp, [
                f"Metronome called {copied.name.replace('-', ' ').title()}!"
            ] + called_logs
    elif name == "sleep-talk":
        # Sleep Talk calls one of the user's own other moves at random; it must
        # never call the defender's moves or another uncallable move.
        excluded = {"assist", "copycat", "instruct", "me-first", "metronome",
                    "mirror-move", "nature-power", "sketch", "sleep-talk", "snatch"}
        candidates = [
            candidate for candidate in attacker.moves
            if candidate.name not in excluded
        ]
        if not candidates:
            logs.append("Sleep Talk failed because no move is available to call.")
        else:
            copied = _copied_move(random.choice(candidates))
            new_hp, new_defender_hp, called_logs = _perform_attack(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
            return new_hp, new_defender_hp, [
                f"Sleep Talk called {copied.name.replace('-', ' ').title()}!"
            ] + called_logs
    elif name == "nature-power":
        terrain = attacker.battle_effects.get("terrain", {})
        terrain_name = terrain.get("name") if isinstance(terrain, dict) else None
        called_name, called_type, power = {
            "electric": ("thunderbolt", "electric", 90),
            "grassy": ("energy-ball", "grass", 90),
            "misty": ("moonblast", "fairy", 95),
            "psychic": ("psychic", "psychic", 90),
        }.get(terrain_name, ("tri-attack", "normal", 80))
        called = Move(
            name=called_name, power=power, accuracy=100, pp=20, current_pp=20,
            move_type=called_type, damage_class="special", effect_chance=None,
        )
        logs.append(f"Nature Power became {called_name.replace('-', ' ').title()}!")
        return _perform_attack(
            attacker, defender, called, attacker_hp, defender_hp,
            force_hit=force_hit, force_effect=force_effect,
            ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
            attacker_party=attacker_party, defender_party=defender_party,
            attacker_idx=attacker_idx, defender_idx=defender_idx,
            metronome_catalog=metronome_catalog,
        )
    elif name == "me-first":
        copied = _copied_move(defender.selected_move)
        if copied is None or copied.damage_class == "status":
            logs.append("Me First failed because the target did not select a damaging move.")
        else:
            copied.power = max(1, int((copied.power or 0) * 1.5))
            logs.append(f"{attacker.name.title()} used {copied.name.replace('-', ' ').title()} before the target!")
            return _perform_attack(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
    elif name == "instruct":
        copied = _copied_move(defender.last_used_move)
        if copied is None or copied.name == "instruct":
            logs.append("Instruct failed because the target has no repeatable move.")
        else:
            logs.append(f"{defender.name.title()} repeated {copied.name.replace('-', ' ').title()}!")
            target_hp, user_hp, repeated_logs = _perform_attack(
                defender, attacker, copied, defender_hp, attacker_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=defender_party, defender_party=attacker_party,
                attacker_idx=defender_idx, defender_idx=attacker_idx,
                metronome_catalog=metronome_catalog,
            )
            return user_hp, target_hp, logs + repeated_logs
    elif name in {"mimic", "sketch"}:
        copied = _copied_move(defender.last_used_move)
        if copied is None or copied.name in {"mimic", "sketch"}:
            logs.append(f"{name.title()} failed because there is no move to copy.")
        else:
            replaced = False
            new_moves = []
            for candidate in attacker.moves:
                if candidate.name == name and not replaced:
                    new_moves.append(copied)
                    replaced = True
                else:
                    new_moves.append(candidate)
            if not replaced:
                new_moves.append(copied)
            attacker.moves = new_moves
            attacker.last_used_move = copied
            logs.append(f"{attacker.name.title()} learned {copied.name.replace('-', ' ').title()} with {name.title()}!")
    elif name == "disable":
        if defender.last_used_move is None:
            logs.append("Disable failed because the target has not used a move.")
        else:
            defender.disabled_moves[defender.last_used_move.name] = 4
            logs.append(f"{defender.name.title()}'s {defender.last_used_move.name.replace('-', ' ').title()} was disabled!")
    elif name == "encore":
        if defender.last_used_move is None:
            logs.append("Encore failed because the target has not used a move.")
        else:
            defender.encored_move = defender.last_used_move.name
            defender.encore_turns = 3
            logs.append(f"{defender.name.title()} was forced to repeat {defender.encored_move.replace('-', ' ').title()}!")
    elif name == "spite":
        if defender.last_used_move is None:
            logs.append("Spite failed because the target has not used a move.")
        else:
            lost = min(4, defender.last_used_move.current_pp)
            defender.last_used_move.current_pp -= lost
            for candidate in defender.moves:
                if candidate.name == defender.last_used_move.name:
                    candidate.current_pp = defender.last_used_move.current_pp
            logs.append(f"The target's last move lost {lost} PP!")
    elif name == "torment":
        defender.volatile_statuses["torment"] = 1
        logs.append(f"{defender.name.title()} was tormented!")
    elif name == "imprison":
        attacker.volatile_statuses["imprison"] = 1
        logs.append(f"{attacker.name.title()} sealed the opponent's matching moves!")
    elif name in {"bestow", "trick", "switcheroo"}:
        if name == "bestow":
            if not attacker.held_item or defender.held_item:
                logs.append("Bestow failed because the item cannot be transferred.")
            else:
                defender.held_item, attacker.held_item = attacker.held_item, None
                logs.append(f"{defender.name.title()} received {defender.held_item.replace('-', ' ')}!")
        else:
            if not attacker.held_item and not defender.held_item:
                logs.append(f"{name.title()} failed because neither Pokémon holds an item.")
            else:
                attacker.held_item, defender.held_item = defender.held_item, attacker.held_item
                logs.append("The Pokémon swapped their held items!")
    elif name == "corrosive-gas":
        if not defender.held_item:
            logs.append("Corrosive Gas failed because the target holds no item.")
        else:
            item = defender.held_item
            defender.consumed_item = item
            defender.held_item = None
            logs.append(f"{defender.name.title()} lost its {item.replace('-', ' ')} to Corrosive Gas!")
    elif name == "recycle":
        if attacker.held_item or not attacker.consumed_item:
            logs.append("Recycle failed because there is no consumed item to recover.")
        else:
            attacker.held_item = attacker.consumed_item
            attacker.consumed_item = None
            logs.append(f"{attacker.name.title()} recycled its {attacker.held_item.replace('-', ' ')}!")
    elif name == "embargo":
        defender.volatile_statuses["embargo"] = 5
        logs.append(f"{defender.name.title()} cannot use its held item for five turns!")
    elif name == "magic-room":
        attacker.battle_effects["magic-room"] = 5
        logs.append("Held items lost their effects in Magic Room!")
    elif name == "teatime":
        attacker_hp, berry_logs, _ = _consume_berry(attacker, attacker_hp)
        logs.extend(berry_logs)
        defender_hp, berry_logs, _ = _consume_berry(defender, defender_hp)
        logs.extend(berry_logs)
        if not logs:
            logs.append("Teatime had no berries to serve.")
    elif name in {"foresight", "odor-sleuth", "miracle-eye"}:
        key = "miracle-eye" if name == "miracle-eye" else "identified"
        defender.volatile_statuses[key] = 1
        logs.append(f"{defender.name.title()} was identified and its evasion is ignored!")
    elif name == "gastro-acid":
        if defender.ability.lower() in {"none", "unknown"}:
            logs.append("Gastro Acid failed because the target has no suppressible ability.")
        else:
            defender.original_ability = defender.original_ability or defender.ability
            defender.ability = "none"
            defender.volatile_statuses["ability-suppressed"] = 1
            logs.append(f"{defender.name.title()}'s ability was suppressed!")
    elif name in {"simple-beam", "doodle"}:
        if name == "simple-beam":
            defender.original_ability = defender.original_ability or defender.ability
            defender.ability = "simple"
            logs.append(f"{defender.name.title()}'s ability became Simple!")
        else:
            attacker.ability = defender.ability
            logs.append(f"{attacker.name.title()} copied the target's ability with Doodle!")
    elif name == "magic-powder":
        defender.types = ["psychic"]
        logs.append(f"{defender.name.title()} became Psychic type!")
    elif name == "psycho-shift":
        if attacker.status is None or defender.status is not None:
            logs.append("Psycho Shift failed because no status can be transferred.")
        else:
            transferred_status = attacker.status
            transfer_move = deepcopy(move)
            transfer_move.ailment = transferred_status
            transfer_move.ailment_chance = 100
            message = maybe_apply_ailment(transfer_move, defender, force_effect=True)
            if defender.status == transferred_status:
                attacker.status = None
                logs.append(f"{attacker.name.title()} transferred {transferred_status} to the target!")
            elif message:
                logs.append(message)
            else:
                logs.append("Psycho Shift failed to transfer the status.")
    elif name == "pain-split":
        shared_hp = (attacker_hp + defender_hp) // 2
        attacker_hp = min(attacker.max_hp, shared_hp)
        defender_hp = min(defender.max_hp, shared_hp)
        logs.append("The Pokémon shared their HP equally!")
    elif name == "speed-swap":
        attacker.stats.speed, defender.stats.speed = defender.stats.speed, attacker.stats.speed
        logs.append("The Pokémon swapped their Speed stats!")
    elif name == "heal-block":
        defender.volatile_statuses["heal-block"] = 5
        logs.append(f"{defender.name.title()} was prevented from healing!")
    elif name == "lunar-blessing":
        if attacker.volatile_statuses.get("heal-block", 0) > 0:
            logs.append(f"{attacker.name.title()} cannot heal while Heal Block is active.")
        else:
            restored = min(max(1, attacker.max_hp // 2), attacker.max_hp - attacker_hp)
            attacker_hp += restored
            attacker.status = None
            logs.append(f"Lunar Blessing restored {restored} HP and cured the user's status!")
    elif name in {"substitute", "shed-tail"}:
        # Substitute costs floor(max HP / 4); Shed Tail costs ceil(max HP / 2).
        if name == "shed-tail":
            cost = max(1, (attacker.max_hp + 1) // 2)
        else:
            cost = max(1, attacker.max_hp // 4)
        if attacker.substitute_hp > 0:
            logs.append("But the user already has a substitute.")
        elif attacker_hp <= cost:
            logs.append("But the user lacks enough HP to create a substitute.")
        elif name == "shed-tail" and not attacker_party.alive_indices(exclude=attacker_idx[0]):
            logs.append("Shed Tail failed because there is no available replacement.")
        else:
            attacker_hp -= cost
            attacker.substitute_hp = cost
            logs.append(f"{attacker.name.title()} created a substitute with {cost} HP!")
            if name == "shed-tail":
                # Shed Tail only passes the substitute to the replacement; the
                # user's stat stages are NOT transferred (unlike Baton Pass).
                substitute_hp = attacker.substitute_hp
                attacker_idx[0], attacker_hp, switch_logs, switched = _force_switch(
                    attacker_party, attacker_idx[0], reason=SWITCH_PIVOT,
                    opponent=defender, active_hp=attacker_hp
                )
                logs.extend(switch_logs)
                if switched:
                    attacker = attacker_party.pokemon_at(attacker_idx[0])
                    attacker.substitute_hp = substitute_hp
    elif name == BATON_PASS_MOVE:
        # Baton Pass transfers stat stages and a defined set of volatile effects
        # (Substitute, Ingrain, Leech Seed, ...) to the replacement. Permanent
        # status and non-transferable volatiles stay on the outgoing Pokémon.
        # The state is collected here (independent copies) and applied inside
        # switch_member *before* entry hazards / entry abilities, so Sticky Web
        # and Imposter resolve after the transfer per the target generation.
        transferred_volatile = {
            key: value
            for key, value in attacker.volatile_statuses.items()
            if key in BATON_PASS_TRANSFERABLE_VOLATILES
        }
        baton_pass = BatonPassState(
            stat_stages=dict(attacker.stat_stages),
            substitute_hp=attacker.substitute_hp,
            volatiles=dict(transferred_volatile),
        )
        attacker_idx[0], attacker_hp, switch_logs, switched = _force_switch(
            attacker_party, attacker_idx[0], reason=SWITCH_BATON_PASS,
            opponent=defender, active_hp=attacker_hp, baton_pass=baton_pass,
        )
        logs.extend(switch_logs)
        if switched:
            logs.append("Baton Pass transferred the user's stat stages and effects!")
    elif name in {"healing-wish", "lunar-dance"}:
        candidates = attacker_party.alive_indices(exclude=attacker_idx[0])
        if not candidates:
            logs.append(f"{name.replace('-', ' ').title()} failed because there is no available replacement.")
        else:
            attacker_idx[0], attacker_hp, switch_logs = _switch_active(
                attacker_party, attacker_idx[0], candidates[0], reason=SWITCH_PIVOT,
                opponent=defender, active_hp=0
            )
            logs.extend(switch_logs)
            attacker = attacker_party.pokemon_at(attacker_idx[0])
            attacker_hp = attacker.max_hp
            attacker.current_hp = attacker.max_hp
            attacker.status = None
            if name == "lunar-dance":
                for candidate in attacker.moves:
                    candidate.current_pp = candidate.pp
            logs.append("The replacement was fully healed" + (" and its PP was restored!" if name == "lunar-dance" else "!"))
    elif name == "revival-blessing":
        # Revival Blessing is a revival mechanic, not a switch: it directly
        # updates the fainted member's persistent current_hp (and refreshes the
        # engine-compat reserves view).
        fainted = [
            idx for idx in range(len(attacker_party))
            if idx != attacker_idx[0] and attacker_party.hp_at(idx) <= 0
        ]
        if not fainted:
            logs.append("Revival Blessing failed because no reserve Pokémon has fainted.")
        else:
            revived = attacker_party.pokemon_at(fainted[0])
            revived.current_hp = max(1, revived.max_hp // 2)
            attacker_party.rebuild_reserves()
            logs.append(f"{revived.name.title()} was revived with {revived.current_hp} HP!")
    elif name in FORCE_TARGET_SWITCH_MOVES:
        defender_idx[0], defender_hp, switch_logs, switched = _force_switch(
            defender_party, defender_idx[0], reason=SWITCH_FORCED,
            opponent=attacker, active_hp=defender_hp
        )
        logs.extend(switch_logs)
        defender = defender_party.pokemon_at(defender_idx[0])
    elif name in STATUS_THEN_SWITCH_USER_MOVES:
        # Parting Shot lowers the target's Attack and Special Attack, then the
        # user switches out (if it still has a conscious reserve). The stat
        # changes come from the local PokéAPI data, not hardcoded values.
        changes = dict(move.stat_changes) if move.stat_changes else {"attack": -1, "sp_attack": -1}
        logs.extend(
            _custom_stat_changes(attacker, defender, move, changes, "target")
        )
        attacker_idx[0], attacker_hp, switch_logs, switched = _force_switch(
            attacker_party, attacker_idx[0], reason=SWITCH_PIVOT,
            opponent=defender, active_hp=attacker_hp
        )
        logs.extend(switch_logs)
        attacker = attacker_party.pokemon_at(attacker_idx[0])
    elif name in {"spikes", "toxic-spikes", "stealth-rock", "sticky-web"}:
        maximum = {"spikes": 3, "toxic-spikes": 2}.get(name, 1)
        layers = int(defender.side_conditions.get(name, 0) or 0)
        if layers >= maximum:
            logs.append(f"{name.replace('-', ' ').title()} cannot add another layer.")
        else:
            defender.side_conditions[name] = layers + 1
            logs.append(f"{name.replace('-', ' ').title()} was scattered around the target's side ({layers + 1}/{maximum}).")
    elif name == "court-change":
        attacker.side_conditions, defender.side_conditions = defender.side_conditions, attacker.side_conditions
        logs.append("Court Change swapped the side conditions!")
    elif name == "shadow-shed":
        attacker.battle_effects.pop("screens", None)
        attacker.battle_effects.pop("safeguard", None)
        logs.append("Shadow Shed removed screens and Safeguard from the field!")
    elif name == "shadow-sky":
        attacker.battle_effects["weather"] = {"name": "shadow-sky", "turns": 5}
        logs.append("A Shadow Sky began to rage!")
    elif name in {"shadow-down", "shadow-mist"}:
        changes = {"defense": -2} if name == "shadow-down" else {"evasion": -2}
        logs.extend(_custom_stat_changes(attacker, defender, move, changes, "target"))
    elif name == "shadow-panic":
        if defender.status is None and "confusion" not in defender.volatile_statuses:
            defender.volatile_statuses["confusion"] = random.randint(2, 5)
            logs.append(f"{defender.name.title()} became confused by Shadow Panic!")
        else:
            logs.append("Shadow Panic could not confuse the target.")
    elif name == "octolock":
        defender.volatile_statuses["octolock"] = 1
        defender.volatile_statuses["escape-prevention"] = 1
        logs.append(f"{defender.name.title()} was trapped by Octolock!")
    elif name == "electrify":
        defender.volatile_statuses["electrify"] = 1
        logs.append(f"{defender.name.title()}'s next move will become Electric type!")
    elif name == "ion-deluge":
        attacker.battle_effects["ion-deluge"] = 1
        logs.append("Normal moves will become Electric type for the rest of the turn!")
    elif name == "powder":
        defender.volatile_statuses["powder"] = 1
        logs.append(f"{defender.name.title()} was covered in explosive powder!")
    elif name == "fairy-lock":
        attacker.volatile_statuses["fairy-lock"] = 2
        defender.volatile_statuses["fairy-lock"] = 2
        logs.append("Fairy Lock prevents all Pokémon from switching next turn!")
    elif name == "magnet-rise":
        attacker.volatile_statuses["magnet-rise"] = 5
        logs.append(f"{attacker.name.title()} levitated with Magnet Rise!")
    elif name == "lucky-chant":
        attacker.battle_effects["lucky-chant"] = 5
        logs.append("Lucky Chant prevents opposing critical hits!")
    elif name in {"crafty-shield", "mat-block", "quick-guard", "wide-guard"}:
        if name == "mat-block" and attacker.turns_active > 0:
            logs.append("Mat Block failed because the user did not just enter battle.")
        else:
            attacker.volatile_statuses[name] = 1
            logs.append(f"{name.replace('-', ' ').title()} protected the user's side!")
    elif name in {"destiny-bond", "grudge", "magic-coat", "snatch"}:
        attacker.volatile_statuses[name] = 1
        logs.append(f"{attacker.name.title()} prepared {name.replace('-', ' ').title()}!")
    elif name in {"follow-me", "rage-powder"}:
        attacker.volatile_statuses["redirection"] = 1
        logs.append(f"{attacker.name.title()} became the center of attention!")
    elif name == "spotlight":
        defender.volatile_statuses["redirection"] = 1
        logs.append(f"{defender.name.title()} became the spotlight's target!")
    elif name == "helping-hand":
        attacker.volatile_statuses["helping-hand"] = 1
        logs.append(f"{attacker.name.title()} received a Helping Hand power boost!")
    elif name == "dragon-cheer":
        increase = 2 if "dragon" in attacker.types else 1
        attacker.volatile_statuses["critical-stage"] = min(
            3, attacker.volatile_statuses.get("critical-stage", 0) + increase
        )
        logs.append(f"Dragon Cheer raised {attacker.name.title()}'s critical-hit ratio by {increase} stages!")
    elif name == "mind-reader":
        defender.volatile_statuses["lock-on"] = 2
        logs.append(f"{attacker.name.title()} took careful aim at {defender.name.title()}!")
    elif name == "memento":
        # Memento sharply lowers the target's Attack and Special Attack, then
        # the user faints to make room for a teammate.
        logs.extend(
            _custom_stat_changes(
                attacker, defender, move,
                {"attack": -2, "sp_attack": -2}, "target",
            )
        )
        attacker_hp = 0
        logs.append(f"{attacker.name.title()} fainted after using Memento!")
    elif name == "strength-sap":
        # Strength Sap lowers the target's Attack by one stage and heals the
        # user by the target's Attack stat (including stage modifiers).
        logs.extend(
            _custom_stat_changes(attacker, defender, move, {"attack": -1}, "target")
        )
        target_attack = int(defender.stats.attack * stage_multiplier(defender.stat_stages["attack"]))
        if attacker.volatile_statuses.get("heal-block", 0) > 0:
            logs.append(f"{attacker.name.title()} couldn't recover HP because of Heal Block.")
        else:
            restored = min(max(1, target_attack), attacker.max_hp - attacker_hp)
            if restored > 0:
                attacker_hp += restored
                logs.append(f"{attacker.name.title()} drained {restored} HP from the target's strength!")
    elif name == "tar-shot":
        # Tar Shot lowers the target's Speed and coats it in tar so that
        # Fire-type moves deal double damage until it switches out.
        logs.extend(
            _custom_stat_changes(attacker, defender, move, {"speed": -1}, "target")
        )
        defender.volatile_statuses["tar-shot"] = 1
        logs.append(f"{defender.name.title()} was coated in tar; Fire moves will be super effective!")
    elif name == "defog":
        # Defog lowers the target's evasion and removes the target's side of
        # entry hazards and its field of screens.
        logs.extend(
            _custom_stat_changes(attacker, defender, move, {"evasion": -1}, "target")
        )
        for hazard in ("spikes", "toxic-spikes", "stealth-rock", "sticky-web"):
            if defender.side_conditions.pop(hazard, None) is not None:
                logs.append(f"The {hazard.replace('-', ' ')} were blown away!")
        screens = defender.battle_effects.get("screens")
        if isinstance(screens, dict) and screens:
            defender.battle_effects["screens"] = {}
            logs.append("The protective screens were blown away!")
    elif name == "flower-shield":
        # Flower Shield raises the Defense of every Grass-type Pokémon on the
        # field, not just the user.
        boosted = False
        for pokemon in (attacker, defender):
            if "grass" in pokemon.types:
                logs.extend(
                    _custom_stat_changes(attacker, pokemon, move, {"defense": 1}, "target")
                )
                boosted = True
        if not boosted:
            logs.append("Flower Shield had no Grass-type Pokémon to protect.")
    elif name in {"doom-desire", "future-sight"}:
        # These are damaging moves handled earlier in _perform_attack; they
        # should never reach this status-only path. Kept as a safety net.
        return None
    else:
        return None
    return attacker_hp, defender_hp, logs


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

    if getattr(chosen_move, "is_charge_move", False) and not releasing_charge:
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
            logs.append("Feint pierced the target's protection!")
        else:
            if chosen_move.name == "bide":
                attacker.bide_turns = 0
                attacker.bide_damage = 0
            logs.append(f"{defender.name.title()} protected itself from the move!")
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
    if player_move.priority != opponent_move.priority:
        player_first = player_move.priority > opponent_move.priority
    else:
        player_first = _effective_speed(player) >= _effective_speed(opponent)
        if player.battle_effects.get("trick-room", 0) > 0:
            player_first = _effective_speed(player) <= _effective_speed(opponent)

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
    if blocked:
        logs.append(f"{player.name.title()} is {blocked}!")
    else:
        player_idx[0], state.player_hp, switch_logs = _switch_active(
            player_party, player_idx[0], target_idx, reason=SWITCH_MANUAL,
            opponent=opponent, active_hp=state.player_hp,
        )
        player = player_party.pokemon_at(player_idx[0])
        logs.extend(switch_logs)

    if state.opponent_hp > 0 and state.player_hp > 0:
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
                _record(
                    HEAL,
                    target=_side_of(pokemon),
                    amount=restored,
                    hp_updates={_side_of(pokemon): hp} if _side_of(pokemon) else None,
                )
                logs.append(f"{pokemon.name.title()} restored {restored} HP from its roots.")

        if hp > 0 and "leech-seed" in volatile:
            damage = min(hp, max(1, pokemon.max_hp // 8))
            hp -= damage
            restored = min(damage, other.max_hp - other_hp)
            other_hp += restored
            _record(
                STATUS_DAMAGE,
                actor=_side_of(pokemon),
                target=_side_of(pokemon),
                amount=damage,
                status="leech-seed",
                hp_updates={_side_of(pokemon): hp} if _side_of(pokemon) else None,
            )
            if restored:
                _record(
                    HEAL,
                    target=_side_of(other),
                    amount=restored,
                    hp_updates={_side_of(other): other_hp} if _side_of(other) else None,
                )
            logs.append(f"{pokemon.name.title()} lost {damage} HP to Leech Seed.")
            if restored:
                logs.append(f"{other.name.title()} absorbed {restored} HP.")

        if hp > 0 and "curse" in volatile:
            damage = min(hp, max(1, pokemon.max_hp // 4))
            hp -= damage
            _record(
                STATUS_DAMAGE,
                actor=_side_of(pokemon),
                target=_side_of(pokemon),
                amount=damage,
                status="curse",
                hp_updates={_side_of(pokemon): hp} if _side_of(pokemon) else None,
            )
            logs.append(f"{pokemon.name.title()} was hurt by the curse ({damage}).")

        if hp > 0 and "nightmare" in volatile and pokemon.status == "sleep":
            damage = min(hp, max(1, pokemon.max_hp // 4))
            hp -= damage
            _record(
                STATUS_DAMAGE,
                actor=_side_of(pokemon),
                target=_side_of(pokemon),
                amount=damage,
                status="nightmare",
                hp_updates={_side_of(pokemon): hp} if _side_of(pokemon) else None,
            )
            logs.append(f"{pokemon.name.title()} was hurt by a nightmare ({damage}).")

        if hp > 0 and "wish" in volatile:
            volatile["wish"] -= 1
            if volatile["wish"] <= 0:
                restored = min(volatile.pop("wish_heal", 0), pokemon.max_hp - hp)
                if restored > 0:
                    hp += restored
                    _record(
                        HEAL,
                        target=_side_of(pokemon),
                        amount=restored,
                        hp_updates={_side_of(pokemon): hp} if _side_of(pokemon) else None,
                    )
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
                _record(
                    STATUS_DAMAGE,
                    actor=_side_of(pokemon),
                    target=_side_of(pokemon),
                    amount=0,
                    status="perish-song",
                    hp_updates={_side_of(pokemon): 0} if _side_of(pokemon) else None,
                )
                _record(FAINT, actor=_side_of(pokemon), text=f"{pokemon.name.title()} fainted!")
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
        pokemon.stat_lowered_this_turn = False
        setattr(state, hp_key, hp)
        setattr(state, other_hp_key, other_hp)

    _share_battle_effects(player, opponent)
    field = player.battle_effects

    # Resolve delayed strikes (Doom Desire / Future Sight) that reach zero
    # remaining turns this turn. Each strike hits the Pokémon it was set on.
    pending_strikes = field.get("pending-strikes")
    if isinstance(pending_strikes, list) and pending_strikes:
        remaining_strikes = []
        for strike in pending_strikes:
            strike["turns_left"] = int(strike["turns_left"]) - 1
            if strike["turns_left"] > 0:
                remaining_strikes.append(strike)
                continue
            # The strike hits the Pokémon that was forecast against (the foe
            # of the Pokémon that cast it).
            target = opponent if opponent.name != strike["attacker_name"] else player
            hp_key = "opponent_hp" if target is opponent else "player_hp"
            hp = getattr(state, hp_key)
            if hp <= 0:
                # The target already fainted; the strike fizzles.
                continue
            attacker = player if strike["attacker_name"] == player.name else opponent
            synthetic = Move(
                name=strike["move_name"], power=strike["power"], accuracy=100,
                pp=10, current_pp=10, move_type=strike["move_type"],
                damage_class=strike["damage_class"], effect_chance=None,
            )
            damage = calculate_damage(
                attacker, target, synthetic, hp, defender_current_hp=hp,
            )
            damage = min(hp, max(0, damage))
            setattr(state, hp_key, hp - damage)
            _record(
                DAMAGE,
                actor=_side_of(attacker),
                target=_side_of(target),
                move=strike["move_name"],
                amount=damage,
                hp_updates={_side_of(target): hp - damage} if _side_of(target) else None,
            )
            logs.append(
                f"{strike['move_name'].replace('-', ' ').title()} struck "
                f"{target.name.title()} ({damage} damage)!"
            )
        field["pending-strikes"] = remaining_strikes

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
            _record(
                STATUS_DAMAGE,
                actor=_side_of(pokemon),
                target=_side_of(pokemon),
                amount=damage,
                status="sandstorm",
                hp_updates={_side_of(pokemon): hp} if _side_of(pokemon) else None,
            )
            logs.append(f"{pokemon.name.title()} was buffeted by the sandstorm ({damage}).")
        elif weather_name == "hail" and "ice" not in pokemon.types:
            damage = max(1, pokemon.max_hp // 16)
            hp = max(0, hp - damage)
            _record(
                STATUS_DAMAGE,
                actor=_side_of(pokemon),
                target=_side_of(pokemon),
                amount=damage,
                status="hail",
                hp_updates={_side_of(pokemon): hp} if _side_of(pokemon) else None,
            )
            logs.append(f"{pokemon.name.title()} was hurt by hail ({damage}).")
        terrain_name = terrain.get("name") if isinstance(terrain, dict) else None
        if hp > 0 and terrain_name == "grassy" and _is_grounded(pokemon):
            restored = min(max(1, pokemon.max_hp // 16), pokemon.max_hp - hp)
            if restored > 0:
                hp += restored
                _record(
                    HEAL,
                    target=_side_of(pokemon),
                    amount=restored,
                    hp_updates={_side_of(pokemon): hp} if _side_of(pokemon) else None,
                )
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
        pokemon.turns_active += 1
        if pokemon.disabled_moves:
            for disabled_move in list(pokemon.disabled_moves):
                pokemon.disabled_moves[disabled_move] -= 1
                if pokemon.disabled_moves[disabled_move] <= 0:
                    pokemon.disabled_moves.pop(disabled_move, None)
        if pokemon.encore_turns > 0:
            pokemon.encore_turns -= 1
            if pokemon.encore_turns <= 0:
                pokemon.encored_move = None

    for pokemon, hp_key in ((player, "player_hp"), (opponent, "opponent_hp")):
        volatile = pokemon.volatile_statuses
        # Only genuinely turn-limited effects are decremented here. Permanent
        # trapping effects (octolock, escape-prevention from Block/Mean Look/
        # Spider Web/Shadow Hold) must persist until the Pokémon leaves the
        # field, so they are intentionally excluded from this timed list.
        for timed_key in (
            "confusion", "embargo", "magnet-rise", "fairy-lock",
            "torment", "electrify", "redirection",
            "helping-hand", "laser-focus", "ability-suppressed",
            "identified", "miracle-eye", "imprison", "powder", "act-next", "act-last",
            "silence",
        ):
            if volatile.get(timed_key, 0) > 0:
                volatile[timed_key] -= 1
                if volatile[timed_key] <= 0:
                    volatile.pop(timed_key, None)

        hp = getattr(state, hp_key)
        if hp > 0 and "octolock" in volatile:
            logs.extend(
                _custom_stat_changes(
                    pokemon, pokemon, Move(
                        name="octolock", power=0, accuracy=100, pp=10, current_pp=10,
                        move_type="fighting", damage_class="status", effect_chance=100,
                    ),
                    {"defense": -1, "sp_defense": -1}, "target",
                )
            )
        setattr(state, hp_key, hp)

    for pokemon, other, hp_key, other_hp_key in (
        (player, opponent, "player_hp", "opponent_hp"),
        (opponent, player, "opponent_hp", "player_hp"),
    ):
        if getattr(state, hp_key) <= 0:
            if "destiny-bond" in pokemon.volatile_statuses:
                pokemon.volatile_statuses.pop("destiny-bond", None)
                setattr(state, other_hp_key, 0)
                logs.append(f"{other.name.title()} was taken down by Destiny Bond!")
            if (
                "grudge" in pokemon.volatile_statuses
                and other.last_used_move is not None
                and other.last_used_move.name != "struggle"
            ):
                pokemon.volatile_statuses.pop("grudge", None)
                other.last_used_move.current_pp = 0
                for candidate in other.moves:
                    if candidate.name == other.last_used_move.name:
                        candidate.current_pp = 0
                logs.append(f"Grudge depleted the PP of {other.last_used_move.name.replace('-', ' ').title()}!")

    return logs


def is_battle_over(state: BattleState) -> bool:
    """Return True if either side has fainted."""
    return state.player_hp <= 0 or state.opponent_hp <= 0

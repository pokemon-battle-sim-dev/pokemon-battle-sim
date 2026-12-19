"""Residual end-of-turn battle resolution helpers."""

from __future__ import annotations

from typing import List

from src.battle_constants import PROTECT_VARIANT_KEYS
from src.battle_events import (
    DAMAGE,
    FAINT,
    HEAL,
    STATUS_DAMAGE,
    _record,
    _side_of,
)
from src.battle_helpers import _custom_stat_changes, _share_battle_effects
from src.damage import _is_grounded, calculate_damage
from src.effects import end_of_turn_status_damage
from src.models import BattleState, Move, PokemonBattleData


def _apply_side_volatile_eot(
    state: BattleState,
    pokemon: PokemonBattleData,
    other: PokemonBattleData,
    hp_key: str,
    other_hp_key: str,
) -> List[str]:
    """Apply residual volatile-status effects and per-turn volatile timers for one side."""
    logs: List[str] = []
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
    for protect_key in PROTECT_VARIANT_KEYS:
        volatile.pop(protect_key, None)
    volatile.pop("endure", None)
    pokemon.last_damage_taken = 0
    pokemon.last_damage_class = None
    pokemon.stat_lowered_this_turn = False
    setattr(state, hp_key, hp)
    setattr(state, other_hp_key, other_hp)
    return logs


def _resolve_pending_strikes(
    state: BattleState,
    player: PokemonBattleData,
    opponent: PokemonBattleData,
    field: dict,
) -> List[str]:
    """Resolve delayed strikes (Doom Desire / Future Sight) reaching zero turns."""
    logs: List[str] = []
    pending_strikes = field.get("pending-strikes")
    if not (isinstance(pending_strikes, list) and pending_strikes):
        return logs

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
    return logs


def _apply_weather_and_terrain_eot(
    state: BattleState,
    player: PokemonBattleData,
    opponent: PokemonBattleData,
    field: dict,
) -> List[str]:
    """Apply residual weather damage and Grassy Terrain healing."""
    logs: List[str] = []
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
    return logs


def _decrement_field_and_move_timers(
    state: BattleState,
    player: PokemonBattleData,
    opponent: PokemonBattleData,
    field: dict,
) -> List[str]:
    """Decrement field, screen, charge, disable, encore, and timed volatile counters."""
    logs: List[str] = []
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
        if hp > 0 and volatile.get("syrup-bomb", 0) > 0:
            logs.extend(
                _custom_stat_changes(
                    pokemon, pokemon, Move(
                        name="syrup-bomb", power=0, accuracy=100, pp=10, current_pp=10,
                        move_type="grass", damage_class="status", effect_chance=100,
                    ),
                    {"speed": -1}, "target",
                )
            )
            volatile["syrup-bomb"] -= 1
            if volatile["syrup-bomb"] <= 0:
                volatile.pop("syrup-bomb", None)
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
    return logs


def _apply_ko_retaliation_effects(
    state: BattleState,
    player: PokemonBattleData,
    opponent: PokemonBattleData,
) -> List[str]:
    """Resolve Destiny Bond and Grudge triggers for fainted active Pokémon."""
    logs: List[str] = []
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


def apply_end_of_turn_effects(
    state: BattleState,
    player: PokemonBattleData,
    opponent: PokemonBattleData,
) -> List[str]:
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
        logs.extend(_apply_side_volatile_eot(state, pokemon, other, hp_key, other_hp_key))

    _share_battle_effects(player, opponent)
    field = player.battle_effects

    logs.extend(_resolve_pending_strikes(state, player, opponent, field))
    logs.extend(_apply_weather_and_terrain_eot(state, player, opponent, field))
    logs.extend(_decrement_field_and_move_timers(state, player, opponent, field))
    logs.extend(_apply_ko_retaliation_effects(state, player, opponent))

    return logs

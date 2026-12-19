"""
Purpose: Damage calculation helpers (type chart, STAB, crit, stat stages, abilities).
"""

from __future__ import annotations

from typing import Dict, List, Optional

from src.rng import RngProxy

random = RngProxy()

from src.models import Move, PokemonBattleData

TYPE_CHART: Dict[str, Dict[str, float]] = {
    "normal": {"rock": 0.5, "ghost": 0.0, "steel": 0.5},
    "fire": {"fire": 0.5, "water": 0.5, "grass": 2.0, "ice": 2.0, "bug": 2.0, "rock": 0.5, "dragon": 0.5, "steel": 2.0},
    "water": {"fire": 2.0, "water": 0.5, "grass": 0.5, "ground": 2.0, "rock": 2.0, "dragon": 0.5},
    "electric": {"water": 2.0, "electric": 0.5, "grass": 0.5, "ground": 0.0, "flying": 2.0, "dragon": 0.5},
    "grass": {"fire": 0.5, "water": 2.0, "grass": 0.5, "poison": 0.5, "ground": 2.0, "flying": 0.5, "bug": 0.5, "rock": 2.0, "dragon": 0.5, "steel": 0.5},
    "ice": {"fire": 0.5, "water": 0.5, "grass": 2.0, "ground": 2.0, "flying": 2.0, "dragon": 2.0, "steel": 0.5, "ice": 0.5},
    "fighting": {"normal": 2.0, "ice": 2.0, "rock": 2.0, "dark": 2.0, "steel": 2.0, "poison": 0.5, "flying": 0.5, "psychic": 0.5, "bug": 0.5, "ghost": 0.0, "fairy": 0.5},
    "poison": {"grass": 2.0, "fairy": 2.0, "poison": 0.5, "ground": 0.5, "rock": 0.5, "ghost": 0.5, "steel": 0.0},
    "ground": {"fire": 2.0, "electric": 2.0, "grass": 0.5, "poison": 2.0, "flying": 0.0, "bug": 0.5, "rock": 2.0, "steel": 2.0},
    "flying": {"electric": 0.5, "grass": 2.0, "fighting": 2.0, "bug": 2.0, "rock": 0.5, "steel": 0.5},
    "psychic": {"fighting": 2.0, "poison": 2.0, "psychic": 0.5, "steel": 0.5, "dark": 0.0},
    "bug": {"fire": 0.5, "grass": 2.0, "fighting": 0.5, "poison": 0.5, "flying": 0.5, "psychic": 2.0, "ghost": 0.5, "dark": 2.0, "steel": 0.5, "fairy": 0.5},
    "rock": {"fire": 2.0, "ice": 2.0, "fighting": 0.5, "ground": 0.5, "flying": 2.0, "bug": 2.0, "steel": 0.5},
    "ghost": {"normal": 0.0, "psychic": 2.0, "ghost": 2.0, "dark": 0.5},
    "dragon": {"dragon": 2.0, "steel": 0.5, "fairy": 0.0},
    "dark": {"fighting": 0.5, "psychic": 2.0, "ghost": 2.0, "dark": 0.5, "fairy": 0.5},
    "steel": {"fire": 0.5, "water": 0.5, "electric": 0.5, "ice": 2.0, "rock": 2.0, "fairy": 2.0, "steel": 0.5},
    "fairy": {"fire": 0.5, "fighting": 2.0, "poison": 0.5, "dragon": 2.0, "dark": 2.0, "steel": 0.5},
}

FIXED_DAMAGE_MOVES = {
    "dragon-rage": 40,
    "sonic-boom": 20,
}
LEVEL_DAMAGE_MOVES = {"seismic-toss", "night-shade"}
HALF_CURRENT_HP_MOVES = {"super-fang"}
OHKO_MOVES = {"fissure", "guillotine", "horn-drill", "sheer-cold"}
VARIABLE_POWER_MOVES = {
    "beat-up", "crush-grip", "electro-ball", "final-gambit", "flail", "fling",
    "frustration", "pika-papow", "veevee-volley", "grass-knot", "gyro-ball", "hard-press", "heat-crash",
    "heavy-slam", "low-kick", "magnitude", "guardian-of-alola", "natural-gift", "natures-madness", "present",
    "psywave", "punishment", "return", "reversal", "shadow-half", "counter",
    "mirror-coat", "metal-burst", "bide",
    "spit-up", "trump-card", "wring-out",
}
Z_MOVE_NAMES = {
    f"{prefix}--{damage_class}"
    for prefix in (
        "acid-downpour", "all-out-pummeling", "black-hole-eclipse", "bloom-doom",
        "breakneck-blitz", "continental-crush", "corkscrew-crash", "devastating-drake",
        "gigavolt-havoc", "hydro-vortex", "inferno-overdrive", "never-ending-nightmare",
        "savage-spin-out", "shattered-psyche", "subzero-slammer",
        "supersonic-skystrike", "tectonic-rage", "twinkle-tackle",
    )
    for damage_class in ("physical", "special")
}
VARIABLE_POWER_MOVES |= Z_MOVE_NAMES
FLING_ITEM_POWER = {
    "iron-ball": 130,
    "light-ball": 40,
    "choice-band": 10,
    "choice-scarf": 10,
    "choice-specs": 10,
    "leftovers": 10,
    "toxic-orb": 30,
    "flame-orb": 30,
    "kings-rock": 30,
}
NATURAL_GIFT_BERRIES = {
    "cheri-berry": ("fire", 60),
    "chesto-berry": ("water", 60),
    "pecha-berry": ("electric", 60),
    "rawst-berry": ("grass", 60),
    "aspear-berry": ("ice", 60),
    "leppa-berry": ("fighting", 60),
    "oran-berry": ("poison", 60),
    "persim-berry": ("ground", 60),
    "lum-berry": ("flying", 60),
    "sitrus-berry": ("psychic", 60),
    "figy-berry": ("bug", 60),
    "wiki-berry": ("rock", 60),
    "mago-berry": ("ghost", 60),
    "aguav-berry": ("dragon", 60),
    "iapapa-berry": ("dark", 60),
}
SUPPORTED_POWERLESS_DAMAGE_MOVES = (
    set(FIXED_DAMAGE_MOVES)
    | LEVEL_DAMAGE_MOVES
    | HALF_CURRENT_HP_MOVES
    | OHKO_MOVES
    | VARIABLE_POWER_MOVES
    | {"endeavor"}
)


def stage_multiplier(stage: int) -> float:
    """Convert stat stage [-6, 6] to multiplier."""
    stage = max(-6, min(6, stage))
    if stage >= 0:
        return (2 + stage) / 2
    return 2 / (2 + abs(stage))


def type_effectiveness(move_type: str, defender_types: List[str], defender_ability: str = "") -> float:
    """Compute type effectiveness multiplier with basic ability interactions."""
    # v2 bonus: Levitate gives ground immunity
    if defender_ability == "levitate" and move_type == "ground":
        return 0.0

    multiplier = 1.0
    atk_row = TYPE_CHART.get(move_type, {})
    for t in defender_types:
        multiplier *= atk_row.get(t, 1.0)
    return multiplier


def _effective_speed(pokemon: PokemonBattleData) -> float:
    """Return a Pokémon's speed with stage/paralysis/tailwind applied (min 1.0)."""
    speed = pokemon.stats.speed * stage_multiplier(pokemon.stat_stages.get("speed", 0))
    if pokemon.status == "paralysis":
        speed *= 0.5
    if pokemon.battle_effects.get("tailwind", 0) > 0:
        speed *= 2
    return max(1.0, speed)


def _is_grounded(pokemon: PokemonBattleData) -> bool:
    # Smack Down / Thousand Arrows ground the target, overriding Flying-type
    # and Levitate immunity until it switches out.
    """Return True when the Pokémon is affected by Ground-type moves."""
    if pokemon.volatile_statuses.get("smacked-down", 0) > 0:
        return True
    return not (
        "flying" in pokemon.types
        or pokemon.ability.lower() == "levitate"
        or "magnet-rise" in pokemon.volatile_statuses
        or "telekinesis" in pokemon.volatile_statuses
    )


def battle_type_effectiveness(move_type: str, defender: PokemonBattleData) -> float:
    """Apply identification and airborne-state interactions to type effectiveness."""
    if move_type == "ground" and not _is_grounded(defender):
        return 0.0

    ignored_type = None
    if (
        defender.volatile_statuses.get("identified", 0) > 0
        and move_type in {"normal", "fighting"}
        and "ghost" in defender.types
    ):
        ignored_type = "ghost"
    elif (
        defender.volatile_statuses.get("miracle-eye", 0) > 0
        and move_type == "psychic"
        and "dark" in defender.types
    ):
        ignored_type = "dark"

    defender_types = [name for name in defender.types if name != ignored_type]
    multiplier = type_effectiveness(move_type, defender_types, defender.ability.lower())

    # Tar Shot coats the target in tar, doubling the effectiveness of Fire moves
    # against it until it switches out.
    if defender.volatile_statuses.get("tar-shot", 0) > 0 and move_type == "fire":
        multiplier *= 2

    return multiplier


def _low_hp_move_power(current_hp: int, max_hp: int) -> int:
    """Return the variable base power for low-HP moves (Flail/Reversal style)."""
    fraction = max(0, current_hp) / max(1, max_hp)
    if fraction <= 1 / 48:
        return 200
    if fraction <= 1 / 12:
        return 150
    if fraction <= 1 / 5:
        return 100
    if fraction <= 1 / 3:
        return 80
    if fraction <= 1 / 2:
        return 40
    return 20


def _weight_based_power(name: str, attacker: PokemonBattleData, defender: PokemonBattleData) -> int:
    """Return the weight-based power for Grass Knot / Low Kick / Heavy Slam."""
    user_weight = max(0, int(getattr(attacker, "weight", 0) or 0))
    target_weight = max(0, int(getattr(defender, "weight", 0) or 0))
    if name in {"grass-knot", "low-kick"}:
        if target_weight <= 100:
            return 20
        if target_weight <= 250:
            return 40
        if target_weight <= 500:
            return 60
        if target_weight <= 1000:
            return 80
        if target_weight <= 2000:
            return 100
        return 120

    if not user_weight or not target_weight:
        return 40
    ratio = user_weight / target_weight
    if ratio >= 5:
        return 120
    if ratio >= 4:
        return 100
    if ratio >= 3:
        return 80
    if ratio >= 2:
        return 60
    return 40


def ability_attack_boost(attacker: PokemonBattleData, move: Move, current_hp: int) -> float:
    """v2 bonus: starter-like low HP ability boosts."""
    if current_hp > attacker.max_hp / 3:
        return 1.0

    ability = attacker.ability.lower()
    if ability == "blaze" and move.move_type == "fire":
        return 1.5
    if ability == "torrent" and move.move_type == "water":
        return 1.5
    if ability == "overgrow" and move.move_type == "grass":
        return 1.5
    if ability == "swarm" and move.move_type == "bug":
        return 1.5
    return 1.0


def calculate_damage(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move,
    attacker_current_hp: int,
    defender_current_hp: Optional[int] = None,
    hit_number: int = 1,
    power_multiplier: int = 1,
) -> int:
    """Calculate damage for supported standard and fixed-damage moves."""
    if move.damage_class == "status":
        return 0

    effects = attacker.battle_effects
    weather = effects.get("weather")
    weather_name = weather.get("name") if isinstance(weather, dict) else None
    effective_move_type = move.move_type
    if move.name == "natural-gift":
        berry = NATURAL_GIFT_BERRIES.get((attacker.held_item or "").lower())
        if berry is None:
            return 0
        effective_move_type = berry[0]
    elif move.name == "weather-ball" and weather_name in {
        "rain", "sun", "hail", "snow", "sandstorm",
    }:
        effective_move_type = {
            "rain": "water",
            "sun": "fire",
            "hail": "ice",
            "snow": "ice",
            "sandstorm": "rock",
        }[weather_name]

    type_mult = battle_type_effectiveness(effective_move_type, defender)
    if type_mult == 0 and move.name != "thousand-arrows":
        return 0

    current_defender_hp = (
        defender.max_hp if defender_current_hp is None else max(0, defender_current_hp)
    )
    if move.name in FIXED_DAMAGE_MOVES:
        return FIXED_DAMAGE_MOVES[move.name]
    if move.name in LEVEL_DAMAGE_MOVES:
        return attacker.level
    if move.name in HALF_CURRENT_HP_MOVES:
        return max(1, current_defender_hp // 2) if current_defender_hp > 0 else 0
    if move.name == "endeavor":
        return max(0, current_defender_hp - max(0, attacker_current_hp))
    if move.name == "counter":
        return max(0, int(getattr(attacker, "last_damage_taken", 0) * 2 * type_mult))
    if move.name == "mirror-coat":
        return max(0, int(getattr(attacker, "last_damage_taken", 0) * 2 * type_mult))
    if move.name == "metal-burst":
        return max(0, int(getattr(attacker, "last_damage_taken", 0) * 1.5 * type_mult))
    if move.name == "bide":
        return max(0, int(getattr(attacker, "bide_damage", 0)) * 2)

    if move.name in OHKO_MOVES:
        return current_defender_hp if attacker.level >= defender.level else 0
    if move.name in {"natures-madness", "super-fang"}:
        return max(1, current_defender_hp // 2) if current_defender_hp > 0 else 0
    if move.name == "guardian-of-alola":
        return max(1, current_defender_hp * 3 // 4) if current_defender_hp > 0 else 0
    if move.name == "final-gambit":
        return max(0, attacker_current_hp)
    if move.name == "shadow-half":
        return max(1, current_defender_hp // 2) if current_defender_hp > 0 else 0

    if move.name in Z_MOVE_NAMES:
        # Standalone Z-move records do not expose their base move, so use their
        # common 180-power form rather than treating them as zero-power moves.
        power = 180
    elif move.name == "fling":
        item_name = (attacker.held_item or "").lower()
        if not item_name:
            return 0
        power = FLING_ITEM_POWER.get(item_name, 80 if item_name.endswith("-berry") else 30)
    elif move.name == "natural-gift":
        power = NATURAL_GIFT_BERRIES[(attacker.held_item or "").lower()][1]
    elif move.name in {"crush-grip", "wring-out"}:
        power = 1 + (120 * current_defender_hp // max(1, defender.max_hp))
    elif move.name == "hard-press":
        power = max(1, 100 * current_defender_hp // max(1, defender.max_hp))
    elif move.name in {"grass-knot", "low-kick", "heat-crash", "heavy-slam"}:
        power = _weight_based_power(move.name, attacker, defender)
    elif move.name == "electro-ball":
        ratio = _effective_speed(attacker) / _effective_speed(defender)
        power = 150 if ratio >= 4 else 120 if ratio >= 3 else 80 if ratio >= 2 else 60 if ratio >= 1 else 40
    elif move.name == "gyro-ball":
        power = min(150, int(25 * _effective_speed(defender) / _effective_speed(attacker)) + 1)
    elif move.name in {"flail", "reversal"}:
        power = _low_hp_move_power(attacker_current_hp, attacker.max_hp)
    elif move.name in {"return", "frustration", "pika-papow", "veevee-volley"}:
        friendship = max(0, min(255, int(getattr(attacker, "friendship", 70))))
        power = max(
            1,
            (255 - friendship if move.name == "frustration" else friendship) * 2 // 5,
        )
    elif move.name == "trump-card":
        remaining_pp = max(0, int(getattr(move, "current_pp", 0)))
        power = {0: 200, 1: 80, 2: 60, 3: 50}.get(remaining_pp, 40)
    elif move.name == "punishment":
        raised_stages = sum(max(0, stage) for stage in defender.stat_stages.values())
        power = min(200, 60 + 20 * raised_stages)
    elif move.name == "magnitude":
        _, power = random.choices(
            ((4, 10), (5, 10), (6, 20), (7, 30), (8, 20), (9, 10), (10, 5)),
            weights=(5, 10, 20, 30, 20, 10, 5),
            k=1,
        )[0]
    elif move.name == "psywave":
        power = max(1, int(attacker.level * random.uniform(0.5, 1.5)))
    elif move.name == "beat-up":
        power = 10 + max(1, attacker.stats.attack) // 10
    elif move.name == "spit-up":
        power = 100 * max(0, int(getattr(attacker, "stockpile_count", 0)))
    else:
        power = int(move.power or 0)

    if power <= 0:
        # A zero-power move needs a dedicated mechanic; treating it as power 1
        # creates misleading 2-3 HP damage for moves the simulator cannot model.
        return 0

    power *= max(1, power_multiplier)
    if attacker.volatile_statuses.get("helping-hand", 0) > 0:
        power *= 1.5

    if move.name == "triple-kick":
        power *= max(1, min(3, hit_number))
    elif move.name == "triple-axel":
        power *= max(1, min(3, hit_number))

    # Terrain/weather are needed by several conditional power boosts below, so
    # resolve them once before the conditional block.
    effects = attacker.battle_effects
    terrain = effects.get("terrain")
    terrain_name = terrain.get("name") if isinstance(terrain, dict) else None

    if move.name == "facade" and attacker.status is not None:
        power *= 2
    elif move.name == "hex" and defender.status is not None:
        power *= 2
    elif move.name == "venoshock" and defender.status == "poison":
        power *= 2
    elif move.name == "brine" and current_defender_hp <= defender.max_hp // 2:
        power *= 2
    elif move.name == "acrobatics" and not attacker.held_item:
        # Acrobatics doubles in power when the user holds no item.
        power *= 2
    elif move.name in {"bolt-beak", "fishious-rend"} and _effective_speed(attacker) >= _effective_speed(defender):
        # These moves double in power when the user moves first.
        power *= 2
    elif move.name == "knock-off" and defender.held_item:
        # Knock Off deals 50% more damage when the target holds an item.
        power = int(power * 1.5)
    elif move.name == "lash-out" and getattr(attacker, "stat_lowered_this_turn", False):
        # Lash Out doubles in power if a stat was lowered this turn.
        power *= 2
    elif move.name == "rising-voltage" and terrain_name == "electric" and _is_grounded(defender):
        # Rising Voltage doubles in power against grounded targets in Electric Terrain.
        power *= 2
    elif move.name == "smelling-salts" and defender.status == "paralysis":
        power *= 2
    elif move.name == "wake-up-slap" and defender.status == "sleep":
        power *= 2
    elif move.name == "assurance" and getattr(defender, "last_damage_taken", 0) > 0:
        # Assurance doubles in power if the target already took damage this turn.
        power *= 2
    elif move.name in {"avalanche", "revenge"} and getattr(attacker, "last_damage_taken", 0) > 0:
        # Avalanche/Revenge double in power if the user already took damage.
        power *= 2
    elif move.name == "payback" and getattr(defender, "acted_this_turn", False):
        # Payback doubles in power if the target has already acted this turn.
        power *= 2
    elif move.name == "stored-power":
        # Stored Power gains 20 power per positive stat stage (capped at 860).
        raised = sum(max(0, stage) for stage in attacker.stat_stages.values())
        power = 20 + 20 * raised
    elif move.name == "power-trip":
        # Power Trip is the Dark-type analogue of Stored Power.
        raised = sum(max(0, stage) for stage in attacker.stat_stages.values())
        power = 20 + 20 * raised
    elif move.name == "weather-ball" and weather_name in {
        "rain", "sun", "hail", "snow", "sandstorm",
    }:
        power *= 2
    elif move.name in {"solar-beam", "solar-blade"} and weather_name in {
        "rain", "sandstorm", "hail", "snow",
    }:
        power = max(1, int(power * 0.5))
    elif move.name == "stomping-tantrum" and getattr(attacker, "last_move_failed", False):
        # Stomping Tantrum doubles in power if the previous move failed.
        power *= 2
    defender_charge = getattr(defender, "charging_move", None)
    if defender_charge in {"bounce", "fly", "sky-drop"} and move.name in {
        "gust", "sky-uppercut", "twister",
    }:
        power *= 2
    elif defender_charge == "dig" and move.name == "earthquake":
        power *= 2
    elif defender_charge == "dive" and move.name in {"surf", "whirlpool"}:
        power *= 2
    if move.move_type == "electric" and (
        getattr(attacker, "charged", False)
        or getattr(attacker, "charged_turns", 0) > 0
    ):
        power *= 2

    weather = effects.get("weather")
    weather_name = weather.get("name") if isinstance(weather, dict) else None
    if weather_name == "rain":
        power *= 1.5 if effective_move_type == "water" else 0.5 if effective_move_type == "fire" else 1
    elif weather_name == "sun":
        power *= 1.5 if effective_move_type == "fire" else 0.5 if effective_move_type == "water" else 1

    if _is_grounded(attacker):
        if terrain_name == "electric" and move.move_type == "electric":
            power *= 1.3
        elif terrain_name == "grassy" and move.move_type == "grass":
            power *= 1.3
        elif terrain_name == "psychic" and move.move_type == "psychic":
            power *= 1.3
    if terrain_name == "misty" and move.move_type == "dragon" and _is_grounded(defender):
        power *= 0.5
    if effects.get("mud-sport", 0) > 0 and move.move_type == "electric":
        power *= 0.5
    if effects.get("water-sport", 0) > 0 and move.move_type == "fire":
        power *= 0.5

    critical_stage = min(3, max(0, int(attacker.volatile_statuses.get("critical-stage", 0))))
    # Gen 8/9 critical-hit rates: +0 = 1/24, +1 = 1/8, +2 = 1/2, +3 = 100%.
    critical_chances = (1 / 24, 1 / 8, 1 / 2, 1.0)
    critical = (
        effects.get("lucky-chant", 0) <= 0
        and (
            "laser-focus" in attacker.volatile_statuses
            or random.random() < critical_chances[critical_stage]
        )
    )
    if move.damage_class == "physical":
        if move.name == "body-press":
            attack_source = attacker
            attack_stat_name = "defense"
            attack_stage = attacker.stat_stages["defense"]
            atk_stat = attacker.stats.defense * stage_multiplier(attack_stage)
        elif move.name == "foul-play":
            attack_source = defender
            attack_stat_name = "attack"
            attack_stage = defender.stat_stages["attack"]
            atk_stat = defender.stats.attack * stage_multiplier(attack_stage)
        else:
            attack_source = attacker
            attack_stat_name = "attack"
            attack_stage = attacker.stat_stages["attack"]
            atk_stat = attacker.stats.attack * stage_multiplier(attack_stage)

        defense_stage_key = (
            "sp_defense"
            if effects.get("wonder-room", 0) > 0
            else "defense"
        )
        physical_defense = getattr(defender.stats, defense_stage_key)
        if critical:
            if attack_stage < 0:
                atk_stat = getattr(attack_source.stats, attack_stat_name)
            if defender.stat_stages[defense_stage_key] > 0:
                def_stat = physical_defense
            else:
                def_stat = physical_defense * stage_multiplier(
                    defender.stat_stages[defense_stage_key]
                )
        else:
            def_stat = physical_defense * stage_multiplier(
                defender.stat_stages[defense_stage_key]
            )

        if attacker.status == "burn" and move.name != "facade":
            atk_stat *= 0.5
    else:
        attack_source = attacker
        attack_stat_name = "sp_attack"
        attack_stage = attacker.stat_stages["sp_attack"]
        atk_stat = attacker.stats.sp_attack * stage_multiplier(attack_stage)
        defense_stat_key = (
            "defense" if move.name in {"psyshock", "psystrike", "secret-sword"}
            else "sp_defense"
        )
        if effects.get("wonder-room", 0) > 0:
            defense_stat_key = "sp_defense" if defense_stat_key == "defense" else "defense"
        defense_value = getattr(defender.stats, "defense" if defense_stat_key == "defense" else "sp_defense")
        defense_stage = defender.stat_stages[defense_stat_key]
        if critical and attack_stage < 0:
            atk_stat = getattr(attack_source.stats, attack_stat_name)
        if critical and defense_stage > 0:
            def_stat = defense_value
        else:
            def_stat = defense_value * stage_multiplier(defense_stage)
    
    level = attacker.level
    # Official Gen 5+ damage formula (Bulbapedia) floors every intermediate
    # step, and the "+2" is added BEFORE the modifier chain is applied:
    #   damage = floor( ( floor( floor( floor(2*L/5)+2 ) * Power * A/D ) / 50 + 2 ) * Modifier )
    # Concretely: level_term = floor(2*L/5) + 2; then floor(level_term*P*A/D);
    # then floor(/50); then +2; then multiply the modifier and floor once more.
    level_term = int(2 * level / 5) + 2
    base = int(level_term * power * max(1, atk_stat) / max(1, def_stat))
    base = base // 50
    base = base + 2

    stab = 1.5 if effective_move_type in attacker.types else 1.0
    crit = 1.5 if critical else 1.0
    rand = random.uniform(0.85, 1.0)
    ability_mult = ability_attack_boost(attacker, move, attacker_current_hp)

    screen_effects = effects.get("screens", {})
    screen_is_active = isinstance(screen_effects, dict) and (
        screen_effects.get("aurora-veil", 0) > 0
        or move.damage_class == "physical" and screen_effects.get("reflect", 0) > 0
        or move.damage_class == "special" and screen_effects.get("light-screen", 0) > 0
    )
    screen_mult = 0.5 if screen_is_active and not critical else 1.0
    modifier = stab * type_mult * crit * rand * ability_mult * screen_mult
    damage = int(base * modifier)
    return max(1, damage)

"""Battle-planning business logic for the React frontend.

These are pure, stateless helpers migrated from the Streamlit UI
(``src/ui/screens/init_screen.py``) into a service layer so the FastAPI routes
can expose them without embedding business rules in the HTTP layer.

Two capabilities live here:

* **Move recommendation** — the six build strategies (均衡型 / 物理强攻 /
  特殊强攻 / 高速压制 / 耐久防守 / 异常控制) and the ability picker, migrated
  verbatim from ``_recommended_moves`` / ``_recommended_ability``.
* **Stat preview** — the six in-battle stat values, migrated from
  ``calculate_battle_stats`` (``src/api.py``) but with an explicit random seed so
  the React frontend can re-render without re-rolling the ±10% IV jitter.

Nothing here mutates battle state or re-implements engine rules; it only
computes the *same* numbers the existing engine/data layer already produces.

"""

from __future__ import annotations

import random
from typing import Dict, List, Optional

from src.damage import SUPPORTED_POWERLESS_DAMAGE_MOVES
from src.i18n import normalize_lang, reason as reason_text
from src.models import Move

# The five persistent ailments the recommendation logic rewards (matches the
# Streamlit builder's local SUPPORTED_AILMENTS set, not the full engine set).
SUPPORTED_AILMENTS = {"burn", "poison", "paralysis", "sleep", "freeze"}

_NATURE_PAIRS = {
    "offense (+Atk, -Def)": ("attack", "defense"),
    "defense (+Def, -SpA)": ("defense", "special-attack"),
    "speed (+Spe, -SpD)": ("speed", "special-defense"),
    "special (+SpA, -Atk)": ("special-attack", "attack"),
}


def _move_effect_is_simulated(move: Move) -> bool:
    """Whether the battle engine actually handles the move's main effect."""
    supported_damage = move.damage_class in {"physical", "special"} and (
        move.power > 0 or move.name in SUPPORTED_POWERLESS_DAMAGE_MOVES
    )
    return (
        move.name == "transform"
        or supported_damage
        or bool(move.stat_changes)
        or move.ailment in SUPPORTED_AILMENTS
    )


def recommend_moves(
    profile: Dict,
    moves_catalog: Dict[str, Move],
    style: str,
    count: int = 6,
    lang: str = "en",
) -> List[dict]:
    """Rank a species' learnable moves for a build style (migrated from Streamlit)."""
    lang = normalize_lang(lang)
    types = set(profile.get("types", []))
    candidates: List[tuple] = []
    all_candidates: List[tuple] = []
    for index, name in enumerate(profile.get("move_names", [])):
        move = moves_catalog.get(name)
        if move is None:
            continue
        all_candidates.append((index, move))
        if _move_effect_is_simulated(move):
            candidates.append((index, move))
    if len(candidates) < 4:
        candidates = all_candidates

    def score_and_reason(move: Move) -> tuple:
        """Score a move for a build style and collect human-readable reasons."""
        damaging = move.damage_class in {"physical", "special"}
        value = (min(move.power, 150) * 0.28 + move.accuracy * 0.08) if damaging else 0
        reasons: List[str] = []

        if move.move_type in types:
            value += 18
            reasons.append(reason_text(lang, "stab"))
        if move.ailment in SUPPORTED_AILMENTS:
            value += 18
            reasons.append(reason_text(lang, "status"))
        if move.stat_changes:
            value += 14
            reasons.append(reason_text(lang, "stat_change"))

        if style == "物理强攻":
            value += 28 if move.damage_class == "physical" else -18 if damaging else 0
            if move.damage_class == "physical":
                reasons.append(reason_text(lang, "physical"))
        elif style == "特殊强攻":
            value += 28 if move.damage_class == "special" else -18 if damaging else 0
            if move.damage_class == "special":
                reasons.append(reason_text(lang, "special"))
        elif style == "高速压制":
            value += 18 if damaging else 0
            if damaging:
                reasons.append(reason_text(lang, "direct_output"))
        elif style == "耐久防守":
            value += 16 if move.damage_class == "status" else 0
            value += 12 if move.ailment in SUPPORTED_AILMENTS or move.stat_changes else 0
            value += 8 if damaging else 0
            if move.damage_class == "status":
                reasons.append(reason_text(lang, "support"))
        elif style == "异常控制":
            value += 24 if move.ailment in SUPPORTED_AILMENTS else 0
            value += 16 if move.stat_changes else 0
            value -= 8 if damaging else 0
        else:  # 均衡型
            value += 8 if damaging else 0

        if damaging and not reasons:
            reasons.append(reason_text(lang, "direct_damage"))
        if not reasons:
            reasons.append(reason_text(lang, "balanced"))
        return value, reasons

    ranked = sorted(candidates, key=lambda item: (-score_and_reason(item[1])[0], item[0]))
    result = []
    for _, move in ranked[:count]:
        value, reasons = score_and_reason(move)
        result.append({
            "name": move.name,
            "move_type": move.move_type,
            "damage_class": move.damage_class,
            "power": move.power,
            "accuracy": move.accuracy,
            "pp": move.pp,
            "priority": move.priority,
            "effect_chance": move.effect_chance,
            "ailment": move.ailment,
            "stat_changes": dict(move.stat_changes),
            "reason": "、".join(reasons[:3]),
        })
    return result


def recommend_ability(
    profile: Dict,
    move_names: List[str],
    moves_catalog: Dict[str, Move],
    style: str,
) -> str:
    """Pick a species ability matching its move types (migrated from Streamlit)."""
    abilities = profile.get("abilities", [])
    if not abilities:
        return "unknown"
    move_types = [
        moves_catalog[name].move_type
        for name in move_names
        if name in moves_catalog
    ]
    boost_types = {
        "blaze": "fire",
        "torrent": "water",
        "overgrow": "grass",
        "swarm": "bug",
    }

    def score(ability: str) -> int:
        """Score an ability for a build style."""
        value = move_types.count(boost_types.get(ability, "")) * 10
        if style in {"耐久防守", "异常控制"} and ability == "levitate":
            value += 5
        return value

    return max(abilities, key=score)


def compute_stats_preview(
    profile: Dict,
    nature_style: str,
    randomize_ivs: bool,
    custom_stats: Optional[Dict[str, int]],
    seed: Optional[int],
) -> dict:
    """Compute the six in-battle stat values (deterministic when ``seed`` given).

    Mirrors ``calculate_battle_stats``: apply the ±10% IV jitter first (using a
    seeded RNG), then the chosen nature's point redistribution. Custom stats
    bypass both jitter and nature (they are the user's explicit allocation).
    """
    base = {k: int(v) for k, v in (profile.get("stats") or {}).items()}
    if custom_stats:
        for key, value in custom_stats.items():
            base[key] = int(value)

    rng = random.Random(seed) if seed is not None else random.Random()
    if randomize_ivs and not custom_stats:
        base = {
            key: max(1, int(value * rng.uniform(0.9, 1.1)))
            for key, value in base.items()
        }

    hp = base.get("hp", 0)
    attack = base.get("attack", 0)
    defense = base.get("defense", 0)
    sp_attack = base.get("special-attack", 0)
    sp_defense = base.get("special-defense", 0)
    speed = base.get("speed", 0)

    def redistribute(boosted: int, reduced: int) -> tuple:
        """Move ~10% of a boosted stat into it from the reduced stat."""
        amount = max(1, int(boosted * 0.1)) if boosted > 0 else 0
        amount = min(amount, max(0, reduced - 1))
        return boosted + amount, reduced - amount

    if not custom_stats:
        pair = _NATURE_PAIRS.get(nature_style)
        if pair:
            values = {
                "attack": attack, "defense": defense, "special-attack": sp_attack,
                "special-defense": sp_defense, "speed": speed,
            }
            boosted, reduced = pair
            values[boosted], values[reduced] = redistribute(values[boosted], values[reduced])
            attack = values["attack"]
            defense = values["defense"]
            sp_attack = values["special-attack"]
            sp_defense = values["special-defense"]
            speed = values["speed"]

    stats = {
        "hp": hp, "attack": attack, "defense": defense,
        "sp_attack": sp_attack, "sp_defense": sp_defense, "speed": speed,
    }
    return {
        "stats": stats,
        "total": sum(stats.values()),
        "max_hp": max(10, int((2 * hp * 50) / 100) + 50 + 10),
    }

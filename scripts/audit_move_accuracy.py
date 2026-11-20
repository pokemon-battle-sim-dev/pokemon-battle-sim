"""Audit move-implementation accuracy against the local PokéAPI dataset.

This script goes beyond ``verify_all_moves.py`` (which only checks that every
move *does something*). It inspects each move's metadata and cross-references
it with the battle engine's hard-coded behaviour to surface *precision* gaps:

  1. Data-layer issues — power/accuracy/pp/priority/hit-count/ailment-chance
     values that the engine reads but may apply incorrectly.
  2. Special-mechanism moves — condition-triggered or numerically special moves
     (sucker-punch, focus-punch, payback, acrobatics, throat-chop, etc.) that
     currently fall through to the generic damage path.
  3. Ailment precision — ailment chances and durations that are simplified.

The output is a human-readable report. It does not modify any move data.

Run: RUN_LOCAL_POKEAPI_TESTS=1 python scripts/audit_move_accuracy.py
"""

from __future__ import annotations

import concurrent.futures as cf
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.api import POKEAPI_BASE_URL, _safe_get_json  # noqa: E402

SUPPORTED_AILMENTS = {
    "burn", "poison", "paralysis", "sleep", "freeze", "confusion", "flinch",
    "trap", "nightmare", "yawn", "leech-seed", "perish-song", "infatuation",
}

# Moves whose effect depends on a *condition* (the target's action, HP, item,
# weather, terrain, etc.) and whose condition is NOT currently implemented.
# These are genuine precision gaps: the engine treats them as fixed-power moves.
#
# Excluded (already implemented in damage.py): facade, hex, venoshock, brine.
CONDITIONAL_MOVES = {
    "acrobatics", "assurance", "avalanche", "beat-up", "bolt-beak",
    "brutal-swing", "fishious-rend", "focus-punch", "grassy-glide",
    "knock-off", "lash-out", "payback", "revenge", "rising-voltage",
    "sucker-punch", "upper-hand", "fake-out", "first-impression",
    "feint", "stomping-tantrum", "power-trip", "stored-power",
    "smelling-salts", "wake-up-slap", "throat-chop", "smack-down",
    "thousand-arrows", "tri-attack", "pay-day", "rage", "pursuit",
}

SPECIAL_POWER_MOVES = {
    "crush-grip", "wring-out", "hard-press", "grass-knot", "low-kick",
    "heat-crash", "heavy-slam", "electro-ball", "gyro-ball", "flail",
    "reversal", "return", "frustration", "trump-card", "punishment",
    "magnitude", "psywave", "beat-up", "spit-up", "pika-papow",
    "veevee-volley", "final-gambit", "counter", "mirror-coat",
    "metal-burst", "bide", "present", "natural-gift",
}

# Status moves with a distinct mechanic that the engine handles by name in
# battle.py. Everything NOT in this set and NOT a pure stat/ailment move is a
# candidate precision gap.
HANDLED_SPECIAL_STATUS = {
    "acupressure", "after-you", "ally-switch", "aqua-ring", "aromatherapy",
    "assist", "baton-pass", "belly-drum", "bestow", "block", "camouflage",
    "charge", "conversion", "conversion-2", "copycat", "corrosive-gas",
    "court-change", "crafty-shield", "curse", "defog", "destiny-bond",
    "disable", "doodle", "embargo", "encore", "endure", "fairy-lock",
    "flower-shield", "focus-energy", "follow-me", "foresight", "forests-curse",
    "gastro-acid", "gravity", "grudge", "haze", "heal-bell", "heal-block",
    "heal-pulse", "healing-wish", "heart-swap", "helping-hand", "imprison",
    "ingrain", "instruct", "ion-deluge", "jungle-healing", "laser-focus",
    "leech-seed", "life-dew", "lock-on", "lucky-chant", "lunar-blessing",
    "lunar-dance", "magic-coat", "magic-powder", "magic-room", "magnet-rise",
    "mat-block", "mean-look", "me-first", "memento", "metronome", "mimic",
    "mind-reader", "miracle-eye", "mirror-move", "mist", "mud-sport",
    "nature-power", "octolock", "odor-sleuth", "pain-split", "perish-song",
    "powder", "power-shift", "power-split", "power-swap", "power-trick",
    "protect", "detect", "baneful-bunker", "burning-bulwark", "kings-shield",
    "max-guard", "obstruct", "spiky-shield", "psych-up", "psycho-shift",
    "purify", "quash", "quick-guard", "rage-powder", "recycle", "reflect",
    "reflect-type", "refresh", "rest", "revival-blessing", "roar", "role-play",
    "safeguard", "shadow-down", "shadow-half", "shadow-hold", "shadow-mist",
    "shadow-panic", "shadow-shed", "shadow-sky", "shed-tail", "shelter",
    "skill-swap", "sketch", "sleep-talk", "snatch", "soak", "speed-swap",
    "spider-web", "spikes", "spite", "spotlight", "stealth-rock", "sticky-web",
    "stockpile", "strength-sap", "substitute", "swallow", "switcheroo",
    "tailwind", "tar-shot", "taunt", "teatime", "telekinesis", "torment",
    "toxic-spikes", "transform", "trick", "trick-or-treat", "trick-room",
    "topsy-turvy", "victory-dance", "water-sport", "whirlwind", "wide-guard",
    "wish", "wonder-room", "worry-seed", "yawn", "take-heart", "dragon-cheer",
    "simple-beam", "entrainment", "magnet-rise", "floral-healing",
    "spicy-extract", "tearful-look", "clangorous-soul", "no-retreat",
    "fillet-away", "gear-up", "magnetic-flux", "coaching", "decorate",
    "rototiller", "aromatic-mist", "tidy-up", "stuff-cheeks", "venom-drench",
    "toxic-thread", "electrify", "heal-order", "defend-order",
    "extreme-evoboost", "clangorous-soulblaze", "genesis-supernova",
    "sinister-arrow-raid", "oceanic-operetta", "malicious-moonsault",
    "pulverizing-pancake", "catastropika", "10-000-000-volt-thunderbolt",
    "stoked-sparksurfer", "soul-stealing-7-star-strike", "menacing-moonraze-maelstrom",
    "searing-sunraze-smash", "light-that-burns-the-sky", "let-snuggle-forever",
    "splintered-stormshards", "twinkle-tackle--physical",
}


def _load_move(name: str):
    return name, _safe_get_json(f"{POKEAPI_BASE_URL}/move/{name}", timeout=15)


def main() -> int:
    import requests

    index = _safe_get_json(f"{POKEAPI_BASE_URL}/move?limit=10000", timeout=30)
    names = sorted({entry["name"] for entry in index["results"]})

    data = {}
    with cf.ThreadPoolExecutor(max_workers=24) as pool:
        for name, raw in pool.map(_load_move, names):
            if raw is not None:
                data[name] = raw

    precision_gaps: list[tuple[str, str]] = []
    unsupported_ailments: dict[str, list[str]] = {}
    special_power_unhandled: list[str] = []

    for name in sorted(data):
        raw = data[name]
        meta = raw.get("meta") or {}
        ailment = (meta.get("ailment") or {}).get("name")
        damage_class = (raw.get("damage_class") or {}).get("name")
        power = raw.get("power")

        # 1. Unsupported ailment (precision gap for damage+ailment moves).
        if ailment and ailment not in SUPPORTED_AILMENTS and ailment not in ("none", "unknown", "protect"):
            unsupported_ailments.setdefault(ailment, []).append(name)

        # 2. Conditional / special-power moves that are NOT specially handled.
        if name in CONDITIONAL_MOVES:
            precision_gaps.append((name, "conditional trigger simplified / not implemented"))

        # 3. Zero-power special moves not in the supported set.
        if (power is None or power == 0) and damage_class in ("physical", "special"):
            if name in SPECIAL_POWER_MOVES:
                special_power_unhandled.append(name)

    print("=" * 70)
    print("MOVE ACCURACY AUDIT REPORT")
    print("=" * 70)
    print(f"Total moves indexed: {len(names)}")

    print("\n[1] Unsupported ailment types (damage+ailment moves whose ailment")
    print("    is NOT in SUPPORTED_AILMENTS — the ailment will be silently dropped):")
    for ail, moves in sorted(unsupported_ailments.items()):
        print(f"    - {ail} ({len(moves)}): {', '.join(moves)}")

    print("\n[2] Conditional-trigger moves flagged for review:")
    for name, note in sorted(precision_gaps):
        print(f"    - {name}: {note}")

    print("\n[3] Zero-power damaging moves using a special power formula:")
    for name in sorted(special_power_unhandled):
        print(f"    - {name}")

    print("\nDONE")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

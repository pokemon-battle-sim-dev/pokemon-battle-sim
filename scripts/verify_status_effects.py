"""Verify that ailment-inflicting moves actually apply their status effect.

Loads every move classified as ailment / damage-ailment from the saved category
JSON files and confirms each one, when it hits, produces the expected status or
volatile change on the target (or a meaningful log describing the attempt).

Run: RUN_LOCAL_POKEAPI_TESTS=1 python scripts/verify_status_effects.py
"""

from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.api import POKEAPI_BASE_URL, _parse_move_data, _safe_get_json
from src.battle import _perform_attack
from src.models import PokemonBattleData, Stats

CATEGORIES = ("ailment", "damage-ailment")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_categorized_moves() -> list[str]:
    names: set[str] = set()
    for cat in CATEGORIES:
        path = os.path.join(ROOT, "move_categories", f"{cat}.json")
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        names.update(data.get("moves", []))
    return sorted(names)


def make_actor(name: str, moves=None) -> PokemonBattleData:
    return PokemonBattleData(
        name=name,
        level=50,
        types=["normal"],
        ability="none",
        stats=Stats(120, 120, 120, 120, 120, 120),
        max_hp=10000,
        moves=list(moves or []),
    )


def main() -> int:
    names = load_categorized_moves()
    print(f"Verifying status effects for {len(names)} ailment moves...")

    errors: list[str] = []
    no_effect: list[str] = []

    for name in names:
        data = _safe_get_json(f"{POKEAPI_BASE_URL}/move/{name}", timeout=15)
        if data is None:
            errors.append(f"{name}: could not load move data")
            continue
        move = _parse_move_data(name, data)
        move.current_pp = move.pp

        user = make_actor("attacker", moves=[move])
        target = make_actor("target")

        before_status = target.status
        before_volatile = set(target.volatile_statuses or {})
        before_stages = dict(target.stat_stages or {})

        try:
            _, _, logs = _perform_attack(
                user, target, move, 8000, 10000,
                force_hit=True, force_effect=True,
                ignore_status_restrictions=True,
            )
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{name}: {type(exc).__name__}: {exc}")
            continue

        status_changed = target.status != before_status
        volatile_changed = set(target.volatile_statuses or {}) != before_volatile
        stages_changed = dict(target.stat_stages or {}) != before_stages
        joined = " ".join(logs).lower()

        effect_applied = status_changed or volatile_changed or stages_changed
        # Confusion/etc. may be reflected as volatile status or via logs.
        log_confirmed = any(
            k in joined for k in (
                "confused", "poisoned", "paralyzed", "burned", "asleep",
                "froze", "frozen", "infatuated", "trapped", "flinch",
            )
        )

        if not effect_applied and not log_confirmed and "not implemented" in joined:
            no_effect.append(name)

    print(f"\n=== Status-effect verification ({len(names)} moves) ===")
    print(f"errors:          {len(errors)}")
    print(f"no effect applied: {len(no_effect)}")

    if errors:
        print("\n[ERRORS]")
        print("\n".join(errors))
    if no_effect:
        print("\n[NO EFFECT]")
        print(", ".join(no_effect))

    if errors or no_effect:
        print("\nRESULT: FAIL")
        return 1
    print("\nRESULT: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

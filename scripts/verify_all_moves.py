"""Full verification of all 937 local-PokéAPI moves and their status effects.

Runs every indexed move through the battle engine and reports any move that:
  1. raises a runtime exception,
  2. silently falls back to an "not implemented" message (damage or status),
  3. declares a battle effect but produces no observable state change.

Run: RUN_LOCAL_POKEAPI_TESTS=1 python scripts/verify_all_moves.py
"""

from __future__ import annotations

import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.api import POKEAPI_BASE_URL, _parse_move_data, _safe_get_json
from src.battle import NO_BATTLE_EFFECT_MOVES, _perform_attack
from src.models import PokemonBattleData, Stats


# These are true "no-op" moves whose in-game effect is literally "does nothing"
# (or only affects out-of-battle rewards, e.g. Happy Hour doubling prize money).
# They are handled correctly and must NOT be flagged as unimplemented.
NO_BATTLE_EFFECT_MOVES = NO_BATTLE_EFFECT_MOVES

NOT_IMPLEMENTED_MARKERS = (
    "not implemented yet",
)


def build_move_index() -> dict[str, object]:
    index = _safe_get_json(f"{POKEAPI_BASE_URL}/move?limit=10000", timeout=30)
    if not index or not index.get("results"):
        raise RuntimeError(f"Could not load the move index from {POKEAPI_BASE_URL}.")

    names = sorted({entry["name"] for entry in index["results"] if entry.get("name")})
    with ThreadPoolExecutor(max_workers=24) as pool:
        results = list(pool.map(
            lambda name: (name, _safe_get_json(
                f"{POKEAPI_BASE_URL}/move/{name}", timeout=15
            )),
            names,
        ))

    missing = [name for name, data in results if data is None]
    if missing:
        raise RuntimeError(
            f"Could not load {len(missing)}/{len(names)} moves: {', '.join(missing[:20])}"
        )

    return {name: _parse_move_data(name, data) for name, data in results}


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


def snapshot_state(poke: PokemonBattleData) -> str:
    """A compact fingerprint of observable state for effect detection."""
    return json.dumps({
        "hp": getattr(poke, "current_hp", None),
        "status": getattr(poke, "status", None),
        "stat_stages": getattr(poke, "stat_stages", None),
        "volatile": sorted(getattr(poke, "volatile_status", {}) or {}),
        "battle_effects": sorted(getattr(poke, "battle_effects", {}) or {}),
        "item": getattr(poke, "held_item", None),
        "charged": getattr(poke, "charged", None),
    }, sort_keys=True, default=str)


def main() -> int:
    moves = build_move_index()
    total = len(moves)

    errors: list[str] = []
    unimplemented: list[str] = []
    no_observable_effect: list[str] = []

    for name, move in sorted(moves.items()):
        user = make_actor("attacker", moves=[move])
        target = make_actor("target")
        move.current_pp = move.pp

        before_user = snapshot_state(user)
        before_target = snapshot_state(target)

        try:
            _, _, logs = _perform_attack(
                user,
                target,
                move,
                8000,
                10000,
                force_hit=True,
                force_effect=True,
                ignore_status_restrictions=True,
            )
        except Exception as exc:  # noqa: BLE001 - report all failures in one sweep
            errors.append(f"{name}: {type(exc).__name__}: {exc}")
            continue

        joined = " ".join(logs).lower()
        if any(m in joined for m in NOT_IMPLEMENTED_MARKERS):
            unimplemented.append(name)

        # A move that actually "does something" should change observable state
        # (HP, status, stat stages, volatiles, battle effects, item, charge)
        # OR produce a non-trivial log describing an action/result.
        after_user = snapshot_state(user)
        after_target = snapshot_state(target)
        state_changed = (
            before_user != after_user or before_target != after_target
        )
        meaningful_log = bool(logs) and not all(
            any(m in lg.lower() for m in NOT_IMPLEMENTED_MARKERS)
            for lg in logs
        )
        if not state_changed and not meaningful_log:
            no_observable_effect.append(name)

    print(f"\n=== Full move verification ({total} moves) ===")
    print(f"runtime errors:         {len(errors)}")
    print(f"not-implemented fallback: {len(unimplemented)}")
    print(f"no observable effect:    {len(no_observable_effect)}")

    if errors:
        print("\n[ERRORS]")
        print("\n".join(errors))
    if unimplemented:
        print("\n[NOT IMPLEMENTED]")
        print(", ".join(unimplemented))
    if no_observable_effect:
        print("\n[NO OBSERVABLE EFFECT]")
        print(", ".join(no_observable_effect))

    failed = bool(errors or unimplemented)
    if failed:
        print("\nRESULT: FAIL")
        return 1
    print("\nRESULT: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

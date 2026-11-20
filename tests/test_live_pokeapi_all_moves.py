"""Opt-in sweep that executes every move exposed by the local PokéAPI.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q -s
tests/test_live_pokeapi_all_moves.py``.
"""

from __future__ import annotations

import os
import unittest
from concurrent.futures import ThreadPoolExecutor

from src.api import POKEAPI_BASE_URL, _parse_move_data, _safe_get_json
from src.battle import _perform_attack
from src.models import PokemonBattleData, Stats


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class LocalPokeAPIAllMovesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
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
            preview = ", ".join(missing[:20])
            raise RuntimeError(
                f"Could not load {len(missing)}/{len(names)} move records from "
                f"{POKEAPI_BASE_URL}: {preview}"
            )

        cls.moves = {
            name: _parse_move_data(name, data)
            for name, data in results
        }

    def test_every_indexed_move_parses_and_executes(self):
        """Ensure every indexed move parses and executes without error."""
        errors = []
        unimplemented = []
        unsupported_status = []

        for name, move in self.moves.items():
            user = PokemonBattleData(
                name="attacker",
                level=50,
                types=["normal"],
                ability="none",
                stats=Stats(100, 120, 100, 120, 100, 100),
                max_hp=10000,
                moves=[move],
            )
            target = PokemonBattleData(
                name="target",
                level=50,
                types=["normal"],
                ability="none",
                stats=Stats(100, 100, 100, 100, 100, 100),
                max_hp=10000,
                moves=[],
            )
            move.current_pp = move.pp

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
            except Exception as exc:  # Report all failures in one sweep.
                errors.append(f"{name}: {type(exc).__name__}: {exc}")
                continue

            joined_logs = " ".join(logs).lower()
            if "not implemented yet" in joined_logs:
                unimplemented.append(name)
            if "effect is not implemented yet" in joined_logs:
                unsupported_status.append(name)

        print(
            f"\nLocal PokéAPI move sweep: {len(self.moves)} moves; "
            f"runtime errors={len(errors)}; unsupported damage effects={len(unimplemented)}; "
            f"unsupported status effects={len(unsupported_status)}"
        )
        if unimplemented:
            print("Unsupported damage moves: " + ", ".join(unimplemented))
        if unsupported_status:
            print("Unsupported status moves: " + ", ".join(unsupported_status))
        self.assertEqual(errors, [], "Some API moves failed during battle resolution.")


if __name__ == "__main__":
    unittest.main()

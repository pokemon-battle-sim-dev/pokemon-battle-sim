"""Diagnose the local PokéAPI by auditing every Pokémon and referenced move.

Fetches the full Pokémon index, then checks each Pokémon for the required base
stats, types, abilities, and move references, and each referenced move for its
type and damage class. Results are written to ``api_audit_report.json`` in the
project root and summarized on stdout.

Run from the project root: ``python scripts/check_pokemon_api.py``.
"""

import os
import json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Dict, List, Optional, Tuple

import requests
from dotenv import load_dotenv


# ==========================================
# Configuration
# ==========================================

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

BASE_URL = os.getenv(
    "POKEAPI_BASE_URL",
    "http://localhost/api/v2"
).rstrip("/")

PAGE_SIZE = 200
MAX_WORKERS = 6
TIMEOUT = (3, 15)

REQUIRED_STATS = {
    "hp",
    "attack",
    "defense",
    "special-attack",
    "special-defense",
    "speed",
}


# ==========================================
# HTTP helper
# ==========================================

def get_json(path: str) -> Tuple[Optional[Any], Optional[str]]:
    """Fetch ``path`` from the PokéAPI and return ``(data, error)``.

    Returns ``(None, error_message)`` on any HTTP or JSON-decoding failure so
    callers can report the problem without raising.
    """
    url = f"{BASE_URL}/{path.lstrip('/')}"

    try:
        response = requests.get(url, timeout=TIMEOUT)
        response.raise_for_status()
        return response.json(), None

    except (requests.RequestException, ValueError) as exc:
        return None, str(exc)


# ==========================================
# Fetch all Pokémon names
# ==========================================

def fetch_all_pokemon() -> Tuple[List[str], Optional[int]]:
    """Paginate the PokéAPI index and return ``(unique_names, reported_count)``."""
    print(f"API Base URL: {BASE_URL}")
    print("Fetching Pokémon index...")

    names = []
    offset = 0
    reported_count = None

    while True:

        data, error = get_json(
            f"pokemon?limit={PAGE_SIZE}&offset={offset}"
        )

        if error:
            raise RuntimeError(
                f"Cannot fetch Pokémon index: {error}"
            )

        if reported_count is None:
            reported_count = data.get("count")

        results = data.get("results") or []

        if not results:
            break

        names.extend(
            item["name"]
            for item in results
            if item.get("name")
        )

        print(
            f"Index loaded: {len(names)}"
            f"/{reported_count if reported_count is not None else '?'}"
        )

        if not data.get("next"):
            break

        offset += len(results)

    return list(dict.fromkeys(names)), reported_count


# ==========================================
# Check individual Pokémon
# ==========================================

def check_pokemon(name: str) -> Dict[str, Any]:
    """Audit a single Pokémon's record and return ``{name, errors, moves}``."""
    data, error = get_json(f"pokemon/{name}")

    if error:
        return {
            "name": name,
            "errors": [f"HTTP/API error: {error}"],
            "moves": [],
        }

    errors = []

    # Check basic information
    if not data.get("name"):
        errors.append("Missing name")

    # Check six base stats
    stats = data.get("stats")

    if not isinstance(stats, list):
        errors.append("Invalid stats")
    else:
        stat_names = {
            (item.get("stat") or {}).get("name")
            for item in stats
        }

        missing_stats = REQUIRED_STATS - stat_names

        if missing_stats:
            errors.append(
                f"Missing stats: {sorted(missing_stats)}"
            )

        for item in stats:
            if item.get("base_stat") is None:
                errors.append("Stat has null base_stat")
                break

    # Check types
    types = data.get("types")

    if not isinstance(types, list) or not types:
        errors.append("Missing types")

    # Check abilities
    abilities = data.get("abilities")

    if not isinstance(abilities, list) or not abilities:
        errors.append("Missing abilities")

    # Check moves and collect move names
    moves_data = data.get("moves")

    move_names = []

    if not isinstance(moves_data, list):
        errors.append("Invalid moves list")
    else:
        for item in moves_data:
            move_name = (
                (item.get("move") or {}).get("name")
            )

            if move_name:
                move_names.append(move_name)
            else:
                errors.append("Invalid move reference")

    return {
        "name": name,
        "errors": errors,
        "moves": move_names,
    }


# ==========================================
# Check individual Move
# ==========================================

def check_move(name: str) -> Dict[str, Any]:
    """Audit a single move's record and return ``{name, errors}``."""
    data, error = get_json(f"move/{name}")

    if error:
        return {
            "name": name,
            "errors": [f"HTTP/API error: {error}"],
        }

    errors = []

    if not data.get("name"):
        errors.append("Missing name")

    # Type and damage class should be available
    move_type = data.get("type") or {}
    damage_class = data.get("damage_class") or {}

    if not move_type.get("name"):
        errors.append("Missing move type")

    if not damage_class.get("name"):
        errors.append("Missing damage class")

    # meta can legitimately be null
    meta = data.get("meta") or {}

    if not isinstance(meta, dict):
        errors.append("Invalid meta")

    return {
        "name": name,
        "errors": errors,
    }


# ==========================================
# Parallel audit
# ==========================================

def run_checks(items: List[str], check_function, label: str) -> List[Dict[str, Any]]:
    """Run ``check_function`` over ``items`` in parallel and collect results."""
    results = []

    print(f"\nChecking {label}: {len(items)} items")

    with ThreadPoolExecutor(
        max_workers=MAX_WORKERS
    ) as executor:

        futures = {
            executor.submit(check_function, item): item
            for item in items
        }

        for index, future in enumerate(
            as_completed(futures), 1
        ):

            try:
                result = future.result()
            except Exception as exc:
                result = {
                    "name": futures[future],
                    "errors": [str(exc)],
                }

            results.append(result)

            if index % 100 == 0 or index == len(items):
                print(
                    f"{label}: {index}/{len(items)} checked"
                )

    return results


# ==========================================
# Main
# ==========================================

def main() -> None:
    """Run the full Pokémon and move audit and write the JSON report."""
    pokemon_names, reported_count = fetch_all_pokemon()

    if not pokemon_names:
        print("\nERROR: No Pokémon found!")
        return

    print("\n========== Pokémon Audit ==========")

    pokemon_results = run_checks(
        pokemon_names,
        check_pokemon,
        "Pokemon",
    )

    # Collect every unique move referenced by Pokémon
    all_moves = set()

    for result in pokemon_results:
        all_moves.update(result.get("moves", []))

    move_names = sorted(all_moves)

    print("\n========== Move Audit ==========")

    move_results = run_checks(
        move_names,
        check_move,
        "Move",
    )

    # Collect failures
    pokemon_failures = [
        r for r in pokemon_results
        if r["errors"]
    ]

    move_failures = [
        r for r in move_results
        if r["errors"]
    ]

    pokemon_passed = (
        len(pokemon_results) - len(pokemon_failures)
    )

    move_passed = (
        len(move_results) - len(move_failures)
    )

    report = {
        "base_url": BASE_URL,
        "reported_pokemon_count": reported_count,
        "pokemon": {
            "total": len(pokemon_results),
            "passed": pokemon_passed,
            "failed": pokemon_failures,
        },
        "moves": {
            "total": len(move_results),
            "passed": move_passed,
            "failed": move_failures,
        },
    }

    report_path = (
        PROJECT_ROOT / "api_audit_report.json"
    )

    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(
            report,
            f,
            ensure_ascii=False,
            indent=2,
        )

    # Summary
    print("\n" + "=" * 45)
    print("           API AUDIT SUMMARY")
    print("=" * 45)

    print(
        f"Pokemon: {pokemon_passed}/{len(pokemon_results)} passed"
    )

    print(
        f"Moves:   {move_passed}/{len(move_results)} passed"
    )

    if reported_count is not None:
        print(f"API reported Pokemon count: {reported_count}")

    print("\nPokemon failures:")

    for item in pokemon_failures[:20]:
        print(f"  {item['name']}: {item['errors']}")

    print("\nMove failures:")

    for item in move_failures[:20]:
        print(f"  {item['name']}: {item['errors']}")

    print(f"\nFull report saved to: {report_path}")

    if not pokemon_failures and not move_failures:
        print("\nSUCCESS: All tested data passed!")
    else:
        print("\nWARNING: Some data failed. Check the report.")


if __name__ == "__main__":
    main()

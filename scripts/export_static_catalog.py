"""Export a compact static Pokédex catalog JSON for offline-first frontend loading.

Reads the local backend disk cache (``~/.pokemon_battle_sim_pokedex.json``) if
present, or fetches from the configured local PokéAPI when ``--fetch`` is passed,
attaches ``TYPE_CHART`` from ``src.damage``, and writes a minified JSON file to
``frontend/public/data/catalog.json`` matching the TypeScript ``PokedexCatalog``
contract.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.api import POKEAPI_BASE_URL, load_pokedex_catalog  # noqa: E402
from src.damage import TYPE_CHART  # noqa: E402
from src.models import Move  # noqa: E402

DEFAULT_CACHE = Path.home() / ".pokemon_battle_sim_pokedex.json"
DEFAULT_OUT = ROOT / "frontend" / "public" / "data" / "catalog.json"


def _load_source(cache_path: Path, force_fetch: bool, limit: int) -> dict:
    if not force_fetch and cache_path.exists():
        raw = json.loads(cache_path.read_text(encoding="utf-8"))
        if raw.get("names") and raw.get("pokemon") and raw.get("moves"):
            return {
                "names": raw["names"],
                "pokemon": raw["pokemon"],
                "moves": raw["moves"],
                "missing_pokemon": raw.get("missing_pokemon", []),
                "missing_moves": raw.get("missing_moves", []),
            }
    catalog = load_pokedex_catalog(limit=limit, base_url=POKEAPI_BASE_URL)
    return {
        "names": catalog["names"],
        "pokemon": catalog["pokemon"],
        "moves": {
            k: (v.to_dict() if isinstance(v, Move) else v)
            for k, v in catalog["moves"].items()
        },
        "missing_pokemon": catalog.get("missing_pokemon", []),
        "missing_moves": catalog.get("missing_moves", []),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--limit", type=int, default=151)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()

    payload = _load_source(args.cache, args.fetch, args.limit)
    payload["type_chart"] = TYPE_CHART

    args.out.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), sort_keys=False)
    args.out.write_text(text, encoding="utf-8")
    print(
        f"Exported {len(payload['names'])} pokemon, {len(payload['moves'])} moves "
        f"-> {args.out} ({len(text.encode('utf-8')):,} bytes)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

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

from src.api import POKEDEX_FULL_LIMIT, POKEAPI_BASE_URL, load_pokedex_catalog  # noqa: E402
from src.damage import TYPE_CHART  # noqa: E402
from src.models import Move  # noqa: E402

DEFAULT_CACHE = Path.home() / ".pokemon_battle_sim_pokedex.json"
DEFAULT_OUT = ROOT / "frontend" / "public" / "data" / "catalog.json"


def _load_source(cache_path: Path, force_fetch: bool, limit: int) -> tuple[dict, bool]:
    """Return ``(payload, from_cache)``.

    A disk cache built for a smaller limit (for example the old 151-species
    snapshot) is not reused: it would silently bake an incomplete Pokédex into
    the frontend bundle. When that happens the catalog is rebuilt from the
    local PokéAPI instead.
    """
    if not force_fetch and cache_path.exists():
        raw = json.loads(cache_path.read_text(encoding="utf-8"))
        cached_names = raw.get("names") or []
        if (
            len(cached_names) >= limit
            and raw.get("pokemon")
            and raw.get("moves")
        ):
            return (
                {
                    "names": cached_names,
                    "pokemon": raw["pokemon"],
                    "moves": raw["moves"],
                    "missing_pokemon": raw.get("missing_pokemon", []),
                    "missing_moves": raw.get("missing_moves", []),
                },
                True,
            )
    catalog = load_pokedex_catalog(limit=limit, base_url=POKEAPI_BASE_URL)
    return (
        {
            "names": catalog["names"],
            "pokemon": catalog["pokemon"],
            "moves": {
                k: (v.to_dict() if isinstance(v, Move) else v)
                for k, v in catalog["moves"].items()
            },
            "missing_pokemon": catalog.get("missing_pokemon", []),
            "missing_moves": catalog.get("missing_moves", []),
        },
        False,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--limit", type=int, default=POKEDEX_FULL_LIMIT)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument(
        "--refresh-cache",
        action="store_true",
        help="Also write the freshly built catalog back to --cache so the backend reuses it",
    )
    args = parser.parse_args()

    payload, from_cache = _load_source(args.cache, args.fetch, args.limit)
    payload["type_chart"] = TYPE_CHART
    if args.refresh_cache and not from_cache:
        args.cache.parent.mkdir(parents=True, exist_ok=True)
        args.cache.write_text(
            json.dumps(payload, ensure_ascii=False), encoding="utf-8"
        )
        print(f"Refreshed backend disk cache -> {args.cache}")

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

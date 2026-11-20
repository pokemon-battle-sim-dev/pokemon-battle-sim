"""Download Pokémon thumbnail sprites into assets/pokemon_thumbnails.

These thumbnails are the classic 96x96 pixel front sprites served by the
PokeAPI sprite repository. They are far smaller than the official artwork in
assets/pokemon (a few KB versus ~200 KB), so they are ideal for rendering the
build pool and party as compact base64 data URIs without bloating the custom
component payload.

By default, downloads the first 151 Pokémon to match the existing
assets/pokemon artwork. Use --all to download every Pokémon in the PokéAPI
index, or --limit N to choose a limit.
"""

from __future__ import annotations

import argparse
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Optional

import requests

BASE_URL = "https://pokeapi.co/api/v2"
SPRITES_BASE_URL = (
    "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon"
)
PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = PROJECT_ROOT / "assets" / "pokemon_thumbnails"
USER_AGENT = "PokemonBattleSimulator/1.0 (local thumbnail downloader)"


def get_json(url: str, retries: int = 3) -> dict:
    last_error: Optional[Exception] = None
    for attempt in range(retries):
        try:
            response = requests.get(
                url,
                timeout=(5, 20),
                headers={"User-Agent": USER_AGENT},
            )
            response.raise_for_status()
            return response.json()
        except (requests.RequestException, ValueError) as exc:
            last_error = exc
            print(f"[RETRY {attempt + 1}/{retries}] {url}: {exc}")
    raise RuntimeError(f"Unable to fetch JSON from {url}: {last_error}")


def get_pokemon_index(limit: Optional[int]) -> list[tuple[str, int]]:
    """Return (name, Pokédex ID) pairs from the PokéAPI index."""
    page_size = 200
    offset = 0
    items: list[tuple[str, int]] = []

    while limit is None or len(items) < limit:
        request_limit = page_size if limit is None else min(page_size, limit - len(items))
        data = get_json(f"{BASE_URL}/pokemon?limit={request_limit}&offset={offset}")
        results = data.get("results") or []

        if not results:
            break

        for item in results:
            name = item.get("name")
            url = item.get("url", "")
            match = re.search(r"/pokemon/(\d+)/?$", url)
            if name and match:
                items.append((name, int(match.group(1))))

        print(f"[INDEX] Collected {len(items)} Pokémon")
        offset += len(results)

        if not data.get("next"):
            break

    return items[:limit] if limit is not None else items


def existing_image(name: str) -> Optional[Path]:
    for suffix in (".png", ".jpg", ".jpeg", ".webp"):
        path = OUTPUT_DIR / f"{name}{suffix}"
        if path.is_file() and path.stat().st_size > 0:
            return path
    return None


def download_one(item: tuple[str, int], overwrite: bool) -> tuple[str, str]:
    name, pokemon_id = item
    if not overwrite:
        existing = existing_image(name)
        if existing:
            return name, f"SKIP (already exists: {existing.name})"

    # The classic front sprite is the small pixel-art thumbnail. Its filename is
    # keyed by the same Pokédex ID used for the official artwork, so a given
    # name always resolves to the same Pokémon in both asset directories.
    url = f"{SPRITES_BASE_URL}/{pokemon_id}.png"

    try:
        response = requests.get(
            url,
            timeout=(5, 25),
            headers={"User-Agent": USER_AGENT},
        )
        response.raise_for_status()
        content_type = response.headers.get("Content-Type", "").split(";", 1)[0]
        if not content_type.startswith("image/"):
            return name, f"FAILED (unexpected content type: {content_type or 'missing'})"

        content = response.content
        if not content:
            return name, "FAILED (empty image response)"

        output_path = OUTPUT_DIR / f"{name}.png"
        temp_path = output_path.with_suffix(".png.tmp")
        temp_path.write_bytes(content)
        temp_path.replace(output_path)
        return name, f"OK ({len(content)} bytes)"

    except requests.RequestException as exc:
        return name, f"FAILED ({exc})"


def main() -> None:
    parser = argparse.ArgumentParser(description="Download local Pokémon thumbnails.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--limit",
        type=int,
        default=151,
        help="Number of Pokémon to download (default: 151).",
    )
    group.add_argument(
        "--all",
        action="store_true",
        help="Download every Pokémon in the PokéAPI index.",
    )
    parser.add_argument("--workers", type=int, default=6, help="Concurrent downloads (default: 6).")
    parser.add_argument("--overwrite", action="store_true", help="Replace already downloaded thumbnails.")
    args = parser.parse_args()

    limit = None if args.all else args.limit
    if limit is not None and limit < 1:
        parser.error("--limit must be greater than 0; use --all for the full index.")
    if args.workers < 1:
        parser.error("--workers must be at least 1.")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    print(f"PokéAPI index: {BASE_URL}")
    print(f"Output directory: {OUTPUT_DIR}")
    pokemon = get_pokemon_index(limit)
    if not pokemon:
        raise SystemExit("No Pokémon found. Check access to PokéAPI.")

    print(f"\nDownloading {len(pokemon)} thumbnail(s)...\n")
    results: list[tuple[str, str]] = []
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        futures = [executor.submit(download_one, item, args.overwrite) for item in pokemon]
        for future in as_completed(futures):
            try:
                result = future.result()
            except Exception as exc:  # keep the batch running if one task fails
                result = ("<unknown>", f"FAILED ({exc})")
            results.append(result)
            print(f"[{len(results)}/{len(pokemon)}] {result[0]}: {result[1]}")

    succeeded = sum(status.startswith(("OK", "SKIP")) for _, status in results)
    failed = [(name, status) for name, status in results if status.startswith("FAILED")]
    print("\n========== DOWNLOAD SUMMARY ==========")
    print(f"Total: {len(pokemon)}")
    print(f"Downloaded or already present: {succeeded}")
    print(f"Failed: {len(failed)}")
    print(f"Saved to: {OUTPUT_DIR}")
    if failed:
        print("Failures:")
        for name, status in failed:
            print(f"  {name}: {status}")


if __name__ == "__main__":
    main()

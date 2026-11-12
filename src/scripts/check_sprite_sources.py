"""Diagnose local Pokémon sprite paths and public PokéAPI/image-host access.

Run from the project root:
    python scripts/check_sprite_sources.py
"""
from __future__ import annotations

from pathlib import Path
import os
import sys

import requests

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_DIRS = [
    PROJECT_ROOT / "assets" / "pokemon_optimized",
    PROJECT_ROOT / "assets" / "pokemon",
]
API_URL = "https://pokeapi.co/api/v2/pokemon/pikachu"
HEADERS = {"User-Agent": "PokemonBattleSimulator/1.0 (sprite diagnostics)"}


def inspect_local() -> None:
    print("\n========== LOCAL SPRITE CHECK ==========")
    print(f"Current working directory: {Path.cwd()}")
    print(f"Script project root:       {PROJECT_ROOT}")

    for folder in ASSET_DIRS:
        print(f"\nFolder: {folder}")
        print(f"Exists: {folder.is_dir()}")
        if folder.is_dir():
            files = [p for p in folder.iterdir() if p.is_file()]
            print(f"Image files: {len(files)}")
            print("First 10 files:")
            for item in files[:10]:
                print(f"  {item.name}")
            for suffix in (".webp", ".png", ".jpg", ".jpeg"):
                candidate = folder / f"pikachu{suffix}"
                if candidate.is_file():
                    print(f"Pikachu found: {candidate} ({candidate.stat().st_size} bytes)")

    found = []
    for folder in ASSET_DIRS:
        if folder.is_dir():
            found.extend(
                p for p in folder.iterdir()
                if p.is_file() and p.stem.lower() == "pikachu"
            )
    print(f"\nPikachu local match count: {len(found)}")
    if not found:
        print("RESULT: Local lookup cannot find pikachu in this project's expected asset folders.")
        print("Check whether assets were downloaded into a different project folder, or whether filenames use Pokédex IDs.")
    else:
        print("RESULT: Local Pikachu image exists.")


def inspect_online() -> None:
    print("\n========== ONLINE SPRITE CHECK ==========")
    session = requests.Session()
    print(f"HTTP_PROXY configured:  {bool(os.environ.get('HTTP_PROXY'))}")
    print(f"HTTPS_PROXY configured: {bool(os.environ.get('HTTPS_PROXY'))}")

    try:
        response = session.get(API_URL, timeout=(5, 20), headers=HEADERS)
        print(f"PokéAPI status:          {response.status_code}")
        response.raise_for_status()
        data = response.json()
    except Exception as exc:
        print(f"PokéAPI request FAILED:  {type(exc).__name__}: {exc}")
        return

    sprites = data.get("sprites") or {}
    artwork = ((sprites.get("other") or {}).get("official-artwork") or {})
    candidates = [artwork.get("front_default"), sprites.get("front_default")]
    candidates = list(dict.fromkeys(url for url in candidates if url))
    print(f"Sprite URLs returned:    {len(candidates)}")
    for url in candidates:
        print(f"  {url}")

    if not candidates:
        print("RESULT: PokéAPI responded, but returned no usable sprite URL for Pikachu.")
        return

    for url in candidates:
        try:
            image_response = session.get(url, timeout=(5, 25), headers=HEADERS)
            content_type = image_response.headers.get("Content-Type", "")
            print(f"Image host status:       {image_response.status_code}")
            print(f"Image content type:      {content_type}")
            image_response.raise_for_status()
            if not content_type.lower().startswith("image/"):
                print("Image download rejected: response is not an image.")
                continue
            print(f"Image bytes:             {len(image_response.content)}")
            print("RESULT: Online image download succeeded.")
            return
        except Exception as exc:
            print(f"Image URL FAILED:        {type(exc).__name__}: {exc}")

    print("RESULT: PokéAPI metadata worked, but all image downloads failed.")


def main() -> int:
    print("Pokémon Sprite Diagnostics")
    print(f"Python: {sys.executable}")
    inspect_local()
    inspect_online()
    print("\n========== END ==========")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

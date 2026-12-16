"""Download Generation-5 style battle sprites (front + back) for the 151
Kanto Pokémon and store them under src/assets/pokemon_sprites/.

The sprites come from the official PokeAPI/sprites repository (the same pixel
sprites pokemonbuilder.app uses), fetched via the local PokéAPI's sprites
field so URLs are authoritative. Files are named by Pokémon name (matching the
existing src/assets/pokemon/*.png convention), NOT numeric id, so the frontend
can resolve them with its existing name-normalization helper.

Usage (from repo root):
    python scripts/fetch_battle_sprites.py
"""
from __future__ import annotations

import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
POKEAPI = os.getenv("POKEAPI_BASE_URL", "http://localhost/api/v2").rstrip("/")
OUT_FRONT = os.path.join(ROOT, "src", "assets", "pokemon_sprites", "front")
OUT_BACK = os.path.join(ROOT, "src", "assets", "pokemon_sprites", "back")

HEADERS = {"User-Agent": "PokemonBattleSimulator/1.0 (sprite fetcher)"}


def fetch_json(url: str, timeout: int = 30):
    r = requests.get(url, timeout=timeout, headers=HEADERS)
    r.raise_for_status()
    return r.json()


def download(url: str, path: str, timeout: int = 60) -> bool:
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return True  # already present
    r = requests.get(url, timeout=timeout, headers=HEADERS)
    if r.status_code != 200:
        return False
    with open(path, "wb") as f:
        f.write(r.content)
    return True


def main() -> None:
    os.makedirs(OUT_FRONT, exist_ok=True)
    os.makedirs(OUT_BACK, exist_ok=True)

    index = fetch_json(f"{POKEAPI}/pokemon?limit=151")
    names = [p["name"] for p in index["results"] if p.get("name")]
    print(f"共 {len(names)} 只宝可梦待处理")

    def one(name: str):
        data = fetch_json(f"{POKEAPI}/pokemon/{name}")
        sprites = data.get("sprites", {})
        front = sprites.get("front_default")
        back = sprites.get("back_default")
        # Prefer the gen-5 black-white sprite for the "battle" look if present;
        # otherwise fall back to front_default/back_default.
        gen5 = (
            sprites.get("versions", {})
            .get("generation-v", {})
            .get("black-white", {})
        )
        front = (gen5.get("front_default")) or front
        back = (gen5.get("back_default")) or back
        ok_front = front and download(front, os.path.join(OUT_FRONT, f"{name}.png"))
        ok_back = back and download(back, os.path.join(OUT_BACK, f"{name}.png"))
        return name, ok_front, ok_back

    missing_f = []
    missing_b = []
    with ThreadPoolExecutor(max_workers=12) as ex:
        futs = {ex.submit(one, n): n for n in names}
        done = 0
        for fut in as_completed(futs):
            name, ok_f, ok_b = fut.result()
            done += 1
            if not ok_f:
                missing_f.append(name)
            if not ok_b:
                missing_b.append(name)
            if done % 25 == 0 or done == len(names):
                print(f"  进度 {done}/{len(names)}")

    nf = sum(1 for _ in os.listdir(OUT_FRONT) if _.endswith(".png"))
    nb = sum(1 for _ in os.listdir(OUT_BACK) if _.endswith(".png"))
    print(f"\n完成：front={nf}, back={nb}")
    if missing_f:
        print(f"缺少 front sprite ({len(missing_f)}): {', '.join(missing_f)}")
    if missing_b:
        print(f"缺少 back sprite ({len(missing_b)}): {', '.join(missing_b)}")


if __name__ == "__main__":
    main()

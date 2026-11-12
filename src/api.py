"""
AI-GENERATED FILE: api.py
Purpose: Live data integration with PokéAPI.
"""

from __future__ import annotations

import os
import random
from typing import Dict, List, Optional

import requests
from dotenv import load_dotenv

from src.models import Move, PokemonBattleData, Stats

load_dotenv()

# 游戏数据：使用本地 PokéAPI
POKEAPI_BASE_URL = os.getenv(
    "POKEAPI_BASE_URL",
    "http://localhost/api/v2"
).rstrip("/")

# 图片信息：只使用在线 PokéAPI
SPRITE_API_BASE_URL = "https://pokeapi.co/api/v2"




def get_pokemon_sprite_image(name: str) -> Optional[bytes]:
    """Fetch a Pokémon image from public PokéAPI and return its bytes.

    Uses timeouts matching the successful standalone diagnostic test
    and tries both official artwork and the default sprite.
    """
    name = name.strip().lower()
    api_url = f"{SPRITE_API_BASE_URL}/pokemon/{name}"

    headers = {
        "User-Agent": "PokemonBattleSimulator/1.0 (sprite loader)",
        "Accept": "application/json,image/*,*/*",
    }

    try:
        print(f"[SPRITE API REQUEST] {api_url}")

        response = requests.get(
            api_url,
            timeout=(5, 20),
            headers=headers,
        )

        print(f"[SPRITE API RESPONSE] status={response.status_code}")

        response.raise_for_status()
        data = response.json()

    except requests.Timeout as exc:
        print(f"[SPRITE API TIMEOUT] {name}: {exc}")
        return None

    except requests.RequestException as exc:
        print(f"[SPRITE API NETWORK ERROR] {name}: {exc}")
        return None

    except ValueError as exc:
        print(f"[SPRITE API JSON ERROR] {name}: {exc}")
        return None

    sprites = data.get("sprites") or {}
    other = sprites.get("other") or {}
    artwork = other.get("official-artwork") or {}

    urls = [
        artwork.get("front_default"),
        sprites.get("front_default"),
    ]

    urls = list(dict.fromkeys(url for url in urls if url))

    if not urls:
        print(f"[SPRITE URL MISSING] {name}")
        return None

    for image_url in urls:
        try:
            print(f"[SPRITE DOWNLOAD] {name}: {image_url}")

            image_response = requests.get(
                image_url,
                timeout=(5, 25),
                headers=headers,
            )

            content_type = image_response.headers.get("Content-Type", "")

            print(
                f"[SPRITE IMAGE RESPONSE] status={image_response.status_code}, "
                f"content_type={content_type}"
            )

            image_response.raise_for_status()

            if not content_type.lower().startswith("image/"):
                print(f"[SPRITE INVALID CONTENT] {name}: {content_type}")
                continue

            image_bytes = image_response.content

            if image_bytes:
                print(f"[SPRITE SUCCESS] {name}: {len(image_bytes)} bytes")
                return image_bytes

        except requests.Timeout as exc:
            print(f"[SPRITE DOWNLOAD TIMEOUT] {name}: {exc}")

        except requests.RequestException as exc:
            print(f"[SPRITE DOWNLOAD ERROR] {name}: {exc}")

    print(f"[SPRITE FAILED] All image URLs failed for {name}")
    return None



def _safe_get_json(url: str, timeout: int = 12) -> Optional[Dict]:
    """GET JSON with basic error handling."""
    try:
        resp = requests.get(url, timeout=timeout)
        if resp.status_code == 200:
            return resp.json()
        return None
    except (requests.RequestException, ValueError):
        return None

def _get_sprite_url(name: str) -> Optional[str]:
    """Fetch sprite URL from the public PokéAPI.

    Return None if the public API or image server is unavailable.
    """
    data = _safe_get_json(
        f"{SPRITE_API_BASE_URL}/pokemon/{name.lower()}",
        timeout=5
    )

    if not data:
        return None

    sprites = data.get("sprites", {})

    official = (
        sprites.get("other", {})
        .get("official-artwork", {})
        .get("front_default")
    )

    sprite_url = official or sprites.get("front_default")

    if not sprite_url:
        return None

    # 检查图片服务器是否真的可以访问
    try:
        with requests.get(sprite_url, timeout=5, stream=True) as resp:
            if (
                resp.status_code == 200
                and resp.headers.get("Content-Type", "").startswith("image/")
            ):
                return sprite_url
    except requests.RequestException:
        pass

    return None


def get_pokemon_choices(limit: int = 151) -> List[str]:
    """Return a list of Pokémon names for selection."""
    data = _safe_get_json(f"{POKEAPI_BASE_URL}/pokemon?limit={limit}")
    if not data or "results" not in data:
        return []
    return sorted([p["name"] for p in data["results"]])


def _parse_stats(stat_entries: List[Dict], randomize_ivs: bool, nature_style: str) -> Stats:
    """Parse base stats and apply optional random variation + nature style."""
    mapping = {s["stat"]["name"]: s["base_stat"] for s in stat_entries}

    hp = int(mapping.get("hp", 50))
    attack = int(mapping.get("attack", 50))
    defense = int(mapping.get("defense", 50))
    sp_attack = int(mapping.get("special-attack", 50))
    sp_defense = int(mapping.get("special-defense", 50))
    speed = int(mapping.get("speed", 50))

    if randomize_ivs:
        def jitter(v: int) -> int:
            return max(1, int(v * random.uniform(0.9, 1.1)))

        hp, attack, defense, sp_attack, sp_defense, speed = (
            jitter(hp), jitter(attack), jitter(defense), jitter(sp_attack), jitter(sp_defense), jitter(speed)
        )

    if nature_style == "offense (+Atk, -Def)":
        attack = int(attack * 1.1)
        defense = int(defense * 0.9)
    elif nature_style == "defense (+Def, -SpA)":
        defense = int(defense * 1.1)
        sp_attack = int(sp_attack * 0.9)
    elif nature_style == "speed (+Spe, -SpD)":
        speed = int(speed * 1.1)
        sp_defense = int(sp_defense * 0.9)
    elif nature_style == "special (+SpA, -Atk)":
        sp_attack = int(sp_attack * 1.1)
        attack = int(attack * 0.9)

    return Stats(hp=hp, attack=attack, defense=defense, sp_attack=sp_attack, sp_defense=sp_defense, speed=speed)


def _compute_max_hp(base_hp: int, level: int = 50) -> int:
    """Simplified HP formula."""
    return max(10, int((2 * base_hp * level) / 100) + level + 10)


def _parse_move(move_name: str) -> Optional[Move]:
    """Fetch and parse a move from PokéAPI."""
    data = _safe_get_json(f"{POKEAPI_BASE_URL}/move/{move_name}")
    if not data:
        return None

    power = data.get("power") or 0
    accuracy = data.get("accuracy") or 100
    pp = data.get("pp") or 10
    move_type = (data.get("type") or {}).get("name", "normal")

    damage_class = (
        data.get("damage_class") or {}
    ).get("name", "status")
    effect_chance = data.get("effect_chance")

    effect_entries = []
    for e in data.get("effect_entries") or []:
        if e.get("language", {}).get("name") == "en":
            effect_entries.append(e.get("short_effect", ""))

    stat_changes = {}
    for sc in data.get("stat_changes") or []:
        stat_name = sc.get("stat", {}).get("name", "")
        change = sc.get("change", 0)
        if stat_name in {"attack", "defense", "special-attack", "special-defense", "speed"}:
            normalized = (
                "sp_attack" if stat_name == "special-attack"
                else "sp_defense" if stat_name == "special-defense"
                else stat_name
            )
            stat_changes[normalized] = change

    # Meta information can be null in PokéAPI
    meta = data.get("meta")

    if not isinstance(meta, dict):
        meta = {}

    ailment_data = meta.get("ailment")

    if not isinstance(ailment_data, dict):
        ailment_data = {}

    ailment = ailment_data.get("name")
    ailment_chance = meta.get("ailment_chance")

    return Move(
        name=move_name,
        power=power,
        accuracy=accuracy,
        pp=pp,
        current_pp=pp,
        move_type=move_type,
        damage_class=damage_class,
        effect_chance=effect_chance,
        effect_entries=effect_entries,
        stat_changes=stat_changes,
        ailment=ailment,
        ailment_chance=ailment_chance,
    )


def _select_reasonable_moves(pokemon_data: Dict, count: int = 4) -> List[str]:
    """Select candidate moves from learned moves."""
    moves_data = pokemon_data.get("moves", [])
    if not moves_data:
        return ["tackle"]

    level_up = []
    fallback = []
    for m in moves_data:
        name = m.get("move", {}).get("name")
        details = m.get("version_group_details", [])
        if not name:
            continue
        fallback.append(name)
        for d in details:
            if d.get("move_learn_method", {}).get("name") == "level-up":
                level_up.append(name)
                break

    pool = list(dict.fromkeys(level_up if len(level_up) >= count else fallback))
    random.shuffle(pool)

    chosen = []
    for mv in pool:
        if len(chosen) >= count:
            break
        chosen.append(mv)

    while len(chosen) < count:
        chosen.append("tackle")

    return chosen[:count]


def get_pokemon_details(
    name: str,
    randomize_ivs: bool = True,
    nature_style: str = "neutral",
    level: int = 50,
) -> Optional[PokemonBattleData]:
    """Fetch full battle-ready Pokémon profile from PokéAPI."""
    data = _safe_get_json(f"{POKEAPI_BASE_URL}/pokemon/{name.lower()}")
    if not data:
        return None

    stats = _parse_stats(data.get("stats", []), randomize_ivs=randomize_ivs, nature_style=nature_style)
    max_hp = _compute_max_hp(stats.hp, level=level)

    types = [t.get("type", {}).get("name", "normal") for t in data.get("types", [])]
    abilities = [a.get("ability", {}).get("name", "unknown") for a in data.get("abilities", [])]
    ability = random.choice(abilities) if abilities else "unknown"

    move_names = _select_reasonable_moves(data, count=4)

    parsed_moves: List[Move] = []
    for mn in move_names:
        mv = _parse_move(mn)
        if mv:
            parsed_moves.append(mv)

    if not parsed_moves:
        fallback = _parse_move("tackle")
        if fallback:
            parsed_moves = [fallback]

    # 图片单独从在线 PokéAPI 获取。
    # 在线 API 或图片服务器不可用时，sprite_url 为 None。
    # sprite_url = _get_sprite_url(name)
    sprite_url = None

    return PokemonBattleData(
        name=name.lower(),
        level=level,
        types=types or ["normal"],
        ability=ability,
        stats=stats,
        max_hp=max_hp,
        moves=parsed_moves,
        sprite_url=sprite_url,
        status=None,
    )
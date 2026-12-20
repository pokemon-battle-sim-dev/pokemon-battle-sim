"""
Purpose: Live data integration with PokéAPI.
"""

from __future__ import annotations

import os
import random
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from copy import deepcopy
from threading import local
from typing import Dict, List, Optional

import requests
from requests.adapters import HTTPAdapter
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

# Full National Dex (Generations 1–9: ids 1–1025) served by the local PokéAPI.
# Every catalog entry point defaults to this so the app never silently falls
# back to the old 151-species Kanto-only slice.
POKEDEX_FULL_LIMIT = 1025

try:
    POKEAPI_FETCH_WORKERS = int(os.getenv("POKEAPI_FETCH_WORKERS", "24"))
except ValueError:
    POKEAPI_FETCH_WORKERS = 24
POKEAPI_FETCH_WORKERS = max(1, min(32, POKEAPI_FETCH_WORKERS))

_HTTP_LOCAL = local()

CHARGE_MOVE_NAMES = {
    "bounce", "dig", "dive", "electro-shot", "fly", "freeze-shock",
    "geomancy", "ice-burn", "meteor-beam", "phantom-force", "razor-wind",
    "shadow-force", "skull-bash", "sky-attack", "sky-drop", "solar-beam",
    "solar-blade",
}
PER_HIT_ACCURACY_MOVES = {"population-bomb", "triple-axel", "triple-kick"}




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


def get_pokemon_sprite_thumbnail_image(name: str) -> Optional[bytes]:
    """Fetch the small 96x96 front sprite from the online PokéAPI.

    This is the compact pixel-art sprite (``sprites.front_default``), not the
    large official artwork returned by :func:`get_pokemon_sprite_image`. It is
    the online equivalent of the assets downloaded into
    ``assets/pokemon_thumbnails``, so the sidebar image-source switch can keep
    both large images and thumbnails on the same backend.
    """
    name = name.strip().lower()
    api_url = f"{SPRITE_API_BASE_URL}/pokemon/{name}"

    headers = {
        "User-Agent": "PokemonBattleSimulator/1.0 (sprite loader)",
        "Accept": "application/json,image/*,*/*",
    }

    try:
        response = requests.get(api_url, timeout=(5, 20), headers=headers)
        response.raise_for_status()
        data = response.json()
    except (requests.Timeout, requests.RequestException, ValueError):
        return None

    sprite_url = (data.get("sprites") or {}).get("front_default")
    if not sprite_url:
        return None

    try:
        image_response = requests.get(sprite_url, timeout=(5, 25), headers=headers)
        image_response.raise_for_status()
        content_type = image_response.headers.get("Content-Type", "")
        if not content_type.lower().startswith("image/"):
            return None
        return image_response.content or None
    except requests.RequestException:
        return None


def _safe_get_json(url: str, timeout: int = 12) -> Optional[Dict]:
    """GET JSON with basic error handling."""
    try:
        session = getattr(_HTTP_LOCAL, "session", None)
        if session is None:
            session = requests.Session()
            session.mount("http://", HTTPAdapter(pool_connections=1, pool_maxsize=1))
            session.mount("https://", HTTPAdapter(pool_connections=1, pool_maxsize=1))
            _HTTP_LOCAL.session = session

        resp = session.get(url, timeout=timeout)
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


def get_pokemon_choices(
    limit: int = POKEDEX_FULL_LIMIT,
    base_url: str = POKEAPI_BASE_URL,
) -> List[str]:
    """Return a list of Pokémon names for selection."""
    data = _safe_get_json(f"{base_url.rstrip('/')}/pokemon?limit={limit}")
    if not data or "results" not in data:
        return []
    return sorted([p["name"] for p in data["results"]])


def get_move_choices(base_url: str = POKEAPI_BASE_URL) -> List[str]:
    """Return every move name available from the local PokéAPI index."""
    data = _safe_get_json(f"{base_url.rstrip('/')}/move?limit=10000")
    if not data or "results" not in data:
        return []
    return sorted({
        entry["name"]
        for entry in data["results"]
        if entry.get("name")
    })


def normalize_pokemon_profile(data: Dict) -> Dict:
    """Keep only the stable Pokémon fields needed by the game and Pokédex."""
    stats = {
        item.get("stat", {}).get("name"): item.get("base_stat", 50)
        for item in data.get("stats", [])
        if item.get("stat", {}).get("name")
    }
    types = [
        item.get("type", {}).get("name", "normal")
        for item in data.get("types", [])
    ]
    ability_entries = data.get("abilities", [])
    abilities = [
        item.get("ability", {}).get("name", "unknown")
        for item in ability_entries
    ]
    hidden_abilities = [
        item.get("ability", {}).get("name", "unknown")
        for item in ability_entries
        if item.get("is_hidden")
    ]

    move_names = []
    level_up_moves = []
    for item in data.get("moves", []):
        move_name = item.get("move", {}).get("name")
        if not move_name:
            continue
        move_names.append(move_name)
        if any(
            detail.get("move_learn_method", {}).get("name") == "level-up"
            for detail in item.get("version_group_details", [])
        ):
            level_up_moves.append(move_name)

    return {
        "id": data.get("id"),
        "name": data.get("name", "unknown"),
        "weight": data.get("weight", 0),
        "height": data.get("height", 0),
        "base_experience": data.get("base_experience", 0),
        "stats": stats,
        "types": types or ["normal"],
        "abilities": list(dict.fromkeys(abilities)) or ["unknown"],
        "hidden_abilities": list(dict.fromkeys(hidden_abilities)),
        "move_names": list(dict.fromkeys(move_names)),
        "level_up_moves": list(dict.fromkeys(level_up_moves)),
    }


def load_pokedex_catalog(
    limit: int = POKEDEX_FULL_LIMIT,
    base_url: str = POKEAPI_BASE_URL,
    progress_callback=None,
) -> Dict:
    """Load compact Pokémon profiles and metadata for the local move index.

    ``progress_callback`` (optional) is called as ``callback(step, total_steps,
    message)`` after each coarse phase so callers (e.g. the FastAPI cache
    endpoint) can report real, non-fabricated progress.
    """
    def report(step: int, total: int, message: str) -> None:
        """Invoke the progress callback, if one was provided."""
        if progress_callback is not None:
            progress_callback(step, total, message)

    base_url = base_url.rstrip("/")
    report(1, 3, "连接本地 PokéAPI 并读取宝可梦索引")
    names = get_pokemon_choices(limit=limit, base_url=base_url)
    if not names:
        return {"names": [], "pokemon": {}, "moves": {}, "missing_pokemon": [], "missing_moves": []}

    report(2, 3, "并发读取宝可梦、特性和招式资料")
    pokemon_data: Dict[str, Dict] = {}
    with ThreadPoolExecutor(max_workers=POKEAPI_FETCH_WORKERS) as executor:
        futures = {
            executor.submit(_safe_get_json, f"{base_url}/pokemon/{name}"): name
            for name in names
        }
        for future in as_completed(futures):
            name = futures[future]
            try:
                data = future.result()
            except Exception:
                data = None
            if data:
                pokemon_data[name] = normalize_pokemon_profile(data)

    report(3, 3, "建立招式索引并校验缓存")
    learnable_move_names = {
        move_name
        for profile in pokemon_data.values()
        for move_name in profile["move_names"]
    }
    # The Pokédex needs species-specific learnable moves. The developer lab
    # also needs a complete move index so it can exercise moves outside the
    # indexed species' learnsets. Fall back to the learnset union if the
    # local API doesn't expose its move index endpoint.
    indexed_move_names = get_move_choices(base_url)
    move_names = sorted(learnable_move_names | set(indexed_move_names))
    move_data: Dict[str, Move] = {}
    with ThreadPoolExecutor(max_workers=POKEAPI_FETCH_WORKERS) as executor:
        futures = {
            executor.submit(_parse_move, name, base_url): name
            for name in move_names
        }
        for future in as_completed(futures):
            name = futures[future]
            try:
                move = future.result()
            except Exception:
                move = None
            if move is not None:
                move_data[name] = move

    return {
        "names": [name for name in names if name in pokemon_data],
        "pokemon": pokemon_data,
        "moves": move_data,
        "move_index_complete": bool(indexed_move_names),
        "missing_pokemon": [name for name in names if name not in pokemon_data],
        "missing_moves": [name for name in move_names if name not in move_data],
    }


def calculate_battle_stats(
    stat_entries,
    randomize_ivs: bool = False,
    nature_style: str = "neutral",
) -> Stats:
    """Calculate the exact stat values used by the battle engine."""
    if isinstance(stat_entries, dict):
        mapping = stat_entries
    else:
        mapping = {s["stat"]["name"]: s["base_stat"] for s in stat_entries}

    hp = int(mapping.get("hp", 50))
    attack = int(mapping.get("attack", 50))
    defense = int(mapping.get("defense", 50))
    sp_attack = int(mapping.get("special-attack", 50))
    sp_defense = int(mapping.get("special-defense", 50))
    speed = int(mapping.get("speed", 50))

    if randomize_ivs:
        def jitter(v: int) -> int:
            """Apply the ±10% IV jitter to a single base-stat value."""
            return max(1, int(v * random.uniform(0.9, 1.1)))

        hp, attack, defense, sp_attack, sp_defense, speed = (
            jitter(hp), jitter(attack), jitter(defense), jitter(sp_attack), jitter(sp_defense), jitter(speed)
        )

    def redistribute(boosted: int, reduced: int) -> tuple[int, int]:
        """Apply a nature by moving points, keeping the stat total unchanged."""
        amount = max(1, int(boosted * 0.1)) if boosted > 0 else 0
        amount = min(amount, max(0, reduced - 1))
        return boosted + amount, reduced - amount

    if nature_style == "offense (+Atk, -Def)":
        attack, defense = redistribute(attack, defense)
    elif nature_style == "defense (+Def, -SpA)":
        defense, sp_attack = redistribute(defense, sp_attack)
    elif nature_style == "speed (+Spe, -SpD)":
        speed, sp_defense = redistribute(speed, sp_defense)
    elif nature_style == "special (+SpA, -Atk)":
        sp_attack, attack = redistribute(sp_attack, attack)

    return Stats(hp=hp, attack=attack, defense=defense, sp_attack=sp_attack, sp_defense=sp_defense, speed=speed)


_parse_stats = calculate_battle_stats


def _compute_max_hp(base_hp: int, level: int = 50) -> int:
    """Simplified HP formula."""
    return max(10, int((2 * base_hp * level) / 100) + level + 10)


def _struggle_fallback() -> Move:
    """Build a usable emergency move if a Pokémon's move data cannot load."""
    return Move(
        name="struggle",
        power=50,
        accuracy=100,
        pp=999,
        current_pp=999,
        move_type="normal",
        damage_class="physical",
        effect_chance=None,
        effect_entries=["Fallback move used when no move data could be loaded."],
    )


def _parse_move(
    move_name: str,
    base_url: str = POKEAPI_BASE_URL,
) -> Optional[Move]:
    """Fetch and parse a move from PokéAPI."""
    data = _safe_get_json(f"{base_url.rstrip('/')}/move/{move_name}")
    if not data:
        return None

    return _parse_move_data(move_name, data)


def _parse_move_data(move_name: str, data: Dict) -> Move:
    """Convert a PokéAPI move response into the battle model."""

    power = data.get("power")
    power = 0 if power is None else power
    accuracy = data.get("accuracy")
    accuracy = 100 if accuracy is None else accuracy
    pp = data.get("pp")
    pp = 10 if pp is None else pp
    move_type = (data.get("type") or {}).get("name", "normal")

    damage_class = (
        data.get("damage_class") or {}
    ).get("name", "status")
    effect_chance = data.get("effect_chance")

    effect_entries = []
    for e in data.get("effect_entries") or []:
        if e.get("language", {}).get("name") == "en":
            effect_entries.append(e.get("short_effect", ""))

    effect_text = " ".join(effect_entries).lower()
    is_charge_move = move_name in CHARGE_MOVE_NAMES or bool(
        re.search(
            r"\b(?:charge|charges|charging)\b.{0,60}\b(?:first|one|1st)\s+turn\b"
            r"|\b(?:first|one|1st)\s+turn\b.{0,60}\b(?:charge|charges|charging)\b",
            effect_text,
        )
    )
    user_effect = re.search(r"\buser(?:'s|’s)\b", effect_text) is not None
    target_effect = any(
        word in effect_text
        for word in ("target", "opponent", "opposing", "foe")
    )
    if user_effect and not target_effect:
        stat_change_target = "user"
    elif target_effect:
        stat_change_target = "target"
    elif user_effect:
        stat_change_target = "user"
    else:
        stat_change_target = None

    # A handful of moves describe both a target (for damage) and the user (for
    # their self-stat-change) in the same effect text, or omit effect text
    # entirely. Force their known user-directed stat change here.
    if move_name in {
        "close-combat", "overheat", "leaf-storm", "draco-meteor",
        "psycho-boost", "superpower", "hammer-arm", "v-create",
        "make-it-rain", "spin-out", "fleur-cannon", "headlong-rush",
        "scale-shot", "spicy-extract", "clangorous-soulblaze",
        "extreme-evoboost", "hyperspace-fury",
    }:
        stat_change_target = "user"

    stat_changes = {}
    for sc in data.get("stat_changes") or []:
        stat_name = sc.get("stat", {}).get("name", "")
        change = sc.get("change", 0)
        if stat_name in {
            "attack", "defense", "special-attack", "special-defense", "speed",
            "accuracy", "evasion",
        }:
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
    meta_category_data = meta.get("category")
    meta_category = (
        meta_category_data.get("name")
        if isinstance(meta_category_data, dict)
        else None
    )
    min_hits = meta.get("min_hits")
    max_hits = meta.get("max_hits")
    if min_hits is None and max_hits is None:
        min_hits = max_hits = 1
    elif min_hits is None:
        min_hits = max_hits
    elif max_hits is None:
        max_hits = min_hits
    min_hits = max(1, int(min_hits))
    max_hits = max(min_hits, int(max_hits))
    if move_name == "population-bomb" and max_hits <= 1:
        min_hits, max_hits = 1, 10
    if move_name == "rest":
        ailment = "sleep"
        ailment_chance = 0
        ailment_target = "user"
    elif ailment:
        ailment_target = "target"
    else:
        ailment_target = None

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
        stat_change_target=stat_change_target,
        ailment_target=ailment_target,
        ailment=ailment,
        ailment_chance=ailment_chance,
        min_hits=min_hits,
        max_hits=max_hits,
        is_charge_move=is_charge_move,
        accuracy_per_hit=move_name in PER_HIT_ACCURACY_MOVES,
        priority=int(data.get("priority", 0) or 0),
        meta_category=meta_category,
    )


def _select_reasonable_moves(pokemon_data: Dict, count: int = 4) -> List[str]:
    """Select candidate moves from learned moves."""
    if "move_names" in pokemon_data:
        fallback = list(pokemon_data.get("move_names", []))
        level_up = list(pokemon_data.get("level_up_moves", []))
        pool = list(dict.fromkeys(level_up if len(level_up) >= count else fallback))
        random.shuffle(pool)
        return pool[:count]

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
    pokemon_profile: Optional[Dict] = None,
    move_catalog: Optional[Dict[str, Move]] = None,
    ability_choice: Optional[str] = None,
    selected_moves: Optional[List[str]] = None,
    stats_override: Optional[Dict[str, int]] = None,
    nickname: Optional[str] = None,
) -> Optional[PokemonBattleData]:
    """Build battle-ready Pokémon data from live or cached profile data."""
    if pokemon_profile is None:
        raw_data = _safe_get_json(f"{POKEAPI_BASE_URL}/pokemon/{name.lower()}")
        if not raw_data:
            return None
        pokemon_profile = normalize_pokemon_profile(raw_data)

    stats = (
        calculate_battle_stats(
            stats_override,
            randomize_ivs=False,
            nature_style="neutral",
        )
        if stats_override is not None
        else calculate_battle_stats(
            pokemon_profile.get("stats", {}),
            randomize_ivs=randomize_ivs,
            nature_style=nature_style,
        )
    )
    max_hp = _compute_max_hp(stats.hp, level=level)

    types = list(pokemon_profile.get("types", ["normal"]))
    abilities = list(pokemon_profile.get("abilities", ["unknown"]))
    ability = (
        ability_choice
        if ability_choice in abilities
        else random.choice(abilities) if abilities else "unknown"
    )

    if selected_moves is None:
        move_names = _select_reasonable_moves(pokemon_profile, count=4)
    else:
        available_moves = set(pokemon_profile.get("move_names", []))
        move_names = [move_name for move_name in selected_moves if move_name in available_moves][:4]

    parsed_moves: List[Move] = []
    for mn in move_names:
        cached_move = (move_catalog or {}).get(mn)
        if isinstance(cached_move, Move):
            mv = deepcopy(cached_move)
            mv.current_pp = mv.pp
        else:
            # The persistent catalog can be stale or incomplete. Recover a
            # selected move from the local PokéAPI instead of silently
            # dropping it and starting with an empty move list.
            mv = _parse_move(mn)
        if mv:
            parsed_moves.append(mv)

    if not parsed_moves and not move_names:
        # If the current selection is stale, recover the first move this
        # species actually learns (Ditto's only move is Transform).
        for fallback_name in pokemon_profile.get("move_names", []):
            cached_move = (move_catalog or {}).get(fallback_name)
            fallback = (
                deepcopy(cached_move)
                if isinstance(cached_move, Move)
                else _parse_move(fallback_name)
            )
            if fallback:
                fallback.current_pp = fallback.pp
                parsed_moves = [fallback]
                break

    if not parsed_moves:
        parsed_moves = [_struggle_fallback()]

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
        current_hp=max_hp,
        moves=parsed_moves,
        nickname=(nickname.strip() if nickname else None),
        nature=nature_style,
        base_stats=dict(pokemon_profile.get("stats", {})),
        weight=int(pokemon_profile.get("weight", 0) or 0),
        sprite_url=sprite_url,
        status=None,
    )

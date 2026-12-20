"""Sync every Pokémon's local artwork/thumbnails/battle sprites from the LOCAL PokéAPI.

Replaces the old ``scripts/fetch_battle_sprites.py`` (which only handled 151
Kanto battle sprites and always asked GitHub for the image bytes).

Data flow
---------
1. **Metadata (authoritative, local):** the Pokédex index and every sprite URL
   come from the locally deployed PokéAPI (``POKEAPI_BASE_URL``, default
   ``http://localhost/api/v2``). Nothing is hard-coded here: names, ids and
   sprite URLs are whatever the local PokéAPI reports.
2. **Image bytes:** PokéAPI's database stores sprite *URLs* (pointing at the
   PokeAPI/sprites mirror), not image bytes. Those URLs are downloaded once into
   a throw-away raw cache (``.cache/pokemon-assets``) and converted into the
   local assets the React app serves. Pass ``--sprites-dir <path>`` (or set
   ``POKEAPI_SPRITES_DIR``) to read the bytes from a local checkout of the
   PokeAPI/sprites repository instead — fully offline.

Outputs (written under ``src/assets`` and copied to ``frontend/public`` by
``frontend/scripts/copy-assets.mjs`` during ``npm run build``):

* ``pokemon_webp/<name>.webp``        – official artwork, 475px, WebP (full image)
* ``pokemon_thumbnails/<name>.png``   – classic 96×96 front sprite (list thumbnail)
* ``pokemon_sprites/front/<name>.png`` – Gen-5 "Black/White" battle front sprite
* ``pokemon_sprites/back/<name>.png``  – Gen-5 "Black/White" battle back sprite

Files are named after the PokéAPI species slug (``mr-mime``, ``nidoran-f`` …),
matching ``normalizeSpeciesName`` in ``frontend/src/utils/pokemonAssets.ts``.

Usage (from repo root, local PokéAPI running):
    python scripts/sync_pokemon_assets.py                    # all 1025 species
    python scripts/sync_pokemon_assets.py --limit 200        # pilot slice
    python scripts/sync_pokemon_assets.py --only pikachu,rayquaza
    python scripts/sync_pokemon_assets.py --verify-only      # completeness check

The script is resumable: existing non-empty outputs are skipped unless
``--force`` is passed, and raw downloads are cached.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BASE_URL = os.getenv("POKEAPI_BASE_URL", "http://localhost/api/v2")
DEFAULT_ASSETS_DIR = ROOT / "src" / "assets"
DEFAULT_CACHE_DIR = ROOT / ".cache" / "pokemon-assets"
DEFAULT_LIMIT = 1025
USER_AGENT = "PokemonBattleSimulator/1.0 (local asset sync)"

OUTPUT_DIRS = {
    "full": "pokemon_webp",
    "thumb": "pokemon_thumbnails",
    "front": "pokemon_sprites/front",
    "back": "pokemon_sprites/back",
}


@dataclass
class Species:
    """One Pokémon from the local PokéAPI index."""

    id: int
    name: str
    front_default: Optional[str]
    back_default: Optional[str]
    artwork: Optional[str]
    gen5_front: Optional[str]
    gen5_back: Optional[str]
    names: Optional[dict] = None


def _http_get(url: str, *, retries: int = 3, timeout: tuple[int, int] = (10, 90)) -> Optional[requests.Response]:
    """GET ``url`` with retries; returns None on 404 or exhausted retries."""
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            resp = requests.get(url, timeout=timeout, headers={"User-Agent": USER_AGENT})
            if resp.status_code == 404:
                return None
            resp.raise_for_status()
            return resp
        except requests.RequestException as exc:  # pragma: no cover - network
            last_error = exc
            time.sleep(0.4 * (attempt + 1))
    print(f"  [WARN] failed to GET {url}: {last_error}")
    return None


def fetch_species_index(base_url: str, limit: int) -> list[Species]:
    """Read the local PokéAPI index and each Pokémon's sprite metadata."""
    index_resp = _http_get(f"{base_url.rstrip('/')}/pokemon?limit={limit}")
    if index_resp is None:
        raise SystemExit(f"Cannot reach the local PokéAPI index at {base_url}")
    results = index_resp.json().get("results") or []

    def one(entry: dict) -> Optional[Species]:
        detail_resp = _http_get(entry["url"])
        if detail_resp is None:
            return None
        data = detail_resp.json()
        sprites = data.get("sprites") or {}
        gen5 = sprites.get("versions", {}).get("generation-v", {}).get("black-white", {})
        return Species(
            id=int(data["id"]),
            name=data["name"],
            front_default=sprites.get("front_default"),
            back_default=sprites.get("back_default"),
            artwork=(sprites.get("other", {}).get("official-artwork", {}) or {}).get("front_default")
            or (sprites.get("other", {}).get("home", {}) or {}).get("front_default"),
            gen5_front=gen5.get("front_default"),
            gen5_back=gen5.get("back_default"),
        )

    species: list[Species] = []
    with ThreadPoolExecutor(max_workers=16) as pool:
        for item in pool.map(one, results):
            if item is not None:
                species.append(item)
    species.sort(key=lambda s: s.id)
    return species


class RawCache:
    """Download remote sprite bytes once; optionally read a local sprites mirror."""

    def __init__(self, cache_dir: Path, sprites_dir: Optional[Path]):
        self.cache_dir = cache_dir
        self.sprites_dir = sprites_dir
        cache_dir.mkdir(parents=True, exist_ok=True)

    def _mirror_path(self, url: str) -> Optional[Path]:
        if self.sprites_dir is None:
            return None
        marker = "/sprites/"
        if marker not in url:
            return None
        rel = url.split(marker, 1)[1]
        candidate = self.sprites_dir / rel
        return candidate if candidate.is_file() else None

    def get(self, url: Optional[str]) -> Optional[bytes]:
        """Return the bytes for ``url`` or None when unavailable."""
        if not url:
            return None
        mirror = self._mirror_path(url)
        if mirror is not None:
            return mirror.read_bytes()
        key = hashlib.sha1(url.encode("utf-8")).hexdigest()
        suffix = os.path.splitext(urlparse(url).path)[1] or ".bin"
        cached = self.cache_dir / f"{key}{suffix}"
        if cached.is_file() and cached.stat().st_size > 0:
            return cached.read_bytes()
        resp = _http_get(url)
        if resp is None or not resp.content:
            return None
        cached.write_bytes(resp.content)
        return resp.content


def _write_if_needed(path: Path, data: bytes, force: bool) -> bool:
    """Write ``data`` to ``path`` unless a non-empty file already exists."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if not force and path.is_file() and path.stat().st_size > 0:
        return False
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)
    return True


def to_webp_artwork(raw: bytes, *, max_size: int = 475, quality: int = 82) -> bytes:
    """Convert official artwork to the local 475px WebP full-image format."""
    with Image.open(io.BytesIO(raw)) as source:
        img = source.convert("RGBA")
    if max(img.size) > max_size:
        img.thumbnail((max_size, max_size), Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, format="WEBP", quality=quality, method=6, alpha_quality=90)
    return out.getvalue()


def to_thumbnail_png(raw: bytes, *, max_size: int = 96) -> bytes:
    """Normalise the 96×96 front sprite used for thumbnails.

    The upstream pixel sprite is already 96×96 and is kept byte-for-byte;
    larger images are downscaled to fit the thumbnail box.
    """
    with Image.open(io.BytesIO(raw)) as source:
        if max(source.size) <= max_size:
            return raw
        img = source.copy()
        transparency = source.info.get("transparency")
    img.thumbnail((max_size, max_size), Image.LANCZOS)
    out = io.BytesIO()
    if img.mode == "P" and transparency is not None:
        img.save(out, format="PNG", optimize=True, transparency=transparency)
    else:
        img.convert("RGBA").save(out, format="PNG", optimize=True)
    return out.getvalue()


def to_sprite_png(raw: bytes, *, max_size: int = 96) -> bytes:
    """Keep upstream 96×96 pixel sprites byte-for-byte; fit outliers into 96px."""
    return to_thumbnail_png(raw, max_size=max_size)


def sync_one(species: Species, assets: Path, cache: RawCache, *, force: bool) -> dict:
    """Generate all four local image variants for one species."""
    result = {"name": species.name, "written": [], "missing": []}

    def emit(kind: str, data: Optional[bytes], transform) -> None:
        rel = f"{OUTPUT_DIRS[kind]}/{species.name}.{'webp' if kind == 'full' else 'png'}"
        target = assets / rel
        if data is None:
            result["missing"].append(kind)
            return
        try:
            payload = transform(data)
        except Exception as exc:  # noqa: BLE001 - report and continue
            print(f"  [WARN] {species.name}: cannot convert {kind}: {exc}")
            result["missing"].append(kind)
            return
        if _write_if_needed(target, payload, force):
            result["written"].append(kind)

    # Battle sprites: prefer Gen-5 Black/White (the pixel look the arena uses),
    # falling back to the modern front/back sprite if the Gen-5 file is absent.
    front_raw = cache.get(species.gen5_front) or cache.get(species.front_default)
    back_raw = cache.get(species.gen5_back) or cache.get(species.back_default)
    # Battle sprites keep their upstream 96×96 pixel bytes unchanged. The rare
    # upstream outlier (xurkitree back is 90×97) is scaled into the 96px box.
    emit("front", front_raw, to_sprite_png)
    emit("back", back_raw, to_sprite_png)

    # Thumbnail: the classic 96×96 front sprite.
    emit("thumb", cache.get(species.front_default) or front_raw, to_thumbnail_png)

    # Full artwork: official artwork as WebP (fallback to the pixel front sprite
    # so the image set is complete even if an artwork file is missing upstream).
    emit("full", cache.get(species.artwork) or front_raw, to_webp_artwork)
    return result


def verify_assets(species: list[Species], assets: Path) -> dict:
    """Check that every species has all four non-empty outputs."""
    report = {"total": len(species), "missing": {}, "bytes": 0, "files": 0}
    for kind, rel_dir in OUTPUT_DIRS.items():
        ext = ".webp" if kind == "full" else ".png"
        missing: list[str] = []
        for s in species:
            path = assets / rel_dir / f"{s.name}{ext}"
            if not path.is_file() or path.stat().st_size == 0:
                missing.append(s.name)
        report["missing"][kind] = missing
    if not any(report["missing"].values()):
        for rel_dir in OUTPUT_DIRS.values():
            directory = assets / rel_dir
            for path in directory.iterdir():
                if path.is_file() and path.suffix in (".png", ".webp"):
                    report["files"] += 1
                    report["bytes"] += path.stat().st_size
    return report


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL, help="Local PokéAPI base URL (default %(default)s)")
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT, help="Number of species from the local index (default %(default)s)")
    parser.add_argument("--only", default="", help="Comma-separated species slugs to sync (default: all)")
    parser.add_argument("--assets-dir", type=Path, default=DEFAULT_ASSETS_DIR)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR)
    parser.add_argument("--sprites-dir", type=Path, default=Path(os.environ["POKEAPI_SPRITES_DIR"]) if os.getenv("POKEAPI_SPRITES_DIR") else None,
                        help="Local checkout of PokeAPI/sprites (offline bytes source)")
    parser.add_argument("--workers", type=int, default=12)
    parser.add_argument("--force", action="store_true", help="Overwrite existing files")
    parser.add_argument("--verify-only", action="store_true", help="Only verify the local asset set")
    parser.add_argument("--skip-sync", action="store_true", help="Fetch metadata and verify without downloading")
    args = parser.parse_args(argv)

    started = time.time()
    species = fetch_species_index(args.base_url, args.limit)
    print(f"Local PokéAPI index: {len(species)} species (limit={args.limit}) from {args.base_url}")
    if args.only:
        wanted = {n.strip().lower() for n in args.only.split(",") if n.strip()}
        species = [s for s in species if s.name in wanted]
        print(f"  filtered to {len(species)} species: {', '.join(s.name for s in species)}")

    if not args.verify_only and not args.skip_sync:
        cache = RawCache(args.cache_dir, args.sprites_dir)
        written = 0
        failures: list[str] = []
        done = 0
        with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
            futures = {pool.submit(sync_one, s, args.assets_dir, cache, force=args.force): s for s in species}
            for fut in as_completed(futures):
                done += 1
                try:
                    res = fut.result()
                except Exception as exc:  # noqa: BLE001
                    failures.append(f"{futures[fut].name}: {exc}")
                    continue
                written += len(res["written"])
                if res["missing"]:
                    failures.append(f"{res['name']}: missing {', '.join(res['missing'])}")
                if done % 100 == 0 or done == len(species):
                    print(f"  progress {done}/{len(species)} ({written} files written)")
        print(f"Sync finished in {time.time() - started:.1f}s; {written} files written.")
        if failures:
            print(f"INCOMPLETE ({len(failures)}):")
            for line in failures[:30]:
                print("  -", line)

    report = verify_assets(species, args.assets_dir)
    ok = not any(report["missing"].values())
    print(f"Verify: {report['total']} species, files={report['files']}, "
          f"size={report['bytes'] / (1024 * 1024):.1f} MB, complete={ok}")
    for kind, missing in report["missing"].items():
        if missing:
            print(f"  missing {kind} ({len(missing)}): {', '.join(missing[:20])}{' …' if len(missing) > 20 else ''}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())

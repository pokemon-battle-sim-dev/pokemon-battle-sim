"""Verify the local Pokémon sprite assets are complete and consistent.

The game keeps the following local asset directories under ``src/assets``:

* ``pokemon_webp``          - official artwork, 475x475 WebP (full National Dex)
* ``pokemon_thumbnails``    - classic 96x96 front sprites (small, full dex)
* ``pokemon_sprites/front`` - 96x96 front battle sprites (full dex)
* ``pokemon_sprites/back``  - 96x96 back battle sprites (full dex)
* ``pokemon``               - legacy PNG artwork (~200 KB each, Gen-1 only)

``scripts/sync_pokemon_assets.py`` builds the full-dex sets from the local
PokéAPI (index + sprite URLs from ``/api/v2/pokemon``). Because every filename
is the PokéAPI species name and a name maps to exactly one Pokédex ID, matching
filenames across the directories guarantee the files depict the same species.

The offline tests run by default. The ``OnlineThumbnailMatchTests`` class
additionally checks the local directories against the local PokéAPI index;
enable it with ``RUN_ONLINE_THUMBNAIL_TESTS=1`` while local PokéAPI is up.
"""

from __future__ import annotations

import os
import unittest
from pathlib import Path

from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSETS_DIR = PROJECT_ROOT / "src" / "assets"
ARTWORK_DIR = ASSETS_DIR / "pokemon"
WEBP_DIR = ASSETS_DIR / "pokemon_webp"
THUMBNAIL_DIR = ASSETS_DIR / "pokemon_thumbnails"
SPRITE_FRONT_DIR = ASSETS_DIR / "pokemon_sprites" / "front"
SPRITE_BACK_DIR = ASSETS_DIR / "pokemon_sprites" / "back"
IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp")

# The full National Dex: ids 1-1025 (Generations 1-9).
FULL_DEX_SIZE = 1025


def _stems(directory: Path, suffixes: tuple[str, ...] = (".png",)) -> set[str]:
    """Return lowercase filename stems for every matching image in a directory."""
    if not directory.is_dir():
        return set()
    return {
        path.stem.lower()
        for path in directory.iterdir()
        if path.is_file() and path.suffix.lower() in suffixes
    }


def _image_path(directory: Path, name: str) -> Path | None:
    for suffix in IMAGE_SUFFIXES:
        path = directory / f"{name}{suffix}"
        if path.is_file():
            return path
    return None


class ThumbnailAssetMatchTests(unittest.TestCase):
    """Offline checks that the full-dex sprite sets correspond one-to-one."""

    @classmethod
    def setUpClass(cls):
        cls.artwork_names = _stems(ARTWORK_DIR, IMAGE_SUFFIXES)
        cls.webp_names = _stems(WEBP_DIR, (".webp",))
        cls.thumbnail_names = _stems(THUMBNAIL_DIR)
        cls.front_names = _stems(SPRITE_FRONT_DIR)
        cls.back_names = _stems(SPRITE_BACK_DIR)

    def test_directories_exist(self):
        for directory in (
            ARTWORK_DIR,
            WEBP_DIR,
            THUMBNAIL_DIR,
            SPRITE_FRONT_DIR,
            SPRITE_BACK_DIR,
        ):
            self.assertTrue(directory.is_dir(), f"Missing asset directory: {directory}")

    def test_full_dex_sprite_sets_match(self):
        """Every full-dex asset set has the same species names and covers 1025."""
        self.assertEqual(
            len(self.thumbnail_names),
            FULL_DEX_SIZE,
            f"Expected the full {FULL_DEX_SIZE}-species National Dex thumbnails.",
        )
        self.assertEqual(self.thumbnail_names, self.front_names)
        self.assertEqual(self.thumbnail_names, self.back_names)
        self.assertEqual(self.thumbnail_names, self.webp_names)

    def test_legacy_artwork_is_subset_of_full_dex(self):
        """The Gen-1 PNG artwork stays one-to-one with its thumbnail subset."""
        self.assertTrue(self.artwork_names, "No artwork images found")
        self.assertLessEqual(
            self.artwork_names,
            self.thumbnail_names,
            "Every PNG artwork must have matching full-dex thumbnail/front/back files.",
        )

    def test_every_file_is_non_empty(self):
        for directory, label, names in (
            (ARTWORK_DIR, "artwork", self.artwork_names),
            (WEBP_DIR, "webp artwork", self.webp_names),
            (THUMBNAIL_DIR, "thumbnail", self.thumbnail_names),
            (SPRITE_FRONT_DIR, "front sprite", self.front_names),
            (SPRITE_BACK_DIR, "back sprite", self.back_names),
        ):
            for name in sorted(names):
                path = _image_path(directory, name)
                self.assertIsNotNone(path, f"{label} missing for '{name}'")
                self.assertGreater(
                    path.stat().st_size, 0, f"{label} file is empty: {path}"
                )

    def test_sprite_assets_are_compact(self):
        """Thumbnails and battle sprites are <=96x96; WebP artwork is 475x475."""
        for name in sorted(self.thumbnail_names):
            for directory, label in (
                (THUMBNAIL_DIR, "thumbnail"),
                (SPRITE_FRONT_DIR, "front sprite"),
                (SPRITE_BACK_DIR, "back sprite"),
            ):
                path = _image_path(directory, name)
                self.assertIsNotNone(path, f"{label} missing for '{name}'")
                with Image.open(path) as img:
                    w, h = img.size
                self.assertLessEqual(w, 96, f"{label} '{name}' too wide: {w}px")
                self.assertLessEqual(h, 96, f"{label} '{name}' too tall: {h}px")
            webp = _image_path(WEBP_DIR, name)
            with Image.open(webp) as img:
                w, h = img.size
            self.assertLessEqual(w, 475, f"webp artwork '{name}' too wide: {w}px")
            self.assertLessEqual(h, 475, f"webp artwork '{name}' too tall: {h}px")

    def test_legacy_thumbnail_is_smaller_than_png_artwork(self):
        for name in sorted(self.artwork_names):
            thumb = _image_path(THUMBNAIL_DIR, name)
            artwork = _image_path(ARTWORK_DIR, name)
            with Image.open(artwork) as art_img:
                aw, ah = art_img.size
            self.assertGreater(aw, 96, f"artwork '{name}' unexpectedly small: {aw}px")
            self.assertGreater(ah, 96, f"artwork '{name}' unexpectedly small: {ah}px")
            self.assertLess(
                thumb.stat().st_size,
                artwork.stat().st_size,
                f"thumbnail '{name}' should be smaller than its artwork",
            )


@unittest.skipUnless(
    os.getenv("RUN_ONLINE_THUMBNAIL_TESTS") == "1",
    "Set RUN_ONLINE_THUMBNAIL_TESTS=1 to verify names against the local PokéAPI index.",
)
class OnlineThumbnailMatchTests(unittest.TestCase):
    """Confirm the local asset sets cover exactly the local PokéAPI index."""

    @classmethod
    def setUpClass(cls):
        import requests

        from src.api import POKEAPI_BASE_URL

        index = requests.get(
            f"{POKEAPI_BASE_URL}/pokemon?limit={FULL_DEX_SIZE}",
            timeout=30,
            headers={"User-Agent": "PokemonBattleSimulator/1.0 (thumbnail test)"},
        )
        index.raise_for_status()
        results = index.json().get("results") or []
        cls.name_to_id = {
            item["name"]: int(item["url"].rstrip("/").split("/")[-1])
            for item in results
            if item.get("name") and item.get("url")
        }

    def test_every_name_resolves_to_one_id(self):
        self.assertEqual(len(self.name_to_id), FULL_DEX_SIZE)
        for directory, label, suffixes in (
            (THUMBNAIL_DIR, "Thumbnail", (".png",)),
            (SPRITE_FRONT_DIR, "Front sprite", (".png",)),
            (SPRITE_BACK_DIR, "Back sprite", (".png",)),
            (WEBP_DIR, "WebP artwork", (".webp",)),
        ):
            self.assertEqual(
                set(self.name_to_id),
                _stems(directory, suffixes),
                f"{label} names must match the local PokéAPI index.",
            )
        # A name maps to exactly one ID, so a matching name across directories
        # means all files depict that same Pokémon.
        self.assertEqual(len(self.name_to_id), len(set(self.name_to_id.values())))


if __name__ == "__main__":
    unittest.main()

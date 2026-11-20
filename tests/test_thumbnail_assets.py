"""Verify the thumbnail sprites match the full artwork one-to-one.

The game keeps two local asset directories for each Pokémon:

* ``src/assets/pokemon``           - official artwork (large, ~200 KB each)
* ``src/assets/pokemon_thumbnails`` - classic 96x96 front sprites (small)

Both downloaders (``src/scripts/download_pokemon_sprites.py`` and
``src/scripts/download_pokemon_thumbnails.py``) resolve every name through the
same PokéAPI index, then fetch ``.../sprites/pokemon/{id}.png`` (thumbnail) and
``.../sprites/pokemon/other/official-artwork/{id}.png`` (artwork). Because the
filename is the Pokémon name and the name maps to exactly one Pokédex ID, a
matching filename in both directories guarantees both files depict the same
Pokémon.

The offline tests run by default. The ``OnlineThumbnailMatchTests`` class
additionally hits the live PokéAPI to confirm the name -> ID mapping; enable it
with ``RUN_ONLINE_THUMBNAIL_TESTS=1``.
"""

from __future__ import annotations

import os
import unittest
from pathlib import Path

from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ARTWORK_DIR = PROJECT_ROOT / "src" / "assets" / "pokemon"
THUMBNAIL_DIR = PROJECT_ROOT / "src" / "assets" / "pokemon_thumbnails"
IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp")


def _stems(directory: Path) -> set[str]:
    """Return lowercase filename stems for every image in a directory."""
    if not directory.is_dir():
        return set()
    return {
        path.stem.lower()
        for path in directory.iterdir()
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
    }


def _image_path(directory: Path, name: str) -> Path | None:
    for suffix in IMAGE_SUFFIXES:
        path = directory / f"{name}{suffix}"
        if path.is_file():
            return path
    return None


class ThumbnailAssetMatchTests(unittest.TestCase):
    """Offline checks that thumbnails and artwork correspond one-to-one."""

    @classmethod
    def setUpClass(cls):
        cls.artwork_names = _stems(ARTWORK_DIR)
        cls.thumbnail_names = _stems(THUMBNAIL_DIR)

    def test_directories_exist(self):
        self.assertTrue(ARTWORK_DIR.is_dir(), f"Missing artwork directory: {ARTWORK_DIR}")
        self.assertTrue(THUMBNAIL_DIR.is_dir(), f"Missing thumbnail directory: {THUMBNAIL_DIR}")

    def test_thumbnail_and_artwork_name_sets_match(self):
        """Every Pokémon with artwork has a thumbnail, and vice versa."""
        self.assertTrue(self.artwork_names, "No artwork images found")
        self.assertEqual(
            self.artwork_names,
            self.thumbnail_names,
            "Thumbnail and artwork filenames must be identical (one file per Pokémon).",
        )

    def test_every_file_is_non_empty(self):
        for directory, label in ((ARTWORK_DIR, "artwork"), (THUMBNAIL_DIR, "thumbnail")):
            for name in sorted(self.thumbnail_names):
                path = _image_path(directory, name)
                self.assertIsNotNone(path, f"{label} missing for '{name}'")
                self.assertGreater(
                    path.stat().st_size, 0, f"{label} file is empty: {path}"
                )

    def test_thumbnails_are_small_sprite_assets(self):
        """Thumbnails must be compact 96x96 sprites, not full artwork copies."""
        for name in sorted(self.thumbnail_names):
            thumb = _image_path(THUMBNAIL_DIR, name)
            artwork = _image_path(ARTWORK_DIR, name)
            self.assertIsNotNone(thumb)
            self.assertIsNotNone(artwork)

            with Image.open(thumb) as thumb_img, Image.open(artwork) as art_img:
                tw, th = thumb_img.size
                aw, ah = art_img.size
                self.assertLessEqual(tw, 96, f"thumbnail '{name}' too wide: {tw}px")
                self.assertLessEqual(th, 96, f"thumbnail '{name}' too tall: {th}px")
                self.assertGreater(aw, 96, f"artwork '{name}' unexpectedly small: {aw}px")
                self.assertGreater(ah, 96, f"artwork '{name}' unexpectedly small: {ah}px")

            self.assertLess(
                thumb.stat().st_size,
                artwork.stat().st_size,
                f"thumbnail '{name}' should be smaller than its artwork",
            )


@unittest.skipUnless(
    os.getenv("RUN_ONLINE_THUMBNAIL_TESTS") == "1",
    "Set RUN_ONLINE_THUMBNAIL_TESTS=1 to verify name -> ID against the live PokéAPI.",
)
class OnlineThumbnailMatchTests(unittest.TestCase):
    """Confirm both directories resolve every name to the same Pokédex ID."""

    @classmethod
    def setUpClass(cls):
        import requests

        index = requests.get(
            "https://pokeapi.co/api/v2/pokemon?limit=151",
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
        artwork = _stems(ARTWORK_DIR)
        thumbnails = _stems(THUMBNAIL_DIR)
        self.assertEqual(
            set(self.name_to_id),
            artwork,
            "Artwork names must match the live PokéAPI index.",
        )
        self.assertEqual(
            set(self.name_to_id),
            thumbnails,
            "Thumbnail names must match the live PokéAPI index.",
        )
        # A name maps to exactly one ID, so a matching name in both directories
        # means both files depict that same Pokémon.
        self.assertEqual(len(self.name_to_id), len(set(self.name_to_id.values())))


if __name__ == "__main__":
    unittest.main()

"""Verify the sidebar image-source switch drives both artwork and thumbnails.

``src/ui/sprites.py`` exposes two unified accessors, :func:`get_sprite_bytes`
(large artwork) and :func:`get_thumbnail_bytes` (small front sprite). Both must
follow the sidebar ``sprite_source`` selection:

* ``local``  -> read local assets (``assets/pokemon`` / ``assets/pokemon_thumbnails``)
* ``online`` -> fetch from the online PokéAPI, falling back to local on failure

These tests patch the online cache helpers rather than hitting the network, so
they run deterministically offline.
"""

from __future__ import annotations

import unittest
from unittest.mock import patch

from src.ui import sprites


class SpriteSourceSwitchTests(unittest.TestCase):
    """The source switch must control both artwork and thumbnail backends."""

    def test_default_source_is_local(self):
        # Without an explicit session value the accessors default to local.
        self.assertEqual(sprites.get_sprite_source(), "local")

    def test_local_mode_reads_local_assets(self):
        with patch.object(sprites, "get_sprite_source", return_value="local"):
            full = sprites.get_sprite_bytes("pikachu")
            thumb = sprites.get_thumbnail_bytes("pikachu")

        self.assertIsNotNone(full, "local artwork should resolve for pikachu")
        self.assertIsNotNone(thumb, "local thumbnail should resolve for pikachu")
        self.assertLess(len(thumb), len(full), "thumbnail must be smaller than artwork")

    def test_online_mode_uses_online_backend(self):
        with patch.object(sprites, "get_sprite_source", return_value="online"), patch.object(
            sprites, "_online_artwork_bytes", return_value=b"ARTWORK_BYTES"
        ) as artwork, patch.object(
            sprites, "_online_thumbnail_bytes", return_value=b"THUMB_BYTES"
        ) as thumbnail:
            self.assertEqual(sprites.get_sprite_bytes("bulbasaur"), b"ARTWORK_BYTES")
            self.assertEqual(sprites.get_thumbnail_bytes("bulbasaur"), b"THUMB_BYTES")

        artwork.assert_called_once_with("bulbasaur")
        thumbnail.assert_called_once_with("bulbasaur")

    def test_online_mode_falls_back_to_local_on_failure(self):
        with patch.object(sprites, "get_sprite_source", return_value="online"), patch.object(
            sprites, "_online_artwork_bytes", return_value=None
        ), patch.object(sprites, "_online_thumbnail_bytes", return_value=None):
            full = sprites.get_sprite_bytes("pikachu")
            thumb = sprites.get_thumbnail_bytes("pikachu")

        self.assertIsNotNone(full, "online artwork failure should fall back to local")
        self.assertIsNotNone(thumb, "online thumbnail failure should fall back to local")
        self.assertLess(len(thumb), len(full))


if __name__ == "__main__":
    unittest.main()

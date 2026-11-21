"""Opt-in integration checks that switch moves are parsed from the local PokéAPI.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_switch_pokeapi.py``.

These tests confirm that:
  * move base data (power/accuracy/priority/damage class/meta.category) comes
    from the configured local PokéAPI (never the public ``pokeapi.co`` host);
  * ``meta.category`` is parsed but the battle's switch behaviour is decided by
    the explicit effect mapping in ``src/battle.py`` (because Dragon Tail and
    Circle Throw are classified "damage" yet force a switch, and U-turn etc.
    switch the user);
  * the phazing moves carry the correct -6 priority from the local data.
"""

from __future__ import annotations

import os
import unittest
from concurrent.futures import ThreadPoolExecutor

from src.api import POKEAPI_BASE_URL, _parse_move_data, _safe_get_json
from src.battle import (
    BATON_PASS_MOVE,
    DAMAGE_THEN_FORCE_SWITCH_MOVES,
    DAMAGE_THEN_SWITCH_USER_MOVES,
    FORCE_TARGET_SWITCH_MOVES,
    STATUS_THEN_SWITCH_USER_MOVES,
    _perform_attack,
)
from src.models import PokemonBattleData, ReservePokemon, Stats


def make_pokemon(name: str, *, hp: int = 1000, types: list[str] | None = None):
    """Build a battle-ready Pokémon fixture for the test."""
    return PokemonBattleData(
        name=name,
        level=50,
        types=types or ["normal"],
        ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100, sp_defense=100, speed=100),
        max_hp=hp,
        moves=[],
    )


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class LocalPokeAPISwitchIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load the switch-relevant moves once for the whole class."""
        names = (
            "roar", "whirlwind", "dragon-tail", "circle-throw",
            "u-turn", "volt-switch", "flip-turn", "parting-shot", "baton-pass",
        )
        with ThreadPoolExecutor(max_workers=len(names)) as pool:
            results = list(pool.map(
                lambda name: (name, _safe_get_json(f"{POKEAPI_BASE_URL}/move/{name}", timeout=15)),
                names,
            ))
        missing = [name for name, data in results if data is None]
        if missing:
            raise RuntimeError(
                f"Could not load moves from {POKEAPI_BASE_URL}: {', '.join(missing)}"
            )
        cls.moves = {name: _parse_move_data(name, data) for name, data in results}

    def test_base_url_is_the_local_api_not_public(self):
        """The configured PokéAPI is local, never the public pokeapi.co host."""
        self.assertNotIn("pokeapi.co", POKEAPI_BASE_URL)

    def test_meta_category_is_parsed(self):
        """meta.category is captured from the local API for reference."""
        self.assertEqual(self.moves["roar"].meta_category, "force-switch")
        self.assertEqual(self.moves["whirlwind"].meta_category, "force-switch")
        self.assertEqual(self.moves["dragon-tail"].meta_category, "damage")
        self.assertEqual(self.moves["circle-throw"].meta_category, "damage")
        self.assertEqual(self.moves["u-turn"].meta_category, "damage")
        self.assertEqual(self.moves["baton-pass"].meta_category, "unique")

    def test_phazing_moves_have_priority_minus_six(self):
        """Roar / Whirlwind / Dragon Tail / Circle Throw carry priority -6."""
        for name in ("roar", "whirlwind", "dragon-tail", "circle-throw"):
            self.assertEqual(self.moves[name].priority, -6, name)

    def test_effect_mapping_covers_each_move(self):
        """The explicit switch effect mapping classifies every move correctly."""
        self.assertEqual(FORCE_TARGET_SWITCH_MOVES, {"roar", "whirlwind"})
        self.assertEqual(DAMAGE_THEN_FORCE_SWITCH_MOVES, {"dragon-tail", "circle-throw"})
        self.assertEqual(DAMAGE_THEN_SWITCH_USER_MOVES, {"u-turn", "volt-switch", "flip-turn"})
        self.assertEqual(STATUS_THEN_SWITCH_USER_MOVES, {"parting-shot"})
        self.assertEqual(BATON_PASS_MOVE, "baton-pass")

    def test_live_roar_forces_target_switch(self):
        """Roar (parsed from the local API) forces the target to switch."""
        move = self.moves["roar"]
        user = make_pokemon("user")
        user.moves = [move]
        target = make_pokemon("target")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _perform_attack(user, target, move, 1000, 1000,
                        force_hit=True, force_effect=True, ignore_status_restrictions=True)
        self.assertEqual(target.name, "replacement")

    def test_live_dragon_tail_damages_then_forces_switch(self):
        """Dragon Tail (parsed from the local API) damages then forces a switch."""
        move = self.moves["dragon-tail"]
        user = make_pokemon("user")
        user.moves = [move]
        target = make_pokemon("target")
        target.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        _perform_attack(user, target, move, 1000, 1000,
                        force_hit=True, force_effect=True, ignore_status_restrictions=True)
        self.assertEqual(target.name, "replacement")
        self.assertLess(target.reserves[-1].current_hp, 1000)

    def test_live_u_turn_switches_user_not_target(self):
        """U-turn (parsed from the local API) switches the user, not the target."""
        move = self.moves["u-turn"]
        user = make_pokemon("user")
        user.moves = [move]
        user.reserves = [ReservePokemon(make_pokemon("replacement", hp=400), 300)]
        target = make_pokemon("target")
        _perform_attack(user, target, move, 1000, 1000,
                        force_hit=True, force_effect=True, ignore_status_restrictions=True)
        self.assertEqual(user.name, "replacement")
        self.assertEqual(target.name, "target")


if __name__ == "__main__":
    unittest.main()

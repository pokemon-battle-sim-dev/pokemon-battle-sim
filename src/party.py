"""PartyState — one side's party and its persistent per-pokémon HP.

The authoritative HP for every party member lives on
``PokemonBattleData.current_hp``. ``PartyState`` is the single place that reads
and writes that HP, so the old ``player_team_hps`` / ``opponent_team_hps`` lists
become a *derived view* rather than an independent second source of truth.

Team members are identified by their position in ``entries`` (an ordered list)
plus the stable ``id`` on each entry dict — never by species/name/dex number,
which cannot distinguish two individuals of the same species.

This module lives at the package top level (``src/party.py``) — alongside
``src/rng.py`` — so that ``src/battle.py`` can import it without creating an
import cycle through ``src.session``. ``src/session/party.py`` is kept only as a
backwards-compatible re-export.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional

from src.models import PokemonBattleData, ReservePokemon


@dataclass
class PartyState:
    """An ordered party of Pokémon with their persistent current HP."""

    entries: List[Dict]  # [{"id": str, "pokemon": PokemonBattleData}]

    def __len__(self) -> int:
        """Return the number of party members."""
        return len(self.entries)

    def all_hps(self) -> List[int]:
        """Return per-slot current HP (derived from each Pokémon's ``current_hp``)."""
        return [entry["pokemon"].current_hp for entry in self.entries]

    def hp_at(self, index: int) -> int:
        """Return the current HP of the member at ``index``."""
        return self.entries[index]["pokemon"].current_hp

    def set_hp(self, index: int, hp: int) -> None:
        """Set the current HP of the member at ``index``."""
        self.entries[index]["pokemon"].current_hp = int(hp)

    def pokemon_at(self, index: int) -> PokemonBattleData:
        """Return the Pokémon object at ``index``."""
        return self.entries[index]["pokemon"]

    def id_at(self, index: int):
        """Return the stable id of the entry at ``index``."""
        return self.entries[index].get("id")

    def alive_indices(self, *, exclude: Optional[int] = None) -> List[int]:
        """Indices of party members with positive HP, optionally excluding one."""
        return [
            index
            for index, entry in enumerate(self.entries)
            if entry["pokemon"].current_hp > 0 and index != exclude
        ]

    def rebuild_reserves(self) -> None:
        """Refresh each member's engine-compat ``reserves`` view from ``current_hp``.

        ``reserves`` is the in-place-switch view the engine reads; it is not an
        independent HP source. Rebuilding it here (from the authoritative
        ``current_hp``) keeps a later engine forced switch from seeing stale HP.
        """
        for index, entry in enumerate(self.entries):
            entry["pokemon"].reserves = [
                ReservePokemon(other["pokemon"], other["pokemon"].current_hp)
                for other_index, other in enumerate(self.entries)
                if other_index != index
            ]


def party_from_pokemon(active: PokemonBattleData) -> PartyState:
    """Build a ``PartyState`` from an active Pokémon and its ``reserves`` view.

    This is a convenience for callers (notably the test helpers and any engine
    code that only holds an ``active`` object) that still carry the old
    ``reserves`` model. The active Pokémon becomes slot 0 and each reserve
    becomes a following slot. The reserve's ``current_hp`` is copied onto the
    Pokémon object so the party's single source of HP is consistent.
    """
    entries: List[Dict] = [{"id": id(active), "pokemon": active}]
    for reserve in active.reserves:
        reserve.pokemon.current_hp = int(reserve.current_hp)
        entries.append({"id": id(reserve.pokemon), "pokemon": reserve.pokemon})
    return PartyState(entries)

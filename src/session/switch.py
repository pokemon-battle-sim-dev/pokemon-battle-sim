"""SwitchService — a single, side-agnostic switch operation.

The switch *operation* (validate → switch-out cleanup → switch-in → entry
hazards → entry ability → persistent-HP bookkeeping → events) is extracted here
so manual switches, forced substitutes and — in a later step — the engine's
in-place switch all share one implementation. The *turn orchestration*
(choosing the opponent's action, resolving end-of-turn effects, knockouts and
turn finalization) deliberately stays in ``BattleSession``.

The actual switch primitive now lives in ``src.battle.switch_member`` (the
team-index model); this service is a thin, behaviour-preserving wrapper that
returns the richer ``SwitchResult`` the session layer consumes.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional

from src.battle import switch_member
from src.models import PokemonBattleData
from src.party import PartyState


@dataclass
class SwitchResult:
    """The outcome of a single switch operation."""

    old_pokemon: PokemonBattleData
    new_pokemon: PokemonBattleData
    new_hp: int
    logs: List[str]


class SwitchService:
    """Perform a single team-index switch and its immediate effects."""

    def perform_switch(
        self,
        party: PartyState,
        active_idx: int,
        target_idx: int,
        *,
        side: str,
        opponent: Optional[PokemonBattleData] = None,
        active_hp: int,
    ) -> SwitchResult:
        """Switch the active member of ``party`` to ``target_idx``.

        ``side`` is ``"player"`` or ``"opponent"`` (used for event actor labels
        and recorder side-mapping). ``active_hp`` is the outgoing member's
        current HP, persisted so the benched member is not healed.
        """
        new_idx, new_hp, logs = switch_member(
            party,
            active_idx,
            target_idx,
            side=side,
            opponent=opponent,
            active_hp=active_hp,
        )
        return SwitchResult(
            old_pokemon=party.pokemon_at(active_idx),
            new_pokemon=party.pokemon_at(new_idx),
            new_hp=new_hp,
            logs=logs,
        )

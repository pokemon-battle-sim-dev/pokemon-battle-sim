"""BattleSession — a Streamlit-free manager for one complete Pokémon battle.

``BattleSession`` owns the *whole* battle lifecycle: party state, HP, the
``BattleState``, the battle log, the ordered ``BattleEvent`` stream, the
opponent AI, knockout/substitute handling and win/loss determination. It calls
the existing battle engine (``src.battle`` / ``src.effects`` / ``src.damage``)
for every actual game rule — it never re-implements damage, stat changes,
switching effects or turn order.

Design constraints honoured here:

* No ``import streamlit`` and no ``st.session_state`` access.
* Every public action takes explicit input and returns an explicit result.
* Illegal actions (acting after the battle ended, or picking a move while a
  substitute is required) raise ``ValueError`` instead of silently corrupting
  state.
* Each session owns its own ``random.Random`` and its own event stream, so two
  sessions in one process are fully independent.

HP / identity model (Step 2A):

    ``PokemonBattleData.current_hp`` is the single authoritative HP source and
    ``PartyState`` owns party membership + persistent state. The engine's switch
    path (``switch_member``, used by Roar / U-turn / Baton Pass / Dragon Tail /
    Healing Wish / Revival Blessing, etc.) no longer overwrites a Pokémon
    object's fields; it updates the active index and routes HP through
    ``current_hp``. ``reserves`` is only an engine-compat view rebuilt from
    ``current_hp``.

"""

from __future__ import annotations

import random
from copy import deepcopy
from dataclasses import dataclass
from enum import Enum
from typing import Dict, List, Optional

from src.battle import (
    _perform_attack,
    apply_end_of_turn_effects,
    execute_turn,
)
from src.battle_events import (
    BATTLE_END,
    FAINT,
    SWITCH_IN,
    TURN_END,
    BattleEvent,
    BattleEventRecorder,
    _record,
    active_recorder,
    begin_recording,
    stop_recording,
)
from src.models import (
    BattleState,
    Move,
    PokemonBattleData,
    title_name,
)
from src.i18n import normalize_lang, t
from src.session.ai import choose_opponent_move, next_alive_index
from src.session.party import PartyState
from src.session.switch import SwitchService
from src.rng import rng_scope


class SessionStatus(Enum):
    """Coarse lifecycle state of a battle session."""

    CREATED = "created"                    # constructed, not yet initialized
    WAITING_FOR_ACTION = "waiting_for_action"   # awaiting the player's move/switch
    WAITING_FOR_SWITCH = "waiting_for_switch"   # active fainted; substitute required
    FINISHED = "finished"                  # a winner (or draw) has been decided


@dataclass
class TurnResult:
    """The outcome of a single resolved player action."""

    turn: int
    logs: List[str]
    events: List[BattleEvent]
    winner: Optional[str]
    needs_switch: bool
    status: SessionStatus


def _handle_knockouts(
    state: BattleState,
    player_team: List[Dict],
    opponent_team: List[Dict],
    player_hps: List[int],
    opponent_hps: List[int],
    *,
    player_choice: bool = False,
    lang: str = "en",
) -> tuple:
    """Record FAINT and switch in replacements for any side that fainted.

    Returns ``(logs, needs_switch)``. The opponent always auto-switches to its
    first alive reserve. The player's replacement is deferred to an explicit
    choice when ``player_choice`` is True, or auto-selected when False (the
    latter kept for the Streamlit screen and backward-compatible tests).

    Kept as a module-level function (rather than only a method) so it remains
    importable from the Streamlit screen for backward-compatible tests.
    """
    logs: List[str] = []
    pi = state.player_idx
    oi = state.opponent_idx
    player_out = player_hps[pi] <= 0
    opponent_out = opponent_hps[oi] <= 0

    player_remaining = [i for i, hp in enumerate(player_hps) if hp > 0]
    opponent_remaining = [i for i, hp in enumerate(opponent_hps) if hp > 0]

    needs_switch = False

    if player_out:
        fallen = player_team[pi]["pokemon"]
        text = t(lang, "faint_player", name=title_name(fallen))
        _record(FAINT, actor="player", text=text, hp_updates={"player": 0})
        logs.append(text)
    if opponent_out:
        fallen = opponent_team[oi]["pokemon"]
        text = t(lang, "faint_opponent", name=title_name(fallen))
        _record(FAINT, actor="opponent", text=text, hp_updates={"opponent": 0})
        logs.append(text)

    if not player_remaining and not opponent_remaining:
        state.winner = "draw"
    elif not player_remaining:
        state.winner = "opponent"
    elif not opponent_remaining:
        state.winner = "player"
    else:
        if opponent_out:
            new_oi = next_alive_index(opponent_hps, oi)
            state.opponent_idx = new_oi
            recorder = active_recorder()
            if recorder is not None:
                recorder.remap(opponent=opponent_team[new_oi]["pokemon"])
            text = t(lang, "send_out_opponent",
                     name=title_name(opponent_team[new_oi]["pokemon"]))
            _record(SWITCH_IN, actor="opponent",
                    text=text, hp_updates={"opponent": int(opponent_hps[new_oi])})
            logs.append(text)
        if player_out:
            if player_choice:
                needs_switch = True
            else:
                new_pi = next_alive_index(player_hps, pi)
                state.player_idx = new_pi
                recorder = active_recorder()
                if recorder is not None:
                    recorder.remap(player=player_team[new_pi]["pokemon"])
                text = t(lang, "send_out_player",
                         name=title_name(player_team[new_pi]["pokemon"]))
                _record(SWITCH_IN, actor="player",
                        text=text, hp_updates={"player": int(player_hps[new_pi])})
                logs.append(text)

    state.player_hp = player_hps[state.player_idx]
    state.opponent_hp = opponent_hps[state.opponent_idx]
    return logs, needs_switch


class BattleSession:
    """Manage a complete battle, decoupled from any UI framework."""

    def __init__(
        self,
        player_team: List[Dict],
        opponent_team: List[Dict],
        *,
        mode: str = "normal",
        rng: Optional[random.Random] = None,
        metronome_catalog: Optional[Dict[str, Move]] = None,
        lang: str = "en",
        pvp: bool = False,
    ):
        """Construct a session from two built teams.

        ``player_team`` / ``opponent_team`` are lists of ``{"id": str,
        "pokemon": PokemonBattleData}``. The session defensively deep-copies the
        entire team object graph (entries, Pokémon, moves, stats, statuses, and
        any nested mutable battle state) so it fully owns its own Pokémon
        objects: mutating a session never leaks back into the caller's input
        teams, and two sessions built from the same input teams stay isolated.

        ``mode`` is ``"normal"`` or ``"fast"``. It is a frontend display-speed
        hint only (``"normal"`` replays a turn's events sequentially, ``"fast"``
        shows the turn result at once). It never changes battle rules: a player
        knockout always defers to an explicit substitute choice in both modes.
        """
        if mode not in ("normal", "fast", "pvp"):
            raise ValueError(f"unknown battle mode: {mode!r}")
        self.is_pvp = bool(pvp or mode == "pvp")
        if mode == "pvp":
            # "pvp" selects the two-human rule path; the playback speed hint
            # stays at its default ("normal") and can still be changed later.
            mode = "normal"
        # Deep-copy both teams in a single pass so any shared references within
        # the input object graph (e.g. the same object used as both player and
        # opponent, or two team members sharing a nested value) are preserved
        # inside the copy. This is the single ownership boundary: Factory.create
        # and direct construction both funnel through here; ``from_dict`` (which
        # bypasses ``__init__``) establishes the same isolation separately.
        self.player_team, self.opponent_team = deepcopy(
            (player_team, opponent_team)
        )
        self.mode = mode
        self.lang = normalize_lang(lang)

        self._rng = rng if rng is not None else random.Random()
        self._metronome_catalog = metronome_catalog

        # The party is the single source of per-pokémon HP (current_hp). It must
        # wrap the session's *own* copied teams (not the caller's originals), so
        # the party and the session share one object graph.
        self.player_party = PartyState(self.player_team)
        self.opponent_party = PartyState(self.opponent_team)
        self._switch_service = SwitchService()

        self.state: Optional[BattleState] = None
        self.battle_log: List[str] = []
        self.battle_log_turns: List[int] = []
        self.last_turn_summary: List[str] = []

        self._status = SessionStatus.CREATED
        self._events: List[BattleEvent] = []
        self._event_sequence = 0
        self._pending_turn_events: List[BattleEvent] = []
        self._needs_switch = False
        # PvP-only bookkeeping: actions parked from one side until the other
        # side also acts, and the sides still due to pick a forced substitute.
        self._pvp_pending_actions: Dict[str, dict] = {}
        self._pvp_forced_sides: List[str] = []

    # ------------------------------------------------------------------
    # Party HP views (derived from each Pokémon's persistent current_hp)
    # ------------------------------------------------------------------
    @property
    def player_team_hps(self) -> List[int]:
        """Derived per-slot HP view (kept for UI / knockout / backward-compat)."""
        return self.player_party.all_hps()

    @property
    def opponent_team_hps(self) -> List[int]:
        """Derived per-slot HP view (kept for UI / knockout / backward-compat)."""
        return self.opponent_party.all_hps()

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------
    def initialize(self) -> "BattleSession":
        """Set up the opening battle state and return ``self``.

        Gives each party member a ``reserves`` list of its teammates (so the
        engine's switch mechanics can operate), records the two opening log
        lines and creates the initial ``BattleState``.
        """
        self._rebuild_reserves()

        # The persistent HP starts full for every party member.
        for entry in self.player_team:
            entry["pokemon"].current_hp = entry["pokemon"].max_hp
        for entry in self.opponent_team:
            entry["pokemon"].current_hp = entry["pokemon"].max_hp

        player_active = self.player_team[0]["pokemon"]
        opponent_active = self.opponent_team[0]["pokemon"]
        self.state = BattleState(
            player_hp=player_active.max_hp,
            opponent_hp=opponent_active.max_hp,
            turn_count=1,
            winner=None,
            player_idx=0,
            opponent_idx=0,
        )
        self.battle_log = [
            t(self.lang, "opening_player", name=title_name(player_active)),
            t(self.lang, "opening_opponent", name=title_name(opponent_active)),
        ]
        self.battle_log_turns = [0, 0]
        self.last_turn_summary = []
        self._status = SessionStatus.WAITING_FOR_ACTION
        return self

    def _rebuild_reserves(self) -> None:
        """Refresh the engine-compat ``reserves`` view for both parties."""
        self.player_party.rebuild_reserves()
        self.opponent_party.rebuild_reserves()

    # ------------------------------------------------------------------
    # State accessors
    # ------------------------------------------------------------------
    @property
    def status(self) -> SessionStatus:
        """The session's current ``SessionStatus``."""
        return self._status

    def get_state(self) -> dict:
        """Return a live snapshot of the authoritative battle state."""
        return {
            "status": self._status,
            "mode": self.mode,
            "state": self.state,
            "player_team": self.player_team,
            "opponent_team": self.opponent_team,
            "player_team_hps": self.player_team_hps,
            "opponent_team_hps": self.opponent_team_hps,
        }

    def get_available_actions(self) -> dict:
        """Return which player actions are currently legal."""
        if self.is_pvp:
            return self._pvp_available_actions("player")
        if self._status is SessionStatus.WAITING_FOR_ACTION:
            return {"move": True, "switch": True, "needs_switch": False, "finished": False}
        if self._status is SessionStatus.WAITING_FOR_SWITCH:
            return {"move": False, "switch": True, "needs_switch": True, "finished": False}
        if self._status is SessionStatus.FINISHED:
            return {"move": False, "switch": False, "needs_switch": False, "finished": True}
        return {"move": False, "switch": False, "needs_switch": False, "finished": False}

    def _pvp_available_actions(self, side: str) -> dict:
        """Availability for one seat in a two-human battle."""
        status = self._status
        if status is SessionStatus.FINISHED:
            return {"move": False, "switch": False, "needs_switch": False, "finished": True}
        if status is SessionStatus.CREATED:
            return {"move": False, "switch": False, "needs_switch": False, "finished": False}
        owed = side in self.pvp_owed_sides()
        if status is SessionStatus.WAITING_FOR_SWITCH:
            return {"move": False, "switch": owed, "needs_switch": owed, "finished": False}
        return {"move": owed, "switch": owed, "needs_switch": False, "finished": False}

    def get_pvp_available_actions(self, side: str) -> dict:
        """Public seat-specific availability for PvP clients."""
        self._require_pvp()
        if side not in self._PVP_SIDES:
            raise ValueError(f"invalid side: {side!r}")
        return self._pvp_available_actions(side)

    def get_events(self, after_sequence: Optional[int] = None) -> List[BattleEvent]:
        """Return the battle's ordered events (optionally only newer ones)."""
        if after_sequence is None:
            return list(self._events)
        return [e for e in self._events if e.sequence > after_sequence]

    def check_battle_result(self) -> Optional[str]:
        """Return the winner (``"player"``/``"opponent"``/``"draw"``) or None."""
        return self.state.winner if self.state is not None else None

    def get_result(self) -> Optional[dict]:
        """Return a summary of the final result, or None while in progress."""
        if self.state is None or self.state.winner is None:
            return None
        return {
            "winner": self.state.winner,
            "turn_count": self.state.turn_count,
            "player_alive": sum(1 for hp in self.player_team_hps if hp > 0),
            "opponent_alive": sum(1 for hp in self.opponent_team_hps if hp > 0),
        }

    # ------------------------------------------------------------------
    # Action submission
    # ------------------------------------------------------------------
    def submit_move(self, move) -> TurnResult:
        """Resolve a turn in which the player attacks with ``move``.

        ``move`` may be an int index into the active Pokémon's move list, a
        move name, or a ``Move`` object.
        """
        if self.is_pvp:
            raise ValueError("pvp battles must use submit_pvp_move")
        self._require_acting()
        player = self.player_team[self.state.player_idx]["pokemon"]
        selected_move = self._resolve_move(player, move)
        return self._resolve_move_turn(player, selected_move)

    def submit_switch(self, pokemon_index: int) -> TurnResult:
        """Resolve a switch.

        While ``WAITING_FOR_SWITCH`` this performs the forced substitute after a
        knockout; while ``WAITING_FOR_ACTION`` it performs a manual switch
        (costing the player's action for the turn).
        """
        if self.is_pvp:
            raise ValueError("pvp battles must use submit_pvp_switch")
        if self._status is SessionStatus.FINISHED:
            raise ValueError("battle is already finished")
        if self._status is SessionStatus.CREATED:
            raise ValueError("battle has not been initialized")
        if not (0 <= pokemon_index < len(self.player_team)):
            raise ValueError(f"invalid team index: {pokemon_index}")
        if pokemon_index == self.state.player_idx:
            raise ValueError("cannot switch to the active Pokémon")

        if self._status is SessionStatus.WAITING_FOR_SWITCH:
            return self._resolve_forced_switch(pokemon_index)
        return self._resolve_manual_switch(pokemon_index)

    # ------------------------------------------------------------------
    # PvP (two-human) action submission
    # ------------------------------------------------------------------
    _PVP_SIDES = ("player", "opponent")

    def _require_pvp(self) -> None:
        if not self.is_pvp:
            raise ValueError("battle is not a pvp battle")

    def pvp_owed_sides(self) -> List[str]:
        """Return the seats that still owe an action in the current state."""
        if not self.is_pvp or self.state is None:
            return []
        if self._status is SessionStatus.WAITING_FOR_ACTION:
            return [s for s in self._PVP_SIDES if s not in self._pvp_pending_actions]
        if self._status is SessionStatus.WAITING_FOR_SWITCH:
            return list(self._pvp_forced_sides)
        return []

    def pvp_pending_sides(self) -> List[str]:
        """Return seats whose regular action is parked for this turn."""
        return [s for s in self._PVP_SIDES if s in self._pvp_pending_actions]

    def forfeit_pvp(self, side: str) -> TurnResult:
        """End a PvP battle immediately, awarding the win to the other seat.

        Forfeiting is final: any parked action or pending forced switch is
        discarded, a closing ``battle_end`` event is committed and the session
        moves to ``FINISHED``. The opponent sees the result on their next poll.
        """
        self._require_pvp()
        if side not in self._PVP_SIDES:
            raise ValueError(f"invalid side: {side!r}")
        if self._status is SessionStatus.FINISHED:
            raise ValueError("battle is already finished")
        if self._status is SessionStatus.CREATED or self.state is None:
            raise ValueError("battle has not been initialized")

        state = self.state
        state.winner = "opponent" if side == "player" else "player"
        self._pvp_pending_actions.clear()
        self._pvp_forced_sides = []
        self._pending_turn_events = []
        self._needs_switch = False

        turn = state.turn_count
        text = t(self.lang, "battle_forfeit")
        recorder = BattleEventRecorder(
            self.player_party.pokemon_at(state.player_idx),
            self.opponent_party.pokemon_at(state.opponent_idx),
            state.player_hp,
            state.opponent_hp,
        )
        event = recorder.finalize(
            BATTLE_END,
            text=text,
            hp_player=state.player_hp,
            hp_opponent=state.opponent_hp,
        )
        events = self._commit_events([event], turn)
        self.last_turn_summary = [text]
        self.battle_log.extend([text])
        self.battle_log_turns.append(turn)
        self._status = SessionStatus.FINISHED
        return TurnResult(
            turn=turn,
            logs=[text],
            events=events,
            winner=state.winner,
            needs_switch=False,
            status=self._status,
        )

    def _pvp_team_and_party(self, side: str):
        if side == "player":
            return self.player_team, self.player_party, self.state.player_idx
        return self.opponent_team, self.opponent_party, self.state.opponent_idx

    def _pvp_require_status(self, side: str) -> None:
        self._require_pvp()
        if side not in self._PVP_SIDES:
            raise ValueError(f"invalid side: {side!r}")
        if self._status is SessionStatus.FINISHED:
            raise ValueError("battle is already finished")
        if self._status is SessionStatus.CREATED:
            raise ValueError("battle has not been initialized")
        if side not in self.pvp_owed_sides():
            if self._status is SessionStatus.WAITING_FOR_SWITCH and side in self._pvp_forced_sides:
                raise ValueError("a substitute must be chosen before acting")
            raise ValueError(f"not awaiting an action from side: {side}")

    def submit_pvp_move(self, side: str, move_index: int) -> TurnResult:
        """Park/execute ``side``'s move choice; resolves once both sides chose."""
        self._pvp_require_status(side)
        if self._status is SessionStatus.WAITING_FOR_SWITCH:
            raise ValueError("a substitute must be chosen before acting")
        team, party, active_idx = self._pvp_team_and_party(side)
        active = party.pokemon_at(active_idx)
        if (
            not isinstance(move_index, int)
            or isinstance(move_index, bool)
            or not (0 <= move_index < len(active.moves))
        ):
            raise ValueError(f"invalid move index: {move_index!r}")
        if active.moves[move_index].current_pp <= 0:
            raise ValueError("the selected move has no PP left")
        self._pvp_pending_actions[side] = {"type": "move", "move_index": move_index}
        return self._advance_pvp_or_wait()

    def submit_pvp_switch(self, side: str, target_index: int) -> TurnResult:
        """Park a regular switch, or resolve a forced substitute switch."""
        self._pvp_require_status(side)
        team, party, active_idx = self._pvp_team_and_party(side)
        if (
            not isinstance(target_index, int)
            or isinstance(target_index, bool)
            or not (0 <= target_index < len(team))
        ):
            raise ValueError(f"invalid team index: {target_index}")
        if target_index == active_idx:
            raise ValueError("cannot switch to the active Pokémon")
        if party.hp_at(target_index) <= 0:
            raise ValueError("the chosen Pokémon has fainted")
        if self._status is SessionStatus.WAITING_FOR_SWITCH:
            return self._resolve_pvp_forced_switch(side, target_index)
        self._pvp_pending_actions[side] = {"type": "switch", "target_index": target_index}
        return self._advance_pvp_or_wait()

    def _advance_pvp_or_wait(self) -> TurnResult:
        state = self.state
        if len(self._pvp_pending_actions) == 2:
            player_action = self._pvp_pending_actions.pop("player")
            opponent_action = self._pvp_pending_actions.pop("opponent")
            return self._resolve_pvp_round(player_action, opponent_action)
        return TurnResult(
            turn=state.turn_count,
            logs=[],
            events=[],
            winner=state.winner,
            needs_switch="player" in self._pvp_forced_sides,
            status=self._status,
        )

    def _resolve_pvp_round(self, player_action: dict, opponent_action: dict) -> TurnResult:
        """Resolve a complete turn in which both seats submitted an action."""
        state = self.state
        player = self.player_party.pokemon_at(state.player_idx)
        opponent = self.opponent_party.pokemon_at(state.opponent_idx)
        p_kind = player_action["type"]
        o_kind = opponent_action["type"]

        begin_recording(player, opponent, state.player_hp, state.opponent_hp)
        try:
            with rng_scope(self._rng):
                summary: List[str] = []
                if p_kind == "move" and o_kind == "move":
                    player_move = self._resolve_move(player, player_action["move_index"])
                    opponent_move = self._resolve_move(opponent, opponent_action["move_index"])
                    player_idx_ref = [state.player_idx]
                    opponent_idx_ref = [state.opponent_idx]
                    summary = execute_turn(
                        state=state,
                        player=player,
                        opponent=opponent,
                        player_move=player_move,
                        opponent_move=opponent_move,
                        player_party=self.player_party,
                        opponent_party=self.opponent_party,
                        player_idx=player_idx_ref,
                        opponent_idx=opponent_idx_ref,
                        metronome_catalog=self._metronome_catalog,
                    )
                    state.player_idx = player_idx_ref[0]
                    state.opponent_idx = opponent_idx_ref[0]
                elif p_kind == "switch" and o_kind == "switch":
                    player_result = self._switch_service.perform_switch(
                        self.player_party, state.player_idx, player_action["target_index"],
                        side="player", opponent=opponent, active_hp=state.player_hp,
                    )
                    state.player_idx = player_action["target_index"]
                    state.player_hp = player_result.new_hp
                    summary = list(player_result.logs)
                    opponent_result = self._switch_service.perform_switch(
                        self.opponent_party, state.opponent_idx, opponent_action["target_index"],
                        side="opponent",
                        opponent=self.player_party.pokemon_at(state.player_idx),
                        active_hp=state.opponent_hp,
                    )
                    state.opponent_idx = opponent_action["target_index"]
                    state.opponent_hp = opponent_result.new_hp
                    summary += opponent_result.logs
                elif p_kind == "switch":
                    # Player switches first; the opponent then attacks the
                    # replacement (mirrors the AI manual-switch path).
                    opponent_move = self._resolve_move(opponent, opponent_action["move_index"])
                    player_result = self._switch_service.perform_switch(
                        self.player_party, state.player_idx, player_action["target_index"],
                        side="player", opponent=opponent, active_hp=state.player_hp,
                    )
                    state.player_idx = player_action["target_index"]
                    state.player_hp = player_result.new_hp
                    new_pokemon = player_result.new_pokemon
                    summary = list(player_result.logs)
                    if state.opponent_hp > 0 and state.player_hp > 0:
                        player_idx_ref = [state.player_idx]
                        opponent_idx_ref = [state.opponent_idx]
                        state.opponent_hp, state.player_hp, attack_logs = _perform_attack(
                            opponent, new_pokemon, opponent_move, state.opponent_hp, state.player_hp,
                            attacker_party=self.opponent_party, defender_party=self.player_party,
                            attacker_idx=opponent_idx_ref, defender_idx=player_idx_ref,
                            metronome_catalog=self._metronome_catalog,
                        )
                        state.opponent_idx = opponent_idx_ref[0]
                        state.player_idx = player_idx_ref[0]
                        summary.extend(attack_logs)
                else:
                    # Opponent switches first; the player then attacks the
                    # replacement from the other seat.
                    player_move = self._resolve_move(player, player_action["move_index"])
                    opponent_result = self._switch_service.perform_switch(
                        self.opponent_party, state.opponent_idx, opponent_action["target_index"],
                        side="opponent", opponent=player, active_hp=state.opponent_hp,
                    )
                    state.opponent_idx = opponent_action["target_index"]
                    state.opponent_hp = opponent_result.new_hp
                    new_opponent = opponent_result.new_pokemon
                    summary = list(opponent_result.logs)
                    if state.player_hp > 0 and state.opponent_hp > 0:
                        player_idx_ref = [state.player_idx]
                        opponent_idx_ref = [state.opponent_idx]
                        state.player_hp, state.opponent_hp, attack_logs = _perform_attack(
                            player, new_opponent, player_move, state.player_hp, state.opponent_hp,
                            attacker_party=self.player_party, defender_party=self.opponent_party,
                            attacker_idx=player_idx_ref, defender_idx=opponent_idx_ref,
                            metronome_catalog=self._metronome_catalog,
                        )
                        state.player_idx = player_idx_ref[0]
                        state.opponent_idx = opponent_idx_ref[0]
                        summary.extend(attack_logs)

                # Moves may have switched the active members (U-turn, Roar, ...).
                player = self.player_party.pokemon_at(state.player_idx)
                opponent = self.opponent_party.pokemon_at(state.opponent_idx)
                summary += apply_end_of_turn_effects(
                    state=state, player=player, opponent=opponent
                )

            self.player_party.set_hp(state.player_idx, state.player_hp)
            self.opponent_party.set_hp(state.opponent_idx, state.opponent_hp)

            knockout_logs, forced_sides = self._handle_pvp_knockouts()
            summary += knockout_logs
            return self._finish_pvp_resolution(summary, forced_sides)
        except Exception:
            stop_recording()
            raise

    def _handle_pvp_knockouts(self) -> tuple:
        """Record faints for both seats and report which need a substitute."""
        state = self.state
        player_hps = self.player_team_hps
        opponent_hps = self.opponent_team_hps
        pi = state.player_idx
        oi = state.opponent_idx
        player_out = player_hps[pi] <= 0
        opponent_out = opponent_hps[oi] <= 0
        player_remaining = [i for i, hp in enumerate(player_hps) if hp > 0]
        opponent_remaining = [i for i, hp in enumerate(opponent_hps) if hp > 0]

        logs: List[str] = []
        if player_out:
            fallen = self.player_team[pi]["pokemon"]
            text = t(self.lang, "faint_player", name=title_name(fallen))
            _record(FAINT, actor="player", text=text, hp_updates={"player": 0})
            logs.append(text)
        if opponent_out:
            fallen = self.opponent_team[oi]["pokemon"]
            text = t(self.lang, "faint_opponent", name=title_name(fallen))
            _record(FAINT, actor="opponent", text=text, hp_updates={"opponent": 0})
            logs.append(text)

        forced: List[str] = []
        state.winner = None
        if not player_remaining and not opponent_remaining:
            state.winner = "draw"
        elif not player_remaining:
            state.winner = "opponent"
        elif not opponent_remaining:
            state.winner = "player"
        else:
            if player_out:
                forced.append("player")
            if opponent_out:
                forced.append("opponent")
        state.player_hp = player_hps[pi]
        state.opponent_hp = opponent_hps[oi]
        return logs, forced

    def _finish_pvp_resolution(self, summary: List[str], forced_sides: List[str]) -> TurnResult:
        """Commit events/logs and either request substitutes or advance the turn."""
        state = self.state
        turn = state.turn_count
        self.last_turn_summary = summary
        self.battle_log.extend(summary)
        self.battle_log_turns.extend([turn] * len(summary))
        self._pending_turn_events = []

        if forced_sides:
            events = self._commit_events(stop_recording(), turn)
            self._pvp_forced_sides = list(forced_sides)
            self._needs_switch = "player" in forced_sides
            self._status = SessionStatus.WAITING_FOR_SWITCH
            return TurnResult(
                turn=turn, logs=summary, events=events, winner=None,
                needs_switch=self._needs_switch, status=self._status,
            )

        recorder = active_recorder()
        if recorder is not None:
            recorder.finalize(
                TURN_END,
                text=t(self.lang, "turn_end", turn=turn),
                hp_player=state.player_hp,
                hp_opponent=state.opponent_hp,
            )
            if state.winner is not None:
                recorder.finalize(
                    BATTLE_END,
                    text=t(self.lang, "battle_end_win" if state.winner == "player"
                           else "battle_end_lose"),
                    hp_player=state.player_hp,
                    hp_opponent=state.opponent_hp,
                )
        events = self._commit_events(stop_recording(), turn)
        self._pvp_forced_sides = []
        self._needs_switch = False
        self._advance_or_finish()
        return TurnResult(
            turn=turn, logs=summary, events=events, winner=state.winner,
            needs_switch=False, status=self._status,
        )

    def _resolve_pvp_forced_switch(self, side: str, new_idx: int) -> TurnResult:
        """Switch in a substitute chosen by ``side`` after a knockout."""
        state = self.state
        team, party, _ = self._pvp_team_and_party(side)
        new_pokemon = party.pokemon_at(new_idx)
        if side == "player":
            state.player_idx = new_idx
            state.player_hp = party.hp_at(new_idx)
        else:
            state.opponent_idx = new_idx
            state.opponent_hp = party.hp_at(new_idx)

        player = self.player_party.pokemon_at(state.player_idx)
        opponent = self.opponent_party.pokemon_at(state.opponent_idx)
        begin_recording(player, opponent, state.player_hp, state.opponent_hp)
        switch_text = t(
            self.lang,
            "send_out_player" if side == "player" else "send_out_opponent",
            name=title_name(new_pokemon),
        )
        turn = state.turn_count
        try:
            recorder = active_recorder()
            if recorder is not None:
                recorder.remap(**{side: new_pokemon})
            _record(
                SWITCH_IN,
                actor=side,
                text=switch_text,
                hp_updates={side: state.player_hp if side == "player" else state.opponent_hp},
            )
            if side in self._pvp_forced_sides:
                self._pvp_forced_sides.remove(side)
            if self._pvp_forced_sides:
                # The other seat still owes its substitute; keep the turn open.
                switch_events = stop_recording()
            else:
                if recorder is not None:
                    recorder.finalize(
                        TURN_END,
                        text=t(self.lang, "turn_end", turn=turn),
                        hp_player=state.player_hp,
                        hp_opponent=state.opponent_hp,
                    )
                    if state.winner is not None:
                        recorder.finalize(
                            BATTLE_END,
                            text=t(self.lang, "battle_end_win" if state.winner == "player"
                                   else "battle_end_lose"),
                            hp_player=state.player_hp,
                            hp_opponent=state.opponent_hp,
                        )
                switch_events = stop_recording()
        except Exception:
            stop_recording()
            raise

        self._pending_turn_events = []
        merged_events = self._commit_events(switch_events, turn)
        self.battle_log.append(switch_text)
        self.battle_log_turns.append(turn)
        self.last_turn_summary.append(switch_text)
        self._needs_switch = "player" in self._pvp_forced_sides
        if self._needs_switch:
            self._status = SessionStatus.WAITING_FOR_SWITCH
            return TurnResult(
                turn=turn, logs=[switch_text], events=merged_events, winner=None,
                needs_switch=True, status=self._status,
            )
        self._advance_or_finish()
        return TurnResult(
            turn=turn, logs=[switch_text], events=merged_events, winner=state.winner,
            needs_switch=False, status=self._status,
        )

    # ------------------------------------------------------------------
    # Internal: action resolution (mirrors the prior UI orchestration)
    # ------------------------------------------------------------------
    def _require_acting(self) -> None:
        """Raise unless the player may currently submit an action."""
        if self._status is SessionStatus.FINISHED:
            raise ValueError("battle is already finished")
        if self._status is SessionStatus.CREATED:
            raise ValueError("battle has not been initialized")
        if self._status is SessionStatus.WAITING_FOR_SWITCH:
            raise ValueError("a substitute must be chosen before acting")

    def _resolve_move(self, player: PokemonBattleData, move) -> Move:
        """Normalize a move specifier (index/name/``Move``) to a ``Move``."""
        if isinstance(move, Move):
            return move
        if isinstance(move, int):
            if not (0 <= move < len(player.moves)):
                raise ValueError(f"invalid move index: {move}")
            return player.moves[move]
        if isinstance(move, str):
            for candidate in player.moves:
                if candidate.name == move:
                    return candidate
            raise ValueError(f"unknown move: {move}")
        raise ValueError(f"invalid move specifier: {move!r}")

    def _active(self):
        """Return the player's active Pokémon."""
        return self.player_team[self.state.player_idx]["pokemon"]

    def _opponent(self):
        """Return the opponent's active Pokémon."""
        return self.opponent_team[self.state.opponent_idx]["pokemon"]

    def _resolve_move_turn(self, player: PokemonBattleData, selected_move: Move) -> TurnResult:
        """Resolve a full turn where the player uses ``selected_move``."""
        opponent = self._opponent()
        state = self.state
        pi = state.player_idx
        oi = state.opponent_idx

        begin_recording(player, opponent, state.player_hp, state.opponent_hp)
        try:
            with rng_scope(self._rng):
                opponent_move = choose_opponent_move(
                    opponent,
                    self._rng,
                    player=player,
                    difficulty=getattr(self, "ai_difficulty", "normal"),
                    opponent_hp=state.opponent_hp,
                    player_hp=state.player_hp,
                )
                player_idx_ref = [pi]
                opponent_idx_ref = [oi]
                summary = execute_turn(
                    state=state,
                    player=player,
                    opponent=opponent,
                    player_move=selected_move,
                    opponent_move=opponent_move,
                    player_party=self.player_party,
                    opponent_party=self.opponent_party,
                    player_idx=player_idx_ref,
                    opponent_idx=opponent_idx_ref,
                    metronome_catalog=self._metronome_catalog,
                )
                # A move may have switched the user/target out (U-turn, Roar,
                # Dragon Tail, Baton Pass, ...): re-point the active members.
                state.player_idx = player_idx_ref[0]
                state.opponent_idx = opponent_idx_ref[0]
                player = self.player_party.pokemon_at(state.player_idx)
                opponent = self.opponent_party.pokemon_at(state.opponent_idx)
                summary += apply_end_of_turn_effects(
                    state=state, player=player, opponent=opponent
                )

            self.player_party.set_hp(state.player_idx, state.player_hp)
            self.opponent_party.set_hp(state.opponent_idx, state.opponent_hp)

            knockout_logs, needs_switch = self._handle_knockouts(
                player_choice=True
            )
            summary += knockout_logs

            return self._finish_resolution(summary, needs_switch)
        except Exception:
            stop_recording()
            raise

    def _resolve_manual_switch(self, new_idx: int) -> TurnResult:
        """Resolve a manual switch (costs the player's action for the turn)."""
        state = self.state
        old_idx = state.player_idx
        oi = state.opponent_idx
        opponent = self.opponent_team[oi]["pokemon"]
        old_pokemon = self.player_team[old_idx]["pokemon"]

        begin_recording(old_pokemon, opponent, state.player_hp, state.opponent_hp)
        try:
            with rng_scope(self._rng):
                # SwitchService performs the switch operation itself (validate,
                # switch-out cleanup, switch-in, entry hazards/ability, HP
                # bookkeeping, events); this method keeps only the turn
                # orchestration below.
                result = self._switch_service.perform_switch(
                    self.player_party, old_idx, new_idx,
                    side="player", opponent=opponent, active_hp=state.player_hp,
                )
                new_pokemon = result.new_pokemon
                state.player_idx = new_idx
                state.player_hp = result.new_hp
                logs = list(result.logs)

                opponent_move = choose_opponent_move(
                    opponent,
                    self._rng,
                    player=new_pokemon,
                    difficulty=getattr(self, "ai_difficulty", "normal"),
                    opponent_hp=state.opponent_hp,
                    player_hp=state.player_hp,
                )
                player_idx_ref = [new_idx]
                opponent_idx_ref = [oi]
                if state.opponent_hp > 0 and state.player_hp > 0:
                    state.opponent_hp, state.player_hp, attack_logs = _perform_attack(
                        opponent, new_pokemon, opponent_move, state.opponent_hp, state.player_hp,
                        attacker_party=self.opponent_party, defender_party=self.player_party,
                        attacker_idx=opponent_idx_ref, defender_idx=player_idx_ref,
                        metronome_catalog=self._metronome_catalog,
                    )
                    state.opponent_idx = opponent_idx_ref[0]
                    state.player_idx = player_idx_ref[0]
                    opponent = self.opponent_party.pokemon_at(state.opponent_idx)
                    new_pokemon = self.player_party.pokemon_at(state.player_idx)
                    logs.extend(attack_logs)

                logs += apply_end_of_turn_effects(
                    state=state, player=new_pokemon, opponent=opponent
                )

            self.player_party.set_hp(state.player_idx, state.player_hp)
            self.opponent_party.set_hp(state.opponent_idx, state.opponent_hp)

            knockout_logs, needs_switch = self._handle_knockouts(
                player_choice=True
            )
            logs += knockout_logs

            return self._finish_resolution(logs, needs_switch)
        except Exception:
            stop_recording()
            raise

    def _resolve_forced_switch(self, new_idx: int) -> TurnResult:
        """Switch in the player-chosen substitute after a knockout.

        The attack portion of the turn was already resolved (and its events
        stashed in ``_pending_turn_events``). This records the switch-in and
        the turn/battle end, then merges everything into one turn's event list.
        """
        if self.player_party.hp_at(new_idx) <= 0:
            raise ValueError("the chosen Pokémon has fainted")

        state = self.state
        new_pokemon = self.player_team[new_idx]["pokemon"]
        state.player_idx = new_idx
        state.player_hp = self.player_party.hp_at(new_idx)

        opponent = self.opponent_team[state.opponent_idx]["pokemon"]
        begin_recording(new_pokemon, opponent, state.player_hp, state.opponent_hp)
        try:
            recorder = active_recorder()
            if recorder is not None:
                recorder.remap(player=new_pokemon)
            _record(SWITCH_IN, actor="player",
                    text=t(self.lang, "send_out_player", name=title_name(new_pokemon)),
                    hp_updates={"player": state.player_hp})
            if recorder is not None:
                recorder.finalize(
                    TURN_END,
                    text=t(self.lang, "turn_end", turn=state.turn_count),
                    hp_player=state.player_hp,
                    hp_opponent=state.opponent_hp,
                )
                if state.winner is not None:
                    recorder.finalize(
                        BATTLE_END,
                        text=t(self.lang, "battle_end_win" if state.winner == "player"
                               else "battle_end_lose"),
                        hp_player=state.player_hp,
                        hp_opponent=state.opponent_hp,
                    )
            switch_events = stop_recording()
        except Exception:
            stop_recording()
            raise

        switch_log = t(self.lang, "send_out_player", name=title_name(new_pokemon))
        self.battle_log.append(switch_log)
        self.battle_log_turns.append(state.turn_count)
        self.last_turn_summary.append(switch_log)

        # The attack-phase events (including the FAINT) were already committed
        # by _finish_resolution; only the switch-in events remain to commit.
        turn = state.turn_count
        self._pending_turn_events = []
        merged_events = self._commit_events(switch_events, turn)

        self._needs_switch = False
        self._advance_or_finish()

        return TurnResult(
            turn=turn,
            logs=[switch_log],
            events=merged_events,
            winner=state.winner,
            needs_switch=False,
            status=self._status,
        )

    # ------------------------------------------------------------------
    # Internal: knockout / finalization
    # ------------------------------------------------------------------
    def _handle_knockouts(self, *, player_choice: bool) -> tuple:
        """Record FAINT and switch in replacements for any side that fainted."""
        return _handle_knockouts(
            self.state,
            self.player_team,
            self.opponent_team,
            self.player_team_hps,
            self.opponent_team_hps,
            player_choice=player_choice,
            lang=self.lang,
        )

    def _finish_resolution(self, summary: List[str], needs_switch: bool) -> TurnResult:
        """Commit turn logs/events and transition to the next state."""
        state = self.state
        turn = state.turn_count

        self.last_turn_summary = summary
        self.battle_log.extend(summary)
        self.battle_log_turns.extend([turn] * len(summary))

        if needs_switch:
            # The player must choose a substitute, but the attack-phase events
            # (including the FAINT) are still returned so normal-speed playback
            # can animate the knockout before the substitute prompt appears.
            # Fast mode simply applies them at once, exactly as before.
            events = self._commit_events(stop_recording(), turn)
            self._needs_switch = True
            self._status = SessionStatus.WAITING_FOR_SWITCH
            return TurnResult(
                turn=turn, logs=summary, events=events, winner=state.winner,
                needs_switch=True, status=self._status,
            )

        recorder = active_recorder()
        if recorder is not None:
            recorder.finalize(
                TURN_END,
                text=t(self.lang, "turn_end", turn=turn),
                hp_player=state.player_hp,
                hp_opponent=state.opponent_hp,
            )
            if state.winner is not None:
                recorder.finalize(
                    BATTLE_END,
                    text=t(self.lang, "battle_end_win" if state.winner == "player"
                           else "battle_end_lose"),
                    hp_player=state.player_hp,
                    hp_opponent=state.opponent_hp,
                )
        events = self._commit_events(stop_recording(), turn)

        self._advance_or_finish()
        return TurnResult(
            turn=turn, logs=summary, events=events, winner=state.winner,
            needs_switch=False, status=self._status,
        )

    def _advance_or_finish(self) -> None:
        """Advance to the next turn or mark the battle finished."""
        if self.state.winner is not None:
            self._status = SessionStatus.FINISHED
        else:
            self.state.turn_count += 1
            self._status = SessionStatus.WAITING_FOR_ACTION

    def _commit_events(self, events: List[BattleEvent], turn: int) -> List[BattleEvent]:
        """Stamp global ordering on events and append them to the session log."""
        for event in events:
            event.sequence = self._event_sequence
            event.turn = turn
            self._event_sequence += 1
            self._events.append(event)
        return events

    # ------------------------------------------------------------------
    # Serialization (JSON-compatible; no pickle)
    # ------------------------------------------------------------------
    def to_dict(self) -> dict:
        """Export the complete battle state as a JSON-serializable dict."""
        return {
            "mode": self.mode,
            "lang": self.lang,
            "status": self._status.value,
            "rng": _rng_state_to_dict(self._rng),
            "state": self.state.to_dict() if self.state is not None else None,
            "player_team": [
                {"id": entry.get("id"), "pokemon": entry["pokemon"].to_dict()}
                for entry in self.player_team
            ],
            "opponent_team": [
                {"id": entry.get("id"), "pokemon": entry["pokemon"].to_dict()}
                for entry in self.opponent_team
            ],
            "battle_log": list(self.battle_log),
            "battle_log_turns": list(self.battle_log_turns),
            "last_turn_summary": list(self.last_turn_summary),
            "events": [e.to_dict() for e in self._events],
            "event_sequence": self._event_sequence,
            "pending_turn_events": [e.to_dict() for e in self._pending_turn_events],
            "needs_switch": self._needs_switch,
            "pvp": self.is_pvp,
            "pvp_pending_actions": deepcopy(self._pvp_pending_actions),
            "pvp_forced_sides": list(self._pvp_forced_sides),
        }

    @classmethod
    def from_dict(cls, data: dict) -> "BattleSession":
        """Rebuild a session from ``to_dict`` output; play continues normally.

        The Metronome move catalog is intentionally *not* serialized (it is
        read-only shared data injected by the host). Re-inject it after restore
        by setting ``session._metronome_catalog = catalog`` (as
        :meth:`BattleSessionFactory.restore` does) before the next turn if
        Metronome is needed.

        ``from_dict`` bypasses ``__init__``, so it establishes the same input
        ownership isolation here: the serialized ``data`` is deep-copied once,
        which guarantees that (a) two restores from the same ``data`` share no
        nested Pokémon / move / stat containers, and (b) the caller's ``data``
        is never mutated.
        """
        data = deepcopy(data)
        session = cls.__new__(cls)
        session.mode = data["mode"]
        session.lang = normalize_lang(data.get("lang", "en"))
        session._rng = _rng_state_from_dict(data["rng"])
        session._metronome_catalog = None
        session.state = BattleState.from_dict(data["state"]) if data.get("state") else None
        session.player_team = [
            {"id": entry.get("id"), "pokemon": PokemonBattleData.from_dict(entry["pokemon"])}
            for entry in data["player_team"]
        ]
        session.opponent_team = [
            {"id": entry.get("id"), "pokemon": PokemonBattleData.from_dict(entry["pokemon"])}
            for entry in data["opponent_team"]
        ]
        # Rebuild the party HP view (per-pokémon current_hp is authoritative and
        # already restored by PokemonBattleData.from_dict).
        session.player_party = PartyState(session.player_team)
        session.opponent_party = PartyState(session.opponent_team)
        session._switch_service = SwitchService()
        # Rebuild the per-team ``reserves`` lists (they form an object cycle and
        # are deliberately left out of the serialized form).
        session._rebuild_reserves()
        session.battle_log = list(data["battle_log"])
        session.battle_log_turns = list(data["battle_log_turns"])
        session.last_turn_summary = list(data["last_turn_summary"])
        session._events = [BattleEvent.from_dict(e) for e in data.get("events", [])]
        session._event_sequence = data["event_sequence"]
        session._pending_turn_events = [
            BattleEvent.from_dict(e) for e in data.get("pending_turn_events", [])
        ]
        session._needs_switch = data.get("needs_switch", False)
        session._status = SessionStatus(data["status"])
        session.is_pvp = bool(data.get("pvp", False))
        session._pvp_pending_actions = deepcopy(data.get("pvp_pending_actions", {}))
        session._pvp_forced_sides = list(data.get("pvp_forced_sides", []))
        return session


def _rng_state_to_dict(rng: random.Random) -> dict:
    """Serialize a ``random.Random`` state to a JSON-safe dict."""
    version, state, gauss_next = rng.getstate()
    return {"version": version, "state": list(state), "gauss_next": gauss_next}


def _rng_state_from_dict(data: dict) -> random.Random:
    """Restore a ``random.Random`` from a serialized state."""
    rng = random.Random()
    rng.setstate((data["version"], tuple(data["state"]), data["gauss_next"]))
    return rng

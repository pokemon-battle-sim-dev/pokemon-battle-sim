"""Battle session management layer (independent of Streamlit).

``BattleSession`` orchestrates a complete battle on top of the existing engine,
moving all the turn/switch/knockout/win-loss orchestration out of the UI. The
UI (or a future FastAPI backend) only submits actions and renders the returned
state and events.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from src.session.ai import choose_opponent_move, next_alive_index
from src.session.battle_session import BattleSession, SessionStatus, TurnResult
from src.session.factory import BattleSessionFactory
from src.session.party import PartyState
from src.session.switch import SwitchResult, SwitchService
from src.rng import rng_scope

__all__ = [
    "BattleSession",
    "BattleSessionFactory",
    "PartyState",
    "SessionStatus",
    "SwitchResult",
    "SwitchService",
    "TurnResult",
    "choose_opponent_move",
    "next_alive_index",
    "rng_scope",
]

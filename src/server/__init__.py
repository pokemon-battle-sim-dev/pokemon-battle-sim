"""FastAPI backend layer for the Pokémon battle simulator.

This package wraps the existing ``BattleSession`` engine behind an HTTP API.
It introduces no battle rules of its own: every state mutation is delegated to
``BattleSession`` via ``BattleSessionManager``.

"""

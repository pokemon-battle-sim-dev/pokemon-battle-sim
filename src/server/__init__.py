"""FastAPI backend layer for the Pokémon battle simulator.

This package wraps the existing ``BattleSession`` engine behind an HTTP API.
It introduces no battle rules of its own: every state mutation is delegated to
``BattleSession`` via ``BattleSessionManager``.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

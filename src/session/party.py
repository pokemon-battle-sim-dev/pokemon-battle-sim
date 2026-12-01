"""Backwards-compatible re-export of ``PartyState``.

The real implementation now lives at ``src/party.py`` (package top level) so the
engine can import it without an import cycle. This module is kept so existing
imports of ``src.session.party.PartyState`` keep working.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from src.party import PartyState, party_from_pokemon

__all__ = ["PartyState", "party_from_pokemon"]

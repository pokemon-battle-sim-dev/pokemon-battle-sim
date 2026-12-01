"""FastAPI application entry point for the Pokémon battle simulator.

Run locally with::

    python -m uvicorn src.server.app:app --reload

Then open ``/docs`` for the interactive API, or hit ``/health``.

The app is built by :func:`create_app`, which owns a single
``BattleSessionManager`` (one in-memory registry + per-battle locks). Tests can
call ``create_app()`` to get a fresh, isolated app.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.server.routes.battles import router as battles_router
from src.server.routes.pokedex import router as pokedex_router
from src.server.schemas import HealthResponse
from src.server.session_manager import BattleSessionManager

logger = logging.getLogger("pokemon.server")


def create_app(manager: BattleSessionManager | None = None) -> FastAPI:
    """Build a FastAPI app with CORS, routes, and a fresh session manager."""
    app = FastAPI(title="Pokemon Battle Simulator API", version="0.1.0")
    app.state.manager = manager if manager is not None else BattleSessionManager()
    app.state._catalog_status = {
        "status": "NOT_STARTED", "task_id": None, "step": 0, "total_steps": 3,
        "progress": 0, "message": "", "completed": False, "error": None,
        "error_code": None,
    }

    # The React dev server (Vite) runs on a different origin; allow it during
    # local development so the frontend can call the API directly.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health", response_model=HealthResponse)
    async def health() -> dict:
        """Health-check endpoint returning ``{"status": "ok"}``."""
        return {"status": "ok"}

    @app.exception_handler(Exception)
    async def _unexpected_exception_handler(request: Request, exc: Exception):
        # Unexpected program errors: log the full traceback server-side, return
        # a generic 500 to the client, and never leak the stack. BattleSession
        # has no transaction rollback (Phase 3D), so after a 500 the client must
        # treat the operation as failed — the session may be in an undefined
        # state and the client should re-read state before continuing.
        """Log unexpected errors and return a generic 500 response."""
        logger.exception(
            "Unhandled error handling %s %s", request.method, request.url.path
        )
        return JSONResponse(
            status_code=500,
            content={"detail": {"code": "INTERNAL_ERROR", "message": "An unexpected error occurred."}},
        )

    app.include_router(battles_router, prefix="/api/v1")
    app.include_router(pokedex_router, prefix="/api/v1")
    return app


# Module-level app for `uvicorn src.server.app:app`.
app = create_app()

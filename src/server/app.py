"""FastAPI application entry point for the Pokémon battle simulator.

Run locally with::

    python -m uvicorn src.server.app:app --reload

Then open ``/docs`` for the interactive API, or hit ``/health``.

The app is built by :func:`create_app`, which owns a single
``BattleSessionManager`` (one in-memory registry + per-battle locks). Tests can
call ``create_app()`` to get a fresh, isolated app.

"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.server.account_db import AccountError, init_db
from src.server.routes.accounts import router as accounts_router
from src.server.routes.battles import router as battles_router
from src.server.routes.pokedex import router as pokedex_router
from src.server.schemas import HealthResponse
from src.server.session_manager import BattleSessionManager

logger = logging.getLogger("pokemon.server")

_ACCOUNT_ERROR_STATUS = {
    "USERNAME_EXISTS": 409,
    "ACCOUNT_NOT_FOUND": 404,
    "INCORRECT_PASSWORD": 401,
    "USERNAME_TOO_SHORT": 422,
    "PASSWORD_TOO_SHORT": 422,
}


def create_app(manager: BattleSessionManager | None = None) -> FastAPI:
    """Build a FastAPI app with CORS, routes, and a fresh session manager."""
    app = FastAPI(
        title="Pokemon Battle Simulator API",
        version="1.0.0",
        description=(
            "HTTP API for the Pokémon battle simulator.\n\n"
            "The backend is the single source of truth for battle state: HP, PP, "
            "winner, turn counts and events are all computed server-side by "
            "`BattleSession`. The React frontend consumes these responses and the "
            "battle event stream only for presentation — it never recomputes battle "
            "outcomes.\n\n"
            "**Sessions are in-memory** and are lost on restart (no persistence).\n\n"
            "Interactive docs: [`/docs`](/docs) (Swagger UI) · "
            "[`/redoc`](/redoc) (ReDoc). The machine-readable contract is "
            "[`/openapi.json`](/openapi.json)."
        ),
        openapi_tags=[
            {"name": "system", "description": "Health and liveness."},
            {"name": "battle", "description": "Create, drive and delete a battle session."},
            {"name": "battle-events", "description": "The ordered, monotonic battle event stream."},
            {"name": "pokedex", "description": "Pokédex catalog and its cache lifecycle."},
            {"name": "team-building", "description": "Build battle-ready Pokémon and preview stats."},
            {"name": "battle-planning", "description": "Move and ability recommendations."},
            {"name": "account", "description": "Trainer accounts, auth and cross-device saved data."},
        ],
    )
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

    @app.get(
        "/health",
        response_model=HealthResponse,
        tags=["system"],
        summary="Health check",
        description="Return `{\"status\": \"ok\"}` when the service is up.",
    )
    async def health() -> dict:
        """Health-check endpoint returning ``{"status": "ok"}``."""
        return {"status": "ok"}

    @app.exception_handler(AccountError)
    async def _account_error_handler(request: Request, exc: AccountError):
        """Map an expected account failure to a typed HTTP error envelope."""
        status = _ACCOUNT_ERROR_STATUS.get(exc.code, 400)
        return JSONResponse(
            status_code=status,
            content={"detail": {"code": exc.code, "message": exc.message}},
        )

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
    app.include_router(accounts_router, prefix="/api/v1")

    # Ensure the accounts SQLite schema exists (idempotent; honours ACCOUNT_DB_PATH).
    init_db()
    return app


# Module-level app for `uvicorn src.server.app:app`.
app = create_app()

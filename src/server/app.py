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
import os
import sqlite3
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from src.server import account_db, pvp_db, tower_db
from src.server.account_db import AccountError, init_db
from src.server.observability import (
    REQUEST_ID_HEADER,
    RequestMetrics,
    RequestObservabilityMiddleware,
    get_request_id,
    install_observability_logging,
)
from src.server.security import AuthRateLimitError, SecurityGuard
from src.server.routes.accounts import router as accounts_router
from src.server.routes.battles import router as battles_router
from src.server.routes.pokedex import router as pokedex_router
from src.server.routes.pvp import router as pvp_router
from src.server.routes.tower import router as tower_router
from src.server.schemas import HealthResponse
from src.server.session_manager import BattleSessionManager

logger = logging.getLogger("pokemon.server")

_ACCOUNT_ERROR_STATUS = {
    "USERNAME_EXISTS": 409,
    "ACCOUNT_NOT_FOUND": 404,
    "INCORRECT_PASSWORD": 401,
    "USERNAME_TOO_SHORT": 422,
    "INVALID_USERNAME": 422,
    "PASSWORD_TOO_SHORT": 422,
    "PASSWORD_TOO_LONG": 422,
    "WEAK_PASSWORD": 422,
    "INVALID_BATTLE_RECORD": 422,
    "PAYLOAD_TOO_LARGE": 413,
    "SAME_PASSWORD": 400,
}

_MAX_HTTP_BODY_BYTES = 524_288


def create_app(manager: BattleSessionManager | None = None) -> FastAPI:
    """Build a FastAPI app with CORS, routes, and a fresh session manager."""
    install_observability_logging()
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
            "**AI battle sessions are in-memory** and are lost on restart. **PvP battles "
            "and invite-code lobbies are persisted in SQLite** and restored lazily.\n\n"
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
            {"name": "pvp", "description": "Invite-code PvP lobbies and two-human battles."},
            {"name": "tower", "description": "Server-authoritative Battle Tower runs and records."},
        ],
    )
    app.state.manager = manager if manager is not None else BattleSessionManager()
    # Observability state for GET /health (all cheap, in-memory facts).
    app.state.started_at = time.monotonic()
    app.state.metrics = RequestMetrics()
    app.state.security = SecurityGuard()
    app.state._catalog_status = {
        "status": "NOT_STARTED", "task_id": None, "step": 0, "total_steps": 3,
        "progress": 0, "message": "", "completed": False, "error": None,
        "error_code": None,
    }

    # Compress JSON/text payloads >= 1 KB for direct dev calls and proxied API
    # traffic (binary images and SSE streams are excluded by default).
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)
    cors_raw = os.environ.get("CORS_ORIGINS", "*").strip()
    cors_origins = [o.strip() for o in cors_raw.split(",") if o.strip()] or ["*"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=[REQUEST_ID_HEADER],
    )

    @app.middleware("http")
    async def _security_headers(request: Request, call_next):
        raw_len = request.headers.get("content-length")
        if raw_len and raw_len.isdigit() and int(raw_len) > _MAX_HTTP_BODY_BYTES:
            return JSONResponse(
                status_code=413,
                content={
                    "detail": {
                        "code": "PAYLOAD_TOO_LARGE",
                        "message": "Request body exceeds the 512 KB limit.",
                    }
                },
            )
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        path = request.url.path
        if path.startswith("/api/v1/auth") or path.startswith("/api/v1/account"):
            response.headers["Cache-Control"] = "no-store, private"
            response.headers["Pragma"] = "no-cache"
        return response
    # Added last so it is the outermost user middleware: every response
    # (including CORS preflights and error responses) gets an X-Request-Id,
    # and every log line emitted while handling the request carries the id.
    app.add_middleware(RequestObservabilityMiddleware, metrics=app.state.metrics)

    @app.get(
        "/health",
        response_model=HealthResponse,
        tags=["system"],
        summary="Health check",
        description=(
            "Deep health check: `status` (ok/degraded), API `version`, "
            "`uptime_seconds`, `request_count`, the SQLite ping result "
            "(`database.status` + `latency_ms`) and the number of live "
            "in-memory `battle_sessions`. Always HTTP 200 while the process "
            "is serving; `status` flips to `degraded` when SQLite is unreachable."
        ),
    )
    async def health() -> dict:
        """Return liveness plus version/uptime/request count/DB ping/session count."""
        try:
            latency_ms = round(account_db.ping(), 3)
            database = {"status": "ok", "latency_ms": latency_ms}
        except (sqlite3.Error, OSError):
            logger.warning(
                "health check: SQLite ping failed request_id=%s",
                get_request_id(),
                exc_info=True,
            )
            database = {"status": "error", "latency_ms": None}
        return {
            "status": "ok" if database["status"] == "ok" else "degraded",
            "version": app.version,
            "uptime_seconds": round(max(0.0, time.monotonic() - app.state.started_at), 3),
            "request_count": app.state.metrics.request_count,
            "database": database,
            "battle_sessions": len(app.state.manager.list_battle_ids()),
        }

    @app.exception_handler(AuthRateLimitError)
    async def _rate_limit_handler(request: Request, exc: AuthRateLimitError):
        """Return 429 + Retry-After when brute-force / rate limits trigger."""
        return JSONResponse(
            status_code=429,
            headers={"Retry-After": str(exc.retry_after)},
            content={"detail": {"code": exc.code, "message": exc.message}},
        )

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
    app.include_router(pvp_router, prefix="/api/v1")
    app.include_router(tower_router, prefix="/api/v1")

    # Ensure the SQLite schemas exist (idempotent; honours ACCOUNT_DB_PATH / PVP_DB_PATH).
    init_db()
    pvp_db.init_db()
    tower_db.init_db()
    return app


# Module-level app for `uvicorn src.server.app:app`.
app = create_app()

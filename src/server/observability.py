"""Minimal production observability for the FastAPI backend (stdlib only).

What lives here:

* :class:`RequestObservabilityMiddleware` — pure-ASGI middleware that reads an
  incoming ``X-Request-Id`` header (or generates a short id), echoes it on the
  response, exposes it through a :mod:`contextvars` variable so every log line
  emitted while handling the request can carry it, and writes one structured
  access-log line per request (method, path, status, duration_ms, request_id).
* :class:`RequestMetrics` — tiny thread-safe request counter exposed by
  ``GET /health``.
* :func:`install_observability_logging` — idempotent logging setup: attaches a
  ``request_id`` filter to the ``pokemon.*`` loggers and makes sure those
  loggers actually emit INFO records under uvicorn (which configures only its
  own loggers, not the root logger).

No third-party packages are used.
"""

from __future__ import annotations

import logging
import re
import threading
import time
import uuid
from contextvars import ContextVar
from typing import Any, MutableMapping

from starlette.datastructures import Headers

REQUEST_ID_HEADER = "X-Request-Id"

#: Incoming ids are accepted only when they are short printable ASCII tokens;
#: anything else is replaced by a freshly generated id (no header injection).
_MAX_REQUEST_ID_LENGTH = 64
_VALID_REQUEST_ID = re.compile(r"^[A-Za-z0-9._:\-]{1,%d}$" % _MAX_REQUEST_ID_LENGTH)

#: Default when code runs outside an HTTP request (background tasks, scripts).
_NO_REQUEST_ID = "-"

_request_id_var: ContextVar[str] = ContextVar("pokemon_request_id", default=_NO_REQUEST_ID)


def new_request_id() -> str:
    """Return a short, collision-resistant request id (16 hex chars)."""
    return uuid.uuid4().hex[:16]


def normalize_request_id(raw: str | None) -> str:
    """Accept a caller-supplied id when it is a safe token, else generate one."""
    if raw is not None:
        candidate = raw.strip()
        if _VALID_REQUEST_ID.match(candidate):
            return candidate
    return new_request_id()


def get_request_id() -> str:
    """Return the id of the request being handled (````-```` outside a request)."""
    return _request_id_var.get()


class RequestIdLogFilter(logging.Filter):
    """Attach the current request id to every record emitted by a logger."""

    def filter(self, record: logging.LogRecord) -> bool:  # noqa: A003
        record.request_id = get_request_id()
        return True


_POKEMON_LOGGERS = (
    "pokemon",
    "pokemon.server",
    "pokemon.server.access",
    "pokemon.server.accounts",
    "pokemon.server.pokedex",
)

_logging_lock = threading.Lock()
_logging_installed = False


def install_observability_logging() -> None:
    """Idempotently wire the request-id filter and a stderr handler.

    Safe to call from every :func:`src.server.app.create_app` invocation: the
    filter is attached at most once per logger and only the ``pokemon`` parent
    logger gets a StreamHandler, so lines from ``pokemon.server.*`` render as
    e.g. ``2026-01-01 00:00:00,000 INFO pokemon.server.access request
    completed method=GET path=/health status=200 duration_ms=1.23
    request_id=...``.
    """
    global _logging_installed
    with _logging_lock:
        if _logging_installed:
            return
        for name in _POKEMON_LOGGERS:
            target = logging.getLogger(name)
            if not any(isinstance(f, RequestIdLogFilter) for f in target.filters):
                target.addFilter(RequestIdLogFilter())
            if target.level == logging.NOTSET or target.level > logging.INFO:
                target.setLevel(logging.INFO)
        parent = logging.getLogger("pokemon")
        if not any(
            getattr(h, "_pokemon_observability", False) for h in parent.handlers
        ):
            handler = logging.StreamHandler()
            handler.setFormatter(
                logging.Formatter(
                    "%(asctime)s %(levelname)s %(name)s request_id=%(request_id)s %(message)s"
                )
            )
            handler.addFilter(RequestIdLogFilter())
            handler._pokemon_observability = True  # type: ignore[attr-defined]
            parent.addHandler(handler)
        _logging_installed = True


class RequestMetrics:
    """Thread-safe counter of HTTP requests received by one app instance."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._count = 0

    def increment(self) -> int:
        """Count one request and return the new total."""
        with self._lock:
            self._count += 1
            return self._count

    @property
    def request_count(self) -> int:
        """Total number of HTTP requests received since app start."""
        with self._lock:
            return self._count


class RequestObservabilityMiddleware:
    """Correlate every HTTP request with an ``X-Request-Id`` and log it once.

    Implemented as pure ASGI (not ``BaseHTTPMiddleware``) so streaming responses
    such as the battle event stream are passed through untouched.
    """

    def __init__(self, app: Any, *, metrics: RequestMetrics) -> None:
        self.app = app
        self.metrics = metrics
        self.logger = logging.getLogger("pokemon.server.access")

    async def __call__(self, scope: MutableMapping[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        request_id = normalize_request_id(
            Headers(scope=scope).get(REQUEST_ID_HEADER)  # type: ignore[arg-type]
        )
        method = str(scope.get("method", ""))
        path = str(scope.get("path", ""))
        token = _request_id_var.set(request_id)
        self.metrics.increment()
        started = time.perf_counter()
        status_code = 500

        async def send_with_request_id(message: MutableMapping[str, Any]) -> None:
            nonlocal status_code
            if message.get("type") == "http.response.start":
                status_code = int(message.get("status", 500))
                headers = list(message.get("headers") or [])
                header_name = REQUEST_ID_HEADER.lower().encode("latin-1")
                if not any(k.lower() == header_name for k, _ in headers):
                    headers.append((header_name, request_id.encode("latin-1")))
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        except Exception:
            duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
            self.logger.exception(
                "request failed method=%s path=%s status=%d duration_ms=%.2f request_id=%s",
                method, path, 500, duration_ms, request_id,
                extra={
                    "request_id": request_id,
                    "method": method,
                    "path": path,
                    "status": 500,
                    "duration_ms": duration_ms,
                },
            )
            raise
        else:
            duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
            self.logger.info(
                "request completed method=%s path=%s status=%d duration_ms=%.2f request_id=%s",
                method, path, status_code, duration_ms, request_id,
                extra={
                    "request_id": request_id,
                    "method": method,
                    "path": path,
                    "status": status_code,
                    "duration_ms": duration_ms,
                },
            )
        finally:
            _request_id_var.reset(token)

"""Service health-check primitives for ``dev.py``.

Split from the launcher so the detection logic is a pure, unit-testable module
with no global process state. ``dev.py`` imports these helpers and owns the
subprocess / cleanup lifecycle.

Statuses (per service, independent):
    STARTING         not yet probed (or process alive but nothing observed)
    PROCESS_RUNNING  the launched process is still alive
    PORT_OPEN        the process is alive AND its port accepts connections
    HEALTHY          the port answers its health URL with a non-5xx status
    UNHEALTHY        the port answers but the health URL is 4xx/5xx (service up,
                     application not healthy) — distinct from a dead process
    FAILED           the process exited (non-zero or before becoming ready)
    TIMEOUT          still not HEALTHY after the overall deadline
"""

from __future__ import annotations

import socket
import urllib.error
import urllib.request
from enum import Enum

# A no-proxy opener used ONLY for local health checks. The services probed here
# (PokéAPI/FastAPI/Streamlit/React) all listen on localhost/127.0.0.1, so an
# HTTP(S)_PROXY environment variable must never intercept them — otherwise a
# proxy (school/office/VPN/Docker) can answer the probe with 403/407 even though
# the local service is healthy. ``ProxyHandler({})`` disables proxying for this
# opener only; it does NOT touch the environment, so external requests made
# elsewhere in the app keep their normal proxy behaviour.
LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class ServiceStatus(str, Enum):
    STARTING = "STARTING"
    PROCESS_RUNNING = "PROCESS_RUNNING"
    PORT_OPEN = "PORT_OPEN"
    HEALTHY = "HEALTHY"
    UNHEALTHY = "UNHEALTHY"
    FAILED = "FAILED"
    TIMEOUT = "TIMEOUT"


class ProbeCategory(str, Enum):
    OK = "ok"                 # 2xx / 3xx
    CLIENT_ERROR = "client_error"   # 4xx (HTTPError with code < 500)
    SERVER_ERROR = "server_error"   # 5xx (HTTPError with code >= 500)
    CONNECTION_ERROR = "connection_error"
    TIMEOUT = "timeout"


class HttpProbe:
    """Outcome of a single HTTP GET against a service health URL.

    ``healthy`` is True only for a real 2xx/3xx response. 4xx/5xx are *not*
    healthy (they indicate the app is up but the endpoint misbehaves), and
    network errors / timeouts are reported as their own category so the caller
    can distinguish "service not listening" from "service answered 404".
    """

    __slots__ = ("healthy", "status", "category", "error")

    def __init__(self, healthy: bool, status=None, category=None, error=None):
        self.healthy = healthy
        self.status = status          # int | None (None when no HTTP response)
        self.category = category
        self.error = error            # str | None

    def __repr__(self) -> str:  # pragma: no cover - debug aid
        return f"HttpProbe(healthy={self.healthy}, status={self.status}, category={self.category})"


def http_probe(url: str, timeout: float = 3.0) -> HttpProbe:
    """GET ``url`` and classify the response precisely.

    Uses ``LOCAL_OPENER`` (proxy disabled) so a configured HTTP(S)_PROXY can
    never intercept a localhost health check and fabricate a 4xx — the probe
    must talk to the actual local service.

    - 2xx/3xx -> healthy
    - 4xx      -> CLIENT_ERROR (app answered, wrong/absent resource)
    - 5xx      -> SERVER_ERROR
    - socket.timeout -> TIMEOUT
    - other OSError/exception -> CONNECTION_ERROR
    """
    req = urllib.request.Request(url, method="GET")
    try:
        with LOCAL_OPENER.open(req, timeout=timeout) as r:
            return HttpProbe(
                healthy=r.status < 400,
                status=r.status,
                category=ProbeCategory.OK,
                error=None,
            )
    except urllib.error.HTTPError as e:
        # HTTPError IS a response: the server answered. Distinguish 4xx vs 5xx.
        cat = (
            ProbeCategory.SERVER_ERROR
            if e.code is not None and e.code >= 500
            else ProbeCategory.CLIENT_ERROR
        )
        return HttpProbe(
            healthy=False,
            status=e.code,
            category=cat,
            error=f"HTTP {e.code} {e.reason}",
        )
    except socket.timeout:
        return HttpProbe(
            healthy=False, status=None, category=ProbeCategory.TIMEOUT,
            error="timeout",
        )
    except urllib.error.URLError as e:
        reason = getattr(e, "reason", None)
        # socket.timeout can surface nested inside URLError in some Python builds.
        if isinstance(reason, socket.timeout):
            return HttpProbe(
                healthy=False, status=None, category=ProbeCategory.TIMEOUT,
                error="timeout",
            )
        return HttpProbe(
            healthy=False, status=None, category=ProbeCategory.CONNECTION_ERROR,
            error=f"{type(reason).__name__}: {reason}" if reason else str(e),
        )
    except OSError as e:
        return HttpProbe(
            healthy=False, status=None, category=ProbeCategory.CONNECTION_ERROR,
            error=f"{type(e).__name__}: {e}",
        )


def port_open(host: str, port: int, timeout: float = 1.0) -> bool:
    """Return True when a TCP connect to ``host:port`` succeeds."""
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def process_alive(proc) -> bool:
    """Return True when a subprocess.Popen is still running (poll() is None)."""
    return proc is not None and proc.poll() is None


class ServiceAssessment:
    """The combined result of a service's process/port/HTTP checks."""

    __slots__ = ("status", "detail", "probe")

    def __init__(self, status: ServiceStatus, detail: str, probe: HttpProbe | None = None):
        self.status = status
        self.detail = detail
        self.probe = probe


def assess_service(name: str, proc, host: str, port: int, url: str,
                   timeout: float = 3.0) -> ServiceAssessment:
    """Run process -> port -> HTTP checks and return a typed status.

    The three tiers are deliberate:
      - a dead process is FAILED (regardless of an orphaned listener);
      - an alive process whose port is not yet reachable is still STARTING /
        PROCESS_RUNNING;
      - an open port whose health URL answers 2xx/3xx is HEALTHY;
      - an open port whose health URL answers 4xx/5xx is UNHEALTHY (the app is
        up but its endpoint is wrong) — it must not be reported as healthy.
    """
    if proc is not None and proc.poll() is not None:
        return ServiceAssessment(
            ServiceStatus.FAILED,
            f"{name} 进程已退出 (exit={proc.returncode})",
        )

    # Port check (only meaningful once a process is (still) alive).
    if not port_open(host, port, timeout=min(timeout, 2.0)):
        if proc is None:
            # No process to blame: either it was never started or is starting.
            return ServiceAssessment(
                ServiceStatus.STARTING, f"{name} 端口 {port} 未监听（尚未就绪）",
            )
        return ServiceAssessment(
            ServiceStatus.PROCESS_RUNNING,
            f"{name} 进程存活但端口 {port} 尚未监听",
        )

    # Port is open: now verify application health over HTTP.
    probe = http_probe(url, timeout=timeout)
    if probe.healthy:
        return ServiceAssessment(
            ServiceStatus.HEALTHY, f"{name} 就绪 (HTTP {probe.status})", probe=probe,
        )
    if probe.category == ProbeCategory.CLIENT_ERROR:
        return ServiceAssessment(
            ServiceStatus.UNHEALTHY,
            f"{name} 端口已监听但健康接口返回 {probe.status}（{probe.error}）",
            probe=probe,
        )
    if probe.category == ProbeCategory.SERVER_ERROR:
        return ServiceAssessment(
            ServiceStatus.UNHEALTHY,
            f"{name} 端口已监听但健康接口返回 5xx（{probe.status}）", probe=probe,
        )
    if probe.category == ProbeCategory.TIMEOUT:
        return ServiceAssessment(
            ServiceStatus.TIMEOUT, f"{name} 健康接口响应超时", probe=probe,
        )
    # CONNECTION_ERROR on an open port is unusual; report distinctly.
    return ServiceAssessment(
        ServiceStatus.UNHEALTHY,
        f"{name} 端口开放但 HTTP 探测失败（{probe.error}）", probe=probe,
    )

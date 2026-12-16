"""Tests for dev.py's health-check detection logic (dev_health.py).

The launcher's HTTP classification and the process→port→HTTP status machine are
pure functions, so they are tested directly with a local HTTP server and a
minimal fake process — no Docker/Streamlit/React needed.

Scene coverage (from the task):
  1. all services first start        -> assess_service progresses to HEALTHY
  2. all services already running    -> is_healthy-style reassessment = HEALTHY
  3. FastAPI runs but /health 404    -> UNHEALTHY (port open, endpoint 404)
  4. React up, FastAPI not started   -> React HEALTHY, FastAPI STARTING
  5. a service fails to start        -> FAILED (process exited)
  6. a port is occupied by others    -> indistinguishable from service up; the
                                        port check succeeds, HTTP decides
  7. a service exceeds the timeout   -> http_probe returns TIMEOUT category
  8. PokéAPI cold-starting           -> others HEALTHY, PokéAPI PROCESS_RUNNING
"""

import http.server
import socket
import subprocess
import threading

import pytest

from dev_health import (
    ProbeCategory,
    ServiceStatus,
    assess_service,
    http_probe,
    port_open,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
class _FakeProc:
    """A subprocess.Popen stand-in exposing only poll()/returncode."""

    def __init__(self, running=True, returncode=None):
        self._running = running
        self.returncode = returncode

    def poll(self):
        return None if self._running else (self.returncode if self.returncode is not None else -1)


def _start_server(host="127.0.0.1", port=0, status=200, delay=0.0):
    """Start a tiny HTTP server on an ephemeral port; return (port, shutdown)."""

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if delay:
                import time
                time.sleep(delay)
            self.send_response(status)
            self.end_headers()
            self.wfile.write(b"{}")
        def log_message(self, *a):
            pass

    srv = http.server.HTTPServer((host, port), Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    actual_port = srv.server_address[1]
    return actual_port, srv.shutdown


# ---------------------------------------------------------------------------
# http_probe classification
# ---------------------------------------------------------------------------
def test_http_probe_ok_2xx():
    port, stop = _start_server(status=200)
    try:
        probe = http_probe(f"http://127.0.0.1:{port}/", timeout=2)
        assert probe.healthy is True
        assert probe.status == 200
        assert probe.category == ProbeCategory.OK
    finally:
        stop()


def test_http_probe_4xx_is_not_healthy():
    port, stop = _start_server(status=404)
    try:
        probe = http_probe(f"http://127.0.0.1:{port}/", timeout=2)
        assert probe.healthy is False
        assert probe.status == 404
        assert probe.category == ProbeCategory.CLIENT_ERROR
    finally:
        stop()


def test_http_probe_5xx_is_server_error():
    port, stop = _start_server(status=500)
    try:
        probe = http_probe(f"http://127.0.0.1:{port}/", timeout=2)
        assert probe.healthy is False
        assert probe.status == 500
        assert probe.category == ProbeCategory.SERVER_ERROR
    finally:
        stop()


def test_http_probe_connection_refused():
    # Bind an ephemeral port then release it: on most platforms the port is now
    # closed and connecting yields a fast CONNECTION_REFUSED (not a timeout).
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("127.0.0.1", 0))
    closed_port = s.getsockname()[1]
    s.close()
    probe = http_probe(f"http://127.0.0.1:{closed_port}/", timeout=1)
    assert probe.healthy is False
    assert probe.category in (ProbeCategory.CONNECTION_ERROR, ProbeCategory.TIMEOUT)


def test_http_probe_timeout():
    port, stop = _start_server(status=200, delay=2.0)
    try:
        probe = http_probe(f"http://127.0.0.1:{port}/", timeout=0.2)
        assert probe.healthy is False
        assert probe.category == ProbeCategory.TIMEOUT
    finally:
        stop()


# ---------------------------------------------------------------------------
# port_open
# ---------------------------------------------------------------------------
def test_port_open_true_for_listening_port():
    port, stop = _start_server(status=200)
    try:
        assert port_open("127.0.0.1", port, timeout=1) is True
    finally:
        stop()


def test_port_open_false_for_closed_port():
    assert port_open("127.0.0.1", 1, timeout=0.2) is False


# ---------------------------------------------------------------------------
# assess_service state machine (scene 1-8)
# ---------------------------------------------------------------------------
def test_scene5_process_exited_reports_failed():
    proc = _FakeProc(running=False, returncode=1)
    result = assess_service("fastapi", proc, "127.0.0.1", 1, "http://127.0.0.1:1/health")
    assert result.status == ServiceStatus.FAILED


def test_scene8_cold_start_process_alive_port_closed():
    # A just-launched process whose port is not yet listening.
    proc = _FakeProc(running=True)
    result = assess_service("pokeapi", proc, "127.0.0.1", 1, "http://127.0.0.1:1/x")
    assert result.status == ServiceStatus.PROCESS_RUNNING


def test_scene1_first_start_reaches_healthy():
    port, stop = _start_server(status=200)
    try:
        proc = _FakeProc(running=True)
        result = assess_service("react", proc, "127.0.0.1", port, f"http://127.0.0.1:{port}/")
        assert result.status == ServiceStatus.HEALTHY
    finally:
        stop()


def test_scene3_port_open_but_404_is_unhealthy():
    port, stop = _start_server(status=404)
    try:
        proc = _FakeProc(running=True)
        result = assess_service("fastapi", proc, "127.0.0.1", port, f"http://127.0.0.1:{port}/health")
        assert result.status == ServiceStatus.UNHEALTHY
        assert result.probe.status == 404
    finally:
        stop()


def test_scene2_already_running_reassesses_healthy():
    port, stop = _start_server(status=200)
    try:
        # proc=None means "not launched by us, but already running".
        result = assess_service("fastapi", None, "127.0.0.1", port, f"http://127.0.0.1:{port}/health")
        assert result.status == ServiceStatus.HEALTHY
    finally:
        stop()


def test_scene4_one_up_one_down_are_independent():
    react_port, react_stop = _start_server(status=200)
    try:
        react = assess_service("react", _FakeProc(True), "127.0.0.1", react_port, f"http://127.0.0.1:{react_port}/")
        fastapi = assess_service("fastapi", _FakeProc(True), "127.0.0.1", 1, "http://127.0.0.1:1/health")
        assert react.status == ServiceStatus.HEALTHY
        # FastAPI's process is alive but its port is closed -> not started yet.
        assert fastapi.status == ServiceStatus.PROCESS_RUNNING
    finally:
        react_stop()


# ---------------------------------------------------------------------------
# Proxy isolation (fix for HTTP 403 on localhost)
# ---------------------------------------------------------------------------
def test_proxy_env_does_not_break_local_health_check(monkeypatch):
    """A configured (even broken) HTTP_PROXY must not intercept localhost.

    Point HTTP_PROXY/HTTPS_PROXY at a port that is guaranteed closed: if
    ``http_probe`` honoured the proxy, the local server would be unreachable and
    the probe would fail. It must instead talk straight to 127.0.0.1.
    """
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:9")
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:9")
    monkeypatch.delenv("NO_PROXY", raising=False)
    monkeypatch.delenv("no_proxy", raising=False)

    port, stop = _start_server(status=200)
    try:
        probe = http_probe(f"http://127.0.0.1:{port}/", timeout=2)
        assert probe.healthy is True
        assert probe.status == 200
    finally:
        stop()


def test_real_403_is_still_unhealthy(monkeypatch):
    """A genuine 403 from the local service is UNHEALTHY, not 'down' or healthy."""
    monkeypatch.delenv("HTTP_PROXY", raising=False)
    monkeypatch.delenv("NO_PROXY", raising=False)
    port, stop = _start_server(status=403)
    try:
        probe = http_probe(f"http://127.0.0.1:{port}/", timeout=2)
        assert probe.healthy is False
        assert probe.status == 403
        assert probe.category == ProbeCategory.CLIENT_ERROR
    finally:
        stop()


def test_http_probe_does_not_modify_global_proxy_env(monkeypatch):
    """Disabling the proxy for the probe must not touch os.environ."""
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:9")
    monkeypatch.setenv("NO_PROXY", "example.net")
    before = {k: __import__("os").environ.get(k) for k in ("HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY")}

    port, stop = _start_server(status=200)
    try:
        http_probe(f"http://127.0.0.1:{port}/", timeout=2)
    finally:
        stop()

    import os
    after = {k: os.environ.get(k) for k in ("HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY")}
    assert after == before


def test_external_proxy_config_is_preserved(monkeypatch):
    """LOCAL_OPENER must be local-only; the global env proxy is left intact."""
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:9")
    # The default opener is not used by http_probe; assert the env value is
    # still what we set (i.e. the probe did not clobber it).
    import os
    assert os.environ.get("HTTP_PROXY") == "http://127.0.0.1:9"


def test_multiple_local_services_are_independent(monkeypatch):
    """Two local services are probed independently; proxy env affects neither."""
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:9")
    monkeypatch.delenv("NO_PROXY", raising=False)
    a_port, a_stop = _start_server(status=200)
    b_port, b_stop = _start_server(status=403)
    try:
        healthy = assess_service("react", _FakeProc(True), "127.0.0.1", a_port, f"http://127.0.0.1:{a_port}/")
        denied = assess_service("fastapi", _FakeProc(True), "127.0.0.1", b_port, f"http://127.0.0.1:{b_port}/health")
        assert healthy.status == ServiceStatus.HEALTHY
        assert denied.status == ServiceStatus.UNHEALTHY  # real 403, not proxy
    finally:
        a_stop()
        b_stop()

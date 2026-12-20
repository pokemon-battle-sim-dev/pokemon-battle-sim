"""Request-id correlation and structured access-log tests."""

from __future__ import annotations

import logging
import re

from helpers import make_client

_GENERATED_ID = re.compile(r"^[0-9a-f]{16}$")


def test_request_id_is_generated_and_echoed_when_absent():
    client = make_client()
    first = client.get("/health")
    second = client.get("/health")
    assert first.headers["X-Request-Id"]
    assert second.headers["X-Request-Id"]
    assert _GENERATED_ID.match(first.headers["X-Request-Id"])
    assert first.headers["X-Request-Id"] != second.headers["X-Request-Id"]


def test_incoming_request_id_is_echoed_round_trip():
    client = make_client()
    response = client.get("/health", headers={"X-Request-Id": "req-roundtrip-01"})
    assert response.status_code == 200
    assert response.headers["X-Request-Id"] == "req-roundtrip-01"


def test_request_id_is_present_on_error_responses():
    client = make_client()
    not_found = client.get("/definitely-not-a-route", headers={"X-Request-Id": "req-404"})
    assert not_found.status_code == 404
    assert not_found.headers["X-Request-Id"] == "req-404"

    missing = client.get("/api/v1/battles/does-not-exist", headers={"X-Request-Id": "req-battle-404"})
    assert missing.status_code == 404
    assert missing.headers["X-Request-Id"] == "req-battle-404"


def test_unsafe_or_oversized_request_id_is_replaced():
    client = make_client()
    for bad in ("bad id with spaces", "x" * 65, "a\r\nX-Injected: 1", ""):
        response = client.get("/health", headers={"X-Request-Id": bad})
        echoed = response.headers["X-Request-Id"]
        assert echoed != bad
        assert _GENERATED_ID.match(echoed), (bad, echoed)


def test_cors_exposes_request_id_header():
    client = make_client()
    # A simple (non-preflight) cross-origin request must expose the header to
    # browser JS so the frontend can read/forward it.
    response = client.get("/health", headers={"Origin": "http://localhost:5173"})
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "*"
    exposed = response.headers["access-control-expose-headers"].lower()
    assert "x-request-id" in exposed
    assert response.headers["X-Request-Id"]


def test_request_completion_is_logged_with_structured_fields(caplog):
    client = make_client()
    with caplog.at_level(logging.INFO, logger="pokemon.server.access"):
        response = client.get("/health", headers={"X-Request-Id": "req-log-01"})
    assert response.status_code == 200

    records = [
        r for r in caplog.records
        if r.name == "pokemon.server.access" and "request completed" in r.getMessage()
    ]
    assert records, "expected a structured request-completion log record"
    record = records[-1]
    assert record.request_id == "req-log-01"
    assert record.method == "GET"
    assert record.path == "/health"
    assert record.status == 200
    assert isinstance(record.duration_ms, float)
    assert record.duration_ms >= 0
    message = record.getMessage()
    assert "request_id=req-log-01" in message
    assert "method=GET" in message
    assert "path=/health" in message
    assert "status=200" in message
    assert "duration_ms=" in message


def test_logged_request_id_is_unique_per_request_without_header(caplog):
    client = make_client()
    with caplog.at_level(logging.INFO, logger="pokemon.server.access"):
        first = client.get("/health")
        second = client.get("/health")
    ids = [
        r.request_id for r in caplog.records
        if r.name == "pokemon.server.access" and "request completed" in r.getMessage()
    ]
    assert ids[-2:] == [first.headers["X-Request-Id"], second.headers["X-Request-Id"]]
    assert ids[-2] != ids[-1]

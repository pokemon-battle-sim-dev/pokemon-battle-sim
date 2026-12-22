"""Health-check endpoint tests (deep health payload)."""

from __future__ import annotations

from helpers import default_battle_payload, make_client


def test_health_returns_deep_payload():
    client = make_client()
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "status", "version", "uptime_seconds", "request_count",
        "database", "battle_sessions",
    }
    assert body["status"] == "ok"
    assert body["version"] == "1.0.0"
    assert isinstance(body["uptime_seconds"], (int, float))
    assert 0 <= body["uptime_seconds"] < 60
    # The health request itself is counted before the handler runs.
    assert body["request_count"] == 1
    assert body["database"]["status"] == "ok"
    assert isinstance(body["database"]["latency_ms"], (int, float))
    assert body["database"]["latency_ms"] >= 0
    assert body["battle_sessions"] == 0


def test_health_tracks_request_count_and_battle_sessions():
    client = make_client()
    assert client.get("/health").json()["request_count"] == 1

    created = client.post("/api/v1/battles", json=default_battle_payload())
    assert created.status_code in (200, 201)

    body = client.get("/health").json()
    assert body["request_count"] == 3  # health + create battle + this health
    assert body["battle_sessions"] == 1
    assert body["uptime_seconds"] > 0


def test_health_reports_degraded_when_sqlite_ping_fails(monkeypatch, tmp_path):
    client = make_client()
    # Point the accounts DB at a directory: sqlite3 cannot open it.
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path))
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "degraded"
    assert body["database"] == {"status": "error", "latency_ms": None}
    # The static/runtime fields are still reported.
    assert body["version"] == "1.0.0"
    assert body["request_count"] == 1


def test_health_recovers_once_sqlite_is_reachable_again(monkeypatch, tmp_path):
    client = make_client()
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path))
    assert client.get("/health").json()["status"] == "degraded"
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["database"]["status"] == "ok"
    assert body["request_count"] == 2


def test_docs_are_available():
    client = make_client()
    response = client.get("/docs")
    assert response.status_code == 200


def test_gzip_compresses_large_json_responses():
    client = make_client()
    response = client.get("/openapi.json", headers={"Accept-Encoding": "gzip"})
    assert response.status_code == 200
    assert response.headers.get("content-encoding") == "gzip"
    # TestClient decompresses transparently, so response.json() stays valid.
    schema = response.json()
    assert "openapi" in schema and "paths" in schema

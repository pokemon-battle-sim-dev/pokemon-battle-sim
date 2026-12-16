"""API contract tests: the OpenAPI document and routes stay aligned with the
documented contract (docs/api/). These run against a fresh app and never touch
the live PokéAPI (catalog-dependent endpoints use only their error paths)."""

from __future__ import annotations

import json
from pathlib import Path

from helpers import default_battle_payload, make_client


def _openapi(client):
    return client.get("/openapi.json").json()


def test_openapi_document_is_generated_and_versioned():
    client = make_client()
    spec = _openapi(client)
    assert spec["openapi"].startswith("3.")
    assert spec["info"]["title"] == "Pokemon Battle Simulator API"
    assert spec["info"]["version"]


def test_all_expected_paths_are_registered():
    client = make_client()
    paths = _openapi(client)["paths"]
    expected = [
        "/health",
        "/api/v1/battles",
        "/api/v1/battles/{battle_id}",
        "/api/v1/battles/{battle_id}/mode",
        "/api/v1/battles/{battle_id}/moves",
        "/api/v1/battles/{battle_id}/switch",
        "/api/v1/battles/{battle_id}/events",
        "/api/v1/battles/{battle_id}/result",
        "/api/v1/pokedex/cache/initialize",
        "/api/v1/pokedex/cache/status",
        "/api/v1/pokedex",
        "/api/v1/pokemon/recommend",
        "/api/v1/pokemon/stats",
        "/api/v1/pokemon/build",
    ]
    for path in expected:
        assert path in paths, f"missing path {path}"


def test_documented_tags_exist():
    client = make_client()
    tags = {t["name"] for t in _openapi(client).get("tags", [])}
    assert {"system", "battle", "battle-events", "pokedex", "team-building", "battle-planning"} <= tags


def test_mode_endpoint_declares_a_response_model():
    client = make_client()
    op = _openapi(client)["paths"]["/api/v1/battles/{battle_id}/mode"]["patch"]
    schema = op["responses"]["200"]["content"]["application/json"]["schema"]
    assert "$ref" in schema, "mode endpoint must declare a response model"


def test_battle_state_response_matches_declared_model():
    client = make_client()
    battle_id = client.post("/api/v1/battles", json=default_battle_payload()).json()["battle_id"]
    body = client.get(f"/api/v1/battles/{battle_id}").json()
    # Field names must match BattleStateResponse exactly (contract test).
    for key in [
        "battle_id", "status", "mode", "turn_count", "winner",
        "player_idx", "opponent_idx", "needs_switch", "available_actions",
        "environment", "player_team", "opponent_team",
        "player_active", "opponent_active",
    ]:
        assert key in body, f"BattleStateResponse missing field {key}"


def test_turn_action_response_shape():
    client = make_client()
    battle_id = client.post("/api/v1/battles", json=default_battle_payload()).json()["battle_id"]
    body = client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0}).json()
    for key in ["turn", "logs", "events", "winner", "needs_switch", "status"]:
        assert key in body


def test_error_response_follows_documented_envelope():
    client = make_client()
    body = client.get("/api/v1/battles/does-not-exist").json()
    assert set(body.keys()) == {"detail"}
    assert set(body["detail"].keys()) == {"code", "message"}


def test_event_sequence_is_monotonic():
    client = make_client()
    battle_id = client.post("/api/v1/battles", json=default_battle_payload()).json()["battle_id"]
    client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})
    events = client.get(f"/api/v1/battles/{battle_id}/events").json()["events"]
    seqs = [e["sequence"] for e in events]
    assert seqs == sorted(seqs), "event sequence must be monotonic"
    assert client.get(f"/api/v1/battles/{battle_id}/events").json()["latest_sequence"] == seqs[-1]


def test_pokedex_not_ready_error_code_is_documented():
    client = make_client()
    # A fresh app falls back to the on-disk cache if one exists; without one it
    # returns 503 POKEDEX_NOT_READY. Assert the documented behavior either way.
    resp = client.get("/api/v1/pokedex")
    assert resp.status_code in (200, 503)
    if resp.status_code == 503:
        assert resp.json()["detail"]["code"] == "POKEDEX_NOT_READY"


def test_documented_example_files_are_valid_json():
    root = Path(__file__).resolve().parent.parent.parent / "docs" / "api" / "examples"
    for name in [
        "create-battle.json", "battle-state.json", "turn-action.json",
        "battle-events.json", "pokedex-cache-status.json", "pokemon-build.json",
    ]:
        path = root / name
        assert path.exists(), f"missing example file {name}"
        json.loads(path.read_text(encoding="utf-8"))

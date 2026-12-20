"""Tests for the Pokédex, recommendation, stat-preview and build endpoints.

The real catalog load is slow and now async-initialized, so these tests seed a
small fixture catalog directly on ``app.state`` and exercise the endpoint logic
(serialization, recommendation, deterministic stats, ability validation, 404).
"""

import asyncio
from unittest.mock import patch

import httpx

from helpers import make_client, make_move
from src.models import Move
from src.server.app import create_app


def _fake_catalog():
    return {
        "names": ["pikachu", "clefable"],
        "pokemon": {
            "pikachu": {
                "id": 25, "name": "pikachu", "weight": 60, "height": 4,
                "base_experience": 112, "types": ["electric"],
                "stats": {"hp": 35, "attack": 55, "defense": 40,
                          "special-attack": 50, "special-defense": 50, "speed": 90},
                "abilities": ["static", "lightning-rod"], "hidden_abilities": ["lightning-rod"],
                "move_names": ["thunder-shock", "quick-attack", "iron-tail"],
                "level_up_moves": ["thunder-shock", "quick-attack"],
            },
            "clefable": {
                "id": 36, "name": "clefable", "weight": 40, "height": 13,
                "base_experience": 242, "types": ["fairy"],
                "stats": {"hp": 95, "attack": 70, "defense": 73,
                          "special-attack": 95, "special-defense": 90, "speed": 60},
                "abilities": ["cute-charm", "magic-guard", "unaware"],
                "hidden_abilities": ["unaware"],
                "move_names": ["moonblast", "metronome", "sing", "minimize"],
                "level_up_moves": ["moonblast", "sing"],
            },
        },
        "moves": {
            "thunder-shock": make_move("thunder-shock", power=40, damage_class="special", move_type="electric"),
            "quick-attack": make_move("quick-attack", power=40, damage_class="physical", move_type="normal"),
            "iron-tail": make_move("iron-tail", power=100, damage_class="physical", move_type="steel"),
            "moonblast": make_move("moonblast", power=95, damage_class="special", move_type="fairy"),
            "metronome": make_move("metronome", power=0, damage_class="status", move_type="normal"),
            "sing": make_move("sing", power=0, damage_class="status", move_type="normal"),
            "minimize": make_move("minimize", power=0, damage_class="status", move_type="normal"),
        },
        "missing_pokemon": [],
        "missing_moves": [],
    }


def _seed(client):
    client.app.state._pokedex_cache = _fake_catalog()


def test_pokedex_returns_catalog():
    client = make_client()
    _seed(client)
    response = client.get("/api/v1/pokedex")
    assert response.status_code == 200
    body = response.json()
    assert body["names"] == ["pikachu", "clefable"]
    assert body["pokemon"]["clefable"]["base_experience"] == 242
    assert "type_chart" in body


def test_pokedex_not_ready_is_503():
    client = make_client()
    # Isolate from any disk cache left over from a previous run.
    with patch("src.server.routes.pokedex._read_disk_cache", return_value=None):
        response = client.get("/api/v1/pokedex")
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "POKEDEX_NOT_READY"


def test_recommend_returns_ranked_moves_with_reason():
    client = make_client()
    _seed(client)
    response = client.post("/api/v1/pokemon/recommend",
                           json={"name": "clefable", "style": "物理强攻"})
    assert response.status_code == 200
    body = response.json()
    assert body["moves"], "should return recommended moves"
    first = body["moves"][0]
    assert first["name"] in {"moonblast", "metronome", "sing", "minimize"}
    assert "reason" in first
    assert body["ability"] in {"cute-charm", "magic-guard", "unaware"}


def test_stats_preview_applies_nature_preserving_total():
    client = make_client()
    _seed(client)
    response = client.post("/api/v1/pokemon/stats",
                           json={"name": "clefable", "nature": "offense (+Atk, -Def)",
                                 "randomize_ivs": False, "seed": 1})
    body = response.json()
    assert body["stats"]["attack"] > 70  # boosted
    assert body["stats"]["defense"] < 73  # reduced
    assert body["total"] == 483  # total preserved


def test_stats_preview_is_deterministic_with_seed():
    client = make_client()
    _seed(client)
    a = client.post("/api/v1/pokemon/stats",
                    json={"name": "clefable", "nature": "neutral",
                          "randomize_ivs": True, "seed": 42}).json()
    b = client.post("/api/v1/pokemon/stats",
                    json={"name": "clefable", "nature": "neutral",
                          "randomize_ivs": True, "seed": 42}).json()
    assert a["stats"] == b["stats"]


def test_build_applies_stats_override():
    client = make_client()
    _seed(client)
    response = client.post("/api/v1/pokemon/build", json={
        "name": "clefable", "ability": "unaware",
        "moves": ["moonblast", "metronome", "sing", "minimize"],
        "stats_override": {"hp": 95, "attack": 70, "defense": 73,
                           "special-attack": 95, "special-defense": 90, "speed": 60},
    })
    assert response.status_code == 200
    body = response.json()
    assert body["ability"] == "unaware"
    assert [m["name"] for m in body["moves"]] == ["moonblast", "metronome", "sing", "minimize"]


def test_build_preserves_nature_with_stats_override():
    client = make_client()
    _seed(client)
    response = client.post("/api/v1/pokemon/build", json={
        "name": "clefable", "ability": "unaware",
        "nature": "offense (+Atk, -Def)",
        "moves": ["moonblast", "metronome", "sing", "minimize"],
        "stats_override": {"hp": 95, "attack": 77, "defense": 66,
                           "special-attack": 95, "special-defense": 90, "speed": 60},
    })
    assert response.status_code == 200
    body = response.json()
    # The chosen nature round-trips for later editing.
    assert body["nature"] == "offense (+Atk, -Def)"
    # Stats come from the override (nature already applied), not re-applied.
    assert body["stats"]["attack"] == 77
    assert body["stats"]["defense"] == 66


def test_build_rejects_invalid_ability():
    client = make_client()
    _seed(client)
    response = client.post("/api/v1/pokemon/build", json={"name": "clefable", "ability": "blaze"})
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "INVALID_ABILITY"


def test_build_unknown_pokemon_is_404():
    client = make_client()
    _seed(client)
    response = client.post("/api/v1/pokemon/build", json={"name": "missingno"})
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# Cache lifecycle (disk cache round-trip, corrupt cache, initialize error codes)
# ---------------------------------------------------------------------------

def test_serialize_deserialize_roundtrip_preserves_moves():
    from src.server.routes import pokedex as pdx
    catalog = {
        "names": ["pikachu"],
        "pokemon": {"pikachu": {"name": "pikachu"}},
        "moves": {"tackle": make_move("tackle", power=40)},
        "move_index_complete": True,
        "missing_pokemon": [],
        "missing_moves": [],
    }
    restored = pdx._deserialize(pdx._serialize(catalog))
    assert isinstance(restored["moves"]["tackle"], Move)
    assert restored["moves"]["tackle"].power == 40
    assert restored["names"] == ["pikachu"]


def test_read_disk_cache_returns_none_on_corrupt_json(tmp_path):
    from src.server.routes import pokedex as pdx
    bad = tmp_path / "bad.json"
    bad.write_text("{this is not valid json", encoding="utf-8")
    with patch.object(pdx, "_CACHE_PATH", bad):
        assert pdx._read_disk_cache() is None


def _settle_initialize(app, catalog_factory):
    """POST initialize then poll status until READY/FAILED; return final status."""

    async def _run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            resp = await ac.post("/api/v1/pokedex/cache/initialize")
            assert resp.status_code == 200
            for _ in range(200):
                st = (await ac.get("/api/v1/pokedex/cache/status")).json()
                if st["status"] in ("READY", "FAILED"):
                    return st
                await asyncio.sleep(0.01)
            raise AssertionError("initialize never settled")

    with patch("src.server.routes.pokedex.load_pokedex_catalog", side_effect=catalog_factory), \
         patch("src.server.routes.pokedex._read_disk_cache", return_value=None), \
         patch("src.server.routes.pokedex._write_disk_cache", return_value=None):
        return asyncio.run(_run())


def test_initialize_reports_upstream_failure_when_pokeapi_empty():
    app = create_app()
    status = _settle_initialize(
        app, lambda *a, **k: {"names": [], "pokemon": {}, "moves": {},
                              "missing_pokemon": [], "missing_moves": []}
    )
    assert status["status"] == "FAILED"
    assert status["error_code"] == "POKEDEX_UPSTREAM_FAILED"
    assert status["error"]  # human-readable message present


def test_initialize_reports_build_failure_without_leaking_stack():
    app = create_app()
    status = _settle_initialize(app, lambda *a, **k: (_ for _ in ()).throw(
        RuntimeError("boom: /secret/path")))
    assert status["status"] == "FAILED"
    assert status["error_code"] == "POKEDEX_BUILD_FAILED"
    # The internal exception text must not be leaked to the client.
    assert "/secret/path" not in status["error"]
    assert "boom" not in status["error"]


def test_pokedex_limit_is_full_national_dex():
    from src.api import POKEDEX_FULL_LIMIT, get_pokemon_choices, load_pokedex_catalog
    import inspect
    from src.server.routes import pokedex as pdx

    assert POKEDEX_FULL_LIMIT == 1025
    assert pdx._POKEDEX_LIMIT == POKEDEX_FULL_LIMIT
    assert inspect.signature(get_pokemon_choices).parameters["limit"].default == 1025
    assert inspect.signature(load_pokedex_catalog).parameters["limit"].default == 1025


def test_cache_is_complete_requires_full_dex():
    from src.server.routes import pokedex as pdx

    full = {"names": [f"species-{i}" for i in range(1025)], "pokemon": {}, "moves": {}}
    stale = {"names": [f"species-{i}" for i in range(151)], "pokemon": {}, "moves": {}}
    assert pdx._cache_is_complete(full)
    assert not pdx._cache_is_complete(stale)
    assert not pdx._cache_is_complete({})


def test_read_disk_cache_ignores_stale_151_species_cache(tmp_path):
    import json
    from src.server.routes import pokedex as pdx

    stale = tmp_path / "stale.json"
    stale.write_text(
        json.dumps({
            "names": [f"species-{i}" for i in range(151)],
            "pokemon": {},
            "moves": {},
            "move_index_complete": True,
            "missing_pokemon": [],
            "missing_moves": [],
        }),
        encoding="utf-8",
    )
    with patch.object(pdx, "_CACHE_PATH", stale):
        assert pdx._read_disk_cache() is None


def test_read_disk_cache_accepts_full_dex_cache(tmp_path):
    import json
    from src.server.routes import pokedex as pdx

    names = [f"species-{i}" for i in range(1025)]
    full = tmp_path / "full.json"
    full.write_text(
        json.dumps({
            "names": names,
            "pokemon": {name: {"name": name} for name in names},
            "moves": {},
            "move_index_complete": True,
            "missing_pokemon": [],
            "missing_moves": [],
        }),
        encoding="utf-8",
    )
    with patch.object(pdx, "_CACHE_PATH", full):
        loaded = pdx._read_disk_cache()
    assert loaded is not None
    assert len(loaded["names"]) == 1025


def test_initialize_sets_ready_and_builds_catalog():
    app = create_app()
    status = _settle_initialize(app, lambda *a, **k: _fake_catalog())
    assert status["status"] == "READY"
    assert status["progress"] == 100
    # The ready catalog is now servable.
    client = make_client()
    client.app.state._pokedex_cache = _fake_catalog()
    assert client.get("/api/v1/pokedex").status_code == 200

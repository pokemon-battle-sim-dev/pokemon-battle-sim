"""Account API boundary tests: auth errors, profile validation, collection caps
and per-account isolation.

Complements ``test_account_api.py`` (happy paths). Every test points
``ACCOUNT_DB_PATH`` at its own temporary file so tests never share state.
"""

import pytest

from helpers import make_client, make_pokemon
from src.server.auth import create_token

# Caps mirrored from ``src/server/account_db.py`` (kept literal on purpose so a
# silent change to a cap shows up as a failing test).
MAX_SAVED_POKEMON = 100
MAX_SAVED_TEAMS = 50
MAX_BATTLE_HISTORY = 50
MAX_TEAM_ENTRIES = 6
MAX_TEAM_NAME = 48
MAX_DISPLAY_NAME = 32
MAX_BIO = 160


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _register(client, username="ash", password="pikachu123", display_name="Ash Ketchum"):
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": username, "password": password, "displayName": display_name},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _login(client, username, password):
    return client.post("/api/v1/auth/login", json={"username": username, "password": password})


def _mon(name="charizard", **kwargs):
    return make_pokemon(name, **kwargs).to_dict()


def _assert_error(resp, status, code):
    assert resp.status_code == status, resp.text
    detail = resp.json()["detail"]
    assert set(detail.keys()) == {"code", "message"}
    assert detail["code"] == code
    assert detail["message"]


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    monkeypatch.setenv("RATE_LIMIT_BATTLE_RECORD", "200")
    monkeypatch.setenv("RATE_LIMIT_ACCOUNT_WRITE", "500")
    return make_client()


def _battle_payload(ended_at=1734567890123, **overrides):
    payload = {
        "endedAt": ended_at,
        "winner": "player",
        "turnCount": 7,
        "mode": "local",
        "aiDifficulty": "hard",
        "playerTeamNames": ["charizard"],
        "opponentTeamNames": ["blastoise"],
    }
    payload.update(overrides)
    return payload


# ---------------------------------------------------------------------------
# Auth failures
# ---------------------------------------------------------------------------
def test_duplicate_registration_returns_409_and_keeps_original(client):
    _register(client, "ash", "pikachu123", "Ash")

    for variant in ("ash", "ASH", "  Ash  "):
        dup = client.post(
            "/api/v1/auth/register",
            json={"username": variant, "password": "other-password"},
        )
        _assert_error(dup, 409, "USERNAME_EXISTS")

    # The conflict must not have overwritten the original password or profile.
    ok = _login(client, "ash", "pikachu123")
    assert ok.status_code == 200
    assert ok.json()["profile"]["displayName"] == "Ash"
    assert _login(client, "ash", "other-password").status_code == 401


def test_wrong_password_is_401_and_unknown_account_is_404(client):
    _register(client, "ash", "pikachu123")

    _assert_error(_login(client, "ash", "wrong-password"), 401, "INCORRECT_PASSWORD")
    # Password comparison is exact (case and whitespace matter).
    _assert_error(_login(client, "ash", "PIKACHU123"), 401, "INCORRECT_PASSWORD")
    _assert_error(_login(client, "ash", " pikachu123"), 401, "INCORRECT_PASSWORD")
    _assert_error(_login(client, "nobody", "pikachu123"), 404, "ACCOUNT_NOT_FOUND")

    # Username is normalized (trimmed + lowercase) on login.
    ok = _login(client, "  ASH  ", "pikachu123")
    assert ok.status_code == 200
    assert ok.json()["profile"]["username"] == "ash"
    assert ok.json()["token"]


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", "/api/v1/account", None),
        ("patch", "/api/v1/account", {"displayName": "Misty"}),
        ("post", "/api/v1/account/pokemon", {"pokemon": _mon("pikachu")}),
        ("delete", "/api/v1/account/pokemon/some-id", None),
        ("post", "/api/v1/account/teams", {"name": "Squad", "entries": []}),
        ("patch", "/api/v1/account/teams/some-id", {"name": "Renamed"}),
        ("post", "/api/v1/account/teams/some-id/duplicate", None),
        ("delete", "/api/v1/account/teams/some-id", None),
        ("post", "/api/v1/account/battles", _battle_payload()),
    ],
)
def test_protected_endpoints_require_auth(client, method, path, body):
    kwargs = {"json": body} if body is not None else {}
    resp = getattr(client, method)(path, **kwargs)
    _assert_error(resp, 401, "AUTH_REQUIRED")


@pytest.mark.parametrize(
    "header,code",
    [
        ("Bearer not-a-jwt", "INVALID_TOKEN"),
        ("Bearer a.b.c", "INVALID_TOKEN"),
        # Wrong scheme or a bare "Bearer" without a token: treated as missing auth.
        ("Token abc.def.ghi", "AUTH_REQUIRED"),
        ("Bearer", "AUTH_REQUIRED"),
    ],
)
def test_malformed_or_missing_bearer_token_is_401(client, header, code):
    resp = client.get("/api/v1/account", headers={"Authorization": header})
    _assert_error(resp, 401, code)


def test_token_for_nonexistent_user_is_rejected(client):
    ghost = create_token("00000000-0000-0000-0000-000000000000")
    resp = client.get("/api/v1/account", headers=_auth(ghost))
    _assert_error(resp, 401, "INVALID_TOKEN")


def test_token_signed_with_wrong_secret_is_rejected(client):
    _register(client, "ash")
    forged = create_token("some-user-id", secret="not-the-server-secret")
    _assert_error(client.get("/api/v1/account", headers=_auth(forged)), 401, "INVALID_TOKEN")


# ---------------------------------------------------------------------------
# Profile patch validation
# ---------------------------------------------------------------------------
def test_profile_display_name_is_truncated_to_32_chars(client):
    token = _register(client)["token"]

    at_limit = "A" * MAX_DISPLAY_NAME
    ok = client.patch("/api/v1/account", json={"displayName": at_limit}, headers=_auth(token))
    assert ok.status_code == 200
    assert ok.json()["displayName"] == at_limit

    truncated = client.patch(
        "/api/v1/account", json={"displayName": "  " + "B" * 40 + "  "}, headers=_auth(token)
    )
    assert truncated.status_code == 200
    assert truncated.json()["displayName"] == "B" * MAX_DISPLAY_NAME

    # Re-read: the truncation was persisted, not just applied to the response.
    me = client.get("/api/v1/account", headers=_auth(token))
    assert me.json()["displayName"] == "B" * MAX_DISPLAY_NAME


def test_profile_bio_is_trimmed_and_truncated_to_160_chars(client):
    token = _register(client)["token"]

    at_limit = "C" * MAX_BIO
    ok = client.patch("/api/v1/account", json={"bio": at_limit}, headers=_auth(token))
    assert ok.status_code == 200
    assert ok.json()["bio"] == at_limit

    padded = client.patch(
        "/api/v1/account", json={"bio": "  " + "D" * 200 + "  "}, headers=_auth(token)
    )
    assert padded.status_code == 200
    assert padded.json()["bio"] == "D" * MAX_BIO
    assert len(padded.json()["bio"]) == MAX_BIO

    cleared = client.patch("/api/v1/account", json={"bio": ""}, headers=_auth(token))
    assert cleared.json()["bio"] == ""


def test_profile_patch_blank_display_name_and_empty_patch_are_noops(client):
    token = _register(client, display_name="Ash Ketchum")["token"]

    unchanged = client.patch("/api/v1/account", json={}, headers=_auth(token))
    assert unchanged.status_code == 200
    assert unchanged.json()["displayName"] == "Ash Ketchum"

    blank = client.patch("/api/v1/account", json={"displayName": "   "}, headers=_auth(token))
    assert blank.status_code == 200
    assert blank.json()["displayName"] == "Ash Ketchum"

    # null fields are ignored (not written as NULL over existing values).
    explicit_null = client.patch(
        "/api/v1/account",
        json={"displayName": None, "bio": None, "favoriteType": None},
        headers=_auth(token),
    )
    assert explicit_null.json()["displayName"] == "Ash Ketchum"


def test_profile_patch_updates_every_optional_field(client):
    token = _register(client)["token"]

    updated = client.patch(
        "/api/v1/account",
        json={
            "displayName": "Misty",
            "bio": "Cerulean Gym",
            "avatarSpecies": "starmie",
            "bannerColor": "#0ea5e9",
            "favoriteType": "water",
            "equippedTitle": "Gym Leader",
        },
        headers=_auth(token),
    )
    assert updated.status_code == 200
    profile = updated.json()
    assert profile["displayName"] == "Misty"
    assert profile["bio"] == "Cerulean Gym"
    assert profile["avatarSpecies"] == "starmie"
    assert profile["bannerColor"] == "#0ea5e9"
    assert profile["favoriteType"] == "water"
    assert profile["equippedTitle"] == "Gym Leader"

    # A later patch only touches the fields it names.
    partial = client.patch(
        "/api/v1/account", json={"favoriteType": "fire"}, headers=_auth(token)
    )
    profile = partial.json()
    assert profile["favoriteType"] == "fire"
    assert profile["avatarSpecies"] == "starmie"
    assert profile["equippedTitle"] == "Gym Leader"
    assert profile["displayName"] == "Misty"


def test_profile_patch_does_not_leak_to_another_account(client):
    ash = _register(client, "ash", "pikachu123", "Ash")["token"]
    brock = _register(client, "brock", "onyx1234", "Brock")["token"]

    client.patch("/api/v1/account", json={"displayName": "Red", "bio": "Pallet"}, headers=_auth(ash))

    brock_profile = client.get("/api/v1/account", headers=_auth(brock)).json()
    assert brock_profile["displayName"] == "Brock"
    assert brock_profile["bio"] == ""


# ---------------------------------------------------------------------------
# Collection caps & eviction order
# ---------------------------------------------------------------------------
def test_saved_pokemon_cap_evicts_oldest(client):
    token = _register(client)["token"]
    headers = _auth(token)

    last = None
    for i in range(MAX_SAVED_POKEMON + 5):
        last = client.post(
            "/api/v1/account/pokemon",
            json={"label": f"mon-{i}", "pokemon": _mon("pikachu")},
            headers=headers,
        )
        assert last.status_code == 201, last.text

    saved = last.json()["savedPokemon"]
    assert len(saved) == MAX_SAVED_POKEMON
    labels = [entry["label"] for entry in saved]
    # Newest first; the five oldest (mon-0 .. mon-4) are gone.
    assert labels == [f"mon-{i}" for i in range(MAX_SAVED_POKEMON + 4, 4, -1)]
    assert "mon-0" not in labels and "mon-4" not in labels
    assert "mon-5" in labels

    # Persisted: a fresh read sees the same capped collection.
    reread = client.get("/api/v1/account", headers=headers).json()["savedPokemon"]
    assert [entry["label"] for entry in reread] == labels


def test_saved_pokemon_label_defaults_to_species_name(client):
    token = _register(client)["token"]
    headers = _auth(token)

    blank = client.post(
        "/api/v1/account/pokemon",
        json={"label": "   ", "pokemon": _mon("snorlax")},
        headers=headers,
    )
    assert blank.status_code == 201
    assert blank.json()["savedPokemon"][0]["label"] == "snorlax"


def test_saved_teams_cap_evicts_oldest(client):
    token = _register(client)["token"]
    headers = _auth(token)

    last = None
    for i in range(MAX_SAVED_TEAMS + 5):
        last = client.post(
            "/api/v1/account/teams",
            json={"name": f"team-{i}", "entries": [{"id": "p1", "pokemon": _mon("pikachu")}]},
            headers=headers,
        )
        assert last.status_code == 201, last.text

    teams = last.json()["savedTeams"]
    assert len(teams) == MAX_SAVED_TEAMS
    names = [team["name"] for team in teams]
    assert names == [f"team-{i}" for i in range(MAX_SAVED_TEAMS + 4, 4, -1)]
    assert "team-0" not in names and "team-4" not in names


def test_battle_history_cap_evicts_oldest_by_ended_at(client):
    token = _register(client)["token"]
    headers = _auth(token)

    last = None
    for i in range(MAX_BATTLE_HISTORY + 5):
        last = client.post(
            "/api/v1/account/battles",
            json=_battle_payload(ended_at=1_000 + i),
            headers=headers,
        )
        assert last.status_code == 201, last.text

    history = last.json()["battleHistory"]
    assert len(history) == MAX_BATTLE_HISTORY
    ended = [item["endedAt"] for item in history]
    assert ended == sorted(ended, reverse=True)
    assert ended[0] == 1_000 + MAX_BATTLE_HISTORY + 4
    assert ended[-1] == 1_000 + 5
    assert 1_000 not in ended and 1_004 not in ended


def test_battle_history_orders_by_ended_at_not_insertion_order(client):
    token = _register(client)["token"]
    headers = _auth(token)

    # Post an old battle last: it must still sort to the bottom (and be the
    # first one evicted once the cap is exceeded).
    for ended_at in (3_000, 2_000, 1_000):
        client.post("/api/v1/account/battles", json=_battle_payload(ended_at=ended_at), headers=headers)

    history = client.get("/api/v1/account", headers=headers).json()["battleHistory"]
    assert [item["endedAt"] for item in history] == [3_000, 2_000, 1_000]

    for i in range(MAX_BATTLE_HISTORY - 2):
        client.post(
            "/api/v1/account/battles",
            json=_battle_payload(ended_at=4_000 + i),
            headers=headers,
        )
    ended = [item["endedAt"] for item in client.get("/api/v1/account", headers=headers).json()["battleHistory"]]
    assert len(ended) == MAX_BATTLE_HISTORY
    assert 1_000 not in ended  # the oldest ended_at was evicted
    assert 4_000 + (MAX_BATTLE_HISTORY - 3) in ended


def test_battle_history_summary_snapshot_is_optional(client):
    token = _register(client)["token"]
    headers = _auth(token)

    resp = client.post(
        "/api/v1/account/battles",
        json=_battle_payload(aiDifficulty=None),
        headers=headers,
    )
    assert resp.status_code == 201
    item = resp.json()["battleHistory"][0]
    assert "summarySnapshot" not in item
    assert item["aiDifficulty"] is None
    assert item["playerTeamNames"] == ["charizard"]
    assert item["opponentTeamNames"] == ["blastoise"]


# ---------------------------------------------------------------------------
# Team validation boundaries
# ---------------------------------------------------------------------------
def test_team_name_is_trimmed_and_truncated_and_blank_name_gets_default(client):
    token = _register(client)["token"]
    headers = _auth(token)

    long_name = client.post(
        "/api/v1/account/teams",
        json={"name": "  " + "Z" * 80 + "  ", "entries": []},
        headers=headers,
    )
    assert long_name.status_code == 201
    assert long_name.json()["savedTeams"][0]["name"] == "Z" * MAX_TEAM_NAME

    blank = client.post(
        "/api/v1/account/teams",
        json={"name": "   ", "side": "opponent", "entries": [{"id": "p1", "pokemon": _mon("pikachu")}]},
        headers=headers,
    )
    assert blank.status_code == 201
    assert blank.json()["savedTeams"][0]["name"] == "opponent team (1)"
    assert blank.json()["savedTeams"][0]["side"] == "opponent"

    # Renaming to a whitespace-only string is ignored.
    team_id = blank.json()["savedTeams"][0]["id"]
    renamed = client.patch(
        f"/api/v1/account/teams/{team_id}", json={"name": "   "}, headers=headers
    )
    assert renamed.json()["savedTeams"][0]["name"] == "opponent team (1)"


def test_team_entries_are_trimmed_to_six(client):
    token = _register(client)["token"]
    headers = _auth(token)

    entries = [{"id": f"p{i}", "pokemon": _mon("pikachu")} for i in range(9)]
    saved = client.post(
        "/api/v1/account/teams", json={"name": "Big Squad", "entries": entries}, headers=headers
    )
    assert saved.status_code == 201
    assert len(saved.json()["savedTeams"][0]["entries"]) == MAX_TEAM_ENTRIES
    assert [e["id"] for e in saved.json()["savedTeams"][0]["entries"]] == ["p0", "p1", "p2", "p3", "p4", "p5"]

    team_id = saved.json()["savedTeams"][0]["id"]
    patched = client.patch(
        f"/api/v1/account/teams/{team_id}", json={"entries": entries[:8]}, headers=headers
    )
    assert len(patched.json()["savedTeams"][0]["entries"]) == MAX_TEAM_ENTRIES


def test_team_patch_and_delete_with_unknown_id_are_noops(client):
    token = _register(client)["token"]
    headers = _auth(token)
    client.post(
        "/api/v1/account/teams",
        json={"name": "Starter Squad", "entries": []},
        headers=headers,
    )

    patched = client.patch(
        "/api/v1/account/teams/does-not-exist", json={"name": "Hijacked"}, headers=headers
    )
    assert patched.status_code == 200
    assert [t["name"] for t in patched.json()["savedTeams"]] == ["Starter Squad"]

    removed = client.delete("/api/v1/account/teams/does-not-exist", headers=headers)
    assert removed.status_code == 200
    assert len(removed.json()["savedTeams"]) == 1

    dup = client.post("/api/v1/account/teams/does-not-exist/duplicate", headers=headers)
    assert dup.status_code == 201
    assert len(dup.json()["savedTeams"]) == 1


# ---------------------------------------------------------------------------
# Isolation
# ---------------------------------------------------------------------------
def test_account_data_is_isolated_across_every_collection(client):
    ash = _register(client, "ash", "pikachu123", "Ash")["token"]
    misty = _register(client, "misty", "starmie123", "Misty")["token"]
    ash_h, misty_h = _auth(ash), _auth(misty)

    client.post("/api/v1/account/pokemon", json={"label": "Ash's Ace", "pokemon": _mon("charizard")}, headers=ash_h)
    ash_team = client.post(
        "/api/v1/account/teams",
        json={"name": "Ash Team", "entries": [{"id": "p1", "pokemon": _mon("pikachu")}]},
        headers=ash_h,
    ).json()["savedTeams"][0]["id"]
    client.post("/api/v1/account/battles", json=_battle_payload(ended_at=5_000), headers=ash_h)
    client.patch("/api/v1/account", json={"displayName": "Ash Ketchum"}, headers=ash_h)

    # Misty starts empty and cannot see any of Ash's data.
    misty_profile = client.get("/api/v1/account", headers=misty_h).json()
    assert misty_profile["savedPokemon"] == []
    assert misty_profile["savedTeams"] == []
    assert misty_profile["battleHistory"] == []
    assert misty_profile["displayName"] == "Misty"

    # Cross-account mutations: Misty's token cannot rename, duplicate or delete
    # Ash's team, and Ash's data is untouched afterwards.
    client.patch(f"/api/v1/account/teams/{ash_team}", json={"name": "Stolen"}, headers=misty_h)
    client.post(f"/api/v1/account/teams/{ash_team}/duplicate", headers=misty_h)
    client.delete(f"/api/v1/account/teams/{ash_team}", headers=misty_h)
    client.delete("/api/v1/account/pokemon/whatever-id", headers=misty_h)

    misty_after = client.get("/api/v1/account", headers=misty_h).json()
    assert misty_after["savedTeams"] == []
    assert misty_after["savedPokemon"] == []

    ash_after = client.get("/api/v1/account", headers=ash_h).json()
    assert [t["name"] for t in ash_after["savedTeams"]] == ["Ash Team"]
    assert ash_after["savedTeams"][0]["id"] == ash_team
    assert [p["label"] for p in ash_after["savedPokemon"]] == ["Ash's Ace"]
    assert [b["endedAt"] for b in ash_after["battleHistory"]] == [5_000]
    assert ash_after["displayName"] == "Ash Ketchum"


def test_caps_are_tracked_per_account(client):
    ash = _register(client, "ash", "pikachu123", "Ash")["token"]
    misty = _register(client, "misty", "starmie123", "Misty")["token"]

    for i in range(MAX_SAVED_POKEMON + 2):
        client.post(
            "/api/v1/account/pokemon",
            json={"label": f"ash-{i}", "pokemon": _mon("pikachu")},
            headers=_auth(ash),
        )
    client.post(
        "/api/v1/account/pokemon",
        json={"label": "misty-0", "pokemon": _mon("staryu")},
        headers=_auth(misty),
    )

    ash_labels = [p["label"] for p in client.get("/api/v1/account", headers=_auth(ash)).json()["savedPokemon"]]
    misty_labels = [p["label"] for p in client.get("/api/v1/account", headers=_auth(misty)).json()["savedPokemon"]]
    assert len(ash_labels) == MAX_SAVED_POKEMON
    assert "ash-0" not in ash_labels and "ash-1" not in ash_labels
    assert misty_labels == ["misty-0"]

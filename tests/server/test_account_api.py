"""Account API tests: auth (register/login), profile CRUD, and persistence.

The accounts layer is the only stateful part of the backend: it persists to
SQLite (``ACCOUNT_DB_PATH``) and issues stateless HS256 JWTs. These tests pin
that contract — auth envelope shape, business-error codes, data CRUD, per-account
isolation, and survival across an app "restart" (a fresh ``create_app`` over the
same database file).
"""

from helpers import make_client, make_pokemon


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


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
def test_register_login_roundtrip(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    client = make_client()

    created = _register(client)
    assert created["profile"]["username"] == "ash"
    assert created["profile"]["displayName"] == "Ash Ketchum"
    assert created["profile"]["savedPokemon"] == []
    assert created["profile"]["savedTeams"] == []
    assert created["profile"]["battleHistory"] == []
    assert created["token"]

    # Duplicate username is rejected (case-insensitive).
    dup = client.post("/api/v1/auth/register", json={"username": "ASH", "password": "x1234"})
    assert dup.status_code == 409
    assert dup.json()["detail"]["code"] == "USERNAME_EXISTS"

    # Wrong password, unknown account.
    assert _login(client, "ash", "wrong").json()["detail"]["code"] == "INCORRECT_PASSWORD"
    assert _login(client, "nobody", "x1234").json()["detail"]["code"] == "ACCOUNT_NOT_FOUND"

    # Correct login is case-insensitive on username.
    ok = _login(client, "ASH", "pikachu123")
    assert ok.status_code == 200
    assert ok.json()["profile"]["username"] == "ash"


def test_register_validation(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    client = make_client()

    short_user = client.post("/api/v1/auth/register", json={"username": "a", "password": "x1234"})
    assert short_user.status_code == 422
    assert short_user.json()["detail"]["code"] == "USERNAME_TOO_SHORT"

    short_pass = client.post("/api/v1/auth/register", json={"username": "brock", "password": "abc"})
    assert short_pass.status_code == 422
    assert short_pass.json()["detail"]["code"] == "PASSWORD_TOO_SHORT"


def test_auth_required_and_invalid_token(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    client = make_client()

    assert client.get("/api/v1/account").status_code == 401
    assert client.get("/api/v1/account").json()["detail"]["code"] == "AUTH_REQUIRED"

    bad = client.get("/api/v1/account", headers=_auth("not-a-jwt"))
    assert bad.status_code == 401
    assert bad.json()["detail"]["code"] == "INVALID_TOKEN"


# ---------------------------------------------------------------------------
# Profile
# ---------------------------------------------------------------------------
def test_profile_patch(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    client = make_client()
    token = _register(client)["token"]

    updated = client.patch(
        "/api/v1/account",
        json={"displayName": "  Misty  ", "bio": "Cerulean City Gym Leader", "favoriteType": "water"},
        headers=_auth(token),
    )
    assert updated.status_code == 200
    profile = updated.json()
    assert profile["displayName"] == "Misty"
    assert profile["bio"] == "Cerulean City Gym Leader"
    assert profile["favoriteType"] == "water"


# ---------------------------------------------------------------------------
# Saved Pokémon
# ---------------------------------------------------------------------------
def test_save_and_delete_pokemon(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    client = make_client()
    token = _register(client)["token"]

    saved = client.post(
        "/api/v1/account/pokemon",
        json={"label": "My Ace", "side": "player", "pokemon": _mon("charizard")},
        headers=_auth(token),
    )
    assert saved.status_code == 201
    profile = saved.json()
    assert len(profile["savedPokemon"]) == 1
    assert profile["savedPokemon"][0]["label"] == "My Ace"
    assert profile["savedPokemon"][0]["pokemon"]["name"] == "charizard"

    pokemon_id = profile["savedPokemon"][0]["id"]
    removed = client.delete(f"/api/v1/account/pokemon/{pokemon_id}", headers=_auth(token))
    assert removed.status_code == 200
    assert removed.json()["savedPokemon"] == []


# ---------------------------------------------------------------------------
# Saved teams
# ---------------------------------------------------------------------------
def test_team_crud(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    client = make_client()
    token = _register(client)["token"]

    saved = client.post(
        "/api/v1/account/teams",
        json={"name": "Starter Squad", "side": "player",
              "entries": [{"id": "p1", "pokemon": _mon("charizard")}]},
        headers=_auth(token),
    )
    assert saved.status_code == 201
    team_id = saved.json()["savedTeams"][0]["id"]

    renamed = client.patch(
        f"/api/v1/account/teams/{team_id}", json={"name": "  Champion Six  "}, headers=_auth(token)
    )
    assert renamed.json()["savedTeams"][0]["name"] == "Champion Six"

    updated = client.patch(
        f"/api/v1/account/teams/{team_id}",
        json={"name": "Kanto Finals", "entries": [{"id": "p2", "pokemon": _mon("blastoise", types=["water"])}]},
        headers=_auth(token),
    )
    assert updated.json()["savedTeams"][0]["name"] == "Kanto Finals"
    assert updated.json()["savedTeams"][0]["entries"][0]["pokemon"]["name"] == "blastoise"

    # Duplicate adds a "(Copy)" with fresh entry ids.
    duplicated = client.post(f"/api/v1/account/teams/{team_id}/duplicate", headers=_auth(token))
    assert duplicated.status_code == 201
    assert len(duplicated.json()["savedTeams"]) == 2
    copy_team = next(t for t in duplicated.json()["savedTeams"] if t["id"] != team_id)
    assert copy_team["name"] == "Kanto Finals (Copy)"

    removed = client.delete(f"/api/v1/account/teams/{team_id}", headers=_auth(token))
    assert removed.status_code == 200
    assert len(removed.json()["savedTeams"]) == 1


# ---------------------------------------------------------------------------
# Battle history
# ---------------------------------------------------------------------------
def test_record_battle_with_summary(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    client = make_client()
    token = _register(client)["token"]

    snapshot = {
        "events": [{"sequence": 0, "turn": 1, "type": "damage", "text": "hit"}],
        "playerTeam": [{"name": "charizard"}],
        "opponentTeam": [],
        "aiBadge": "AI · Hard",
    }
    recorded = client.post(
        "/api/v1/account/battles",
        json={
            "endedAt": 1734567890123,
            "winner": "player",
            "turnCount": 7,
            "mode": "local",
            "aiDifficulty": "hard",
            "playerTeamNames": ["charizard"],
            "opponentTeamNames": ["blastoise"],
            "summarySnapshot": snapshot,
        },
        headers=_auth(token),
    )
    assert recorded.status_code == 201
    history = recorded.json()["battleHistory"]
    assert len(history) == 1
    assert history[0]["winner"] == "player"
    assert history[0]["summarySnapshot"]["aiBadge"] == "AI · Hard"
    assert history[0]["summarySnapshot"]["events"][0]["text"] == "hit"


def test_delete_local_battle_allowed_pvp_and_tower_forbidden(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    client = make_client()
    token = _register(client)["token"]

    for category, mode in [("local", "local"), ("tower", "online"), ("pvp", "online")]:
        res = client.post(
            "/api/v1/account/battles",
            json={
                "endedAt": 1734567890123,
                "winner": "player",
                "turnCount": 4,
                "mode": mode,
                "category": category,
                "playerTeamNames": ["charizard"],
                "opponentTeamNames": ["blastoise"],
            },
            headers=_auth(token),
        )
        assert res.status_code == 201

    history = client.get("/api/v1/account", headers=_auth(token)).json()["battleHistory"]
    by_cat = {h["category"]: h["id"] for h in history}

    del_local = client.delete(f"/api/v1/account/battles/{by_cat['local']}", headers=_auth(token))
    assert del_local.status_code == 200
    assert len(del_local.json()["battleHistory"]) == 2

    for protected in ("tower", "pvp"):
        resp = client.delete(f"/api/v1/account/battles/{by_cat[protected]}", headers=_auth(token))
        assert resp.status_code == 400
        assert resp.json()["detail"]["code"] == "BATTLE_DELETE_FORBIDDEN"


# ---------------------------------------------------------------------------
# Isolation & persistence
# ---------------------------------------------------------------------------
def test_account_isolation_and_restart_persistence(monkeypatch, tmp_path):
    db = str(tmp_path / "accounts.db")
    monkeypatch.setenv("ACCOUNT_DB_PATH", db)
    client = make_client()

    ash = _register(client, "ash", "pikachu123", "Ash")
    ash_token = ash["token"]
    client.post("/api/v1/account/pokemon", json={"pokemon": _mon("pikachu")}, headers=_auth(ash_token))

    brock = _register(client, "brock", "onyx1234", "Brock")
    brock_token = brock["token"]
    brock_profile = client.get("/api/v1/account", headers=_auth(brock_token)).json()
    assert brock_profile["savedPokemon"] == []  # isolated from Ash

    # A fresh app over the same database file still honours the same users and
    # the original JWT — this is the cross-device / restart guarantee.
    restarted = make_client()
    me = restarted.get("/api/v1/account", headers=_auth(ash_token))
    assert me.status_code == 200
    assert me.json()["username"] == "ash"
    assert len(me.json()["savedPokemon"]) == 1

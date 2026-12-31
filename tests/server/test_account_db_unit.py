"""Direct unit tests for the SQLite account store (no HTTP layer).

``test_account_boundaries.py`` covers the API-facing error contract; these
tests pin the storage-level guarantees that would otherwise regress silently:
credential hashing at rest, ping/probe behaviour, duplicate-team deep copying,
no-op mutations for unknown ids, and behaviour under concurrent writers.
"""

from __future__ import annotations

import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest

from src.server import account_db
from src.server.auth import hash_password, verify_password

SAMPLE_MON = {"name": "pikachu", "level": 50, "types": ["electric"]}


@pytest.fixture
def db(monkeypatch, tmp_path):
    path = tmp_path / "accounts.db"
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(path))
    account_db.init_db()
    return path


def _user(username="ash", password="pikachu123", display_name="Ash Ketchum"):
    user_id = account_db.register(username, password, display_name)
    assert account_db.authenticate(username, password) == user_id
    return user_id


def _team_entries():
    return [
        {"id": "slot-1", "pokemon": {"name": "pikachu", "level": 50}},
        {"id": "slot-2", "pokemon": {"name": "bulbasaur", "level": 50}},
    ]


def _error_code(excinfo):
    return excinfo.value.code


# ---------------------------------------------------------------------------
# Schema / connectivity
# ---------------------------------------------------------------------------
def test_init_db_creates_missing_parent_directories_and_is_idempotent(monkeypatch, tmp_path):
    path = tmp_path / "deeply" / "nested" / "accounts.db"
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(path))

    account_db.init_db()
    account_db.init_db()  # second call must not fail or wipe data
    user_id = _user()
    account_db.init_db()

    assert path.exists()
    assert account_db.user_exists(user_id)
    with sqlite3.connect(path) as conn:
        tables = {
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        }
    assert {"users", "saved_pokemon", "saved_teams", "battle_history"} <= tables


def test_data_written_in_one_call_is_visible_from_a_fresh_query(db):
    user_id = _user()
    account_db.add_pokemon(user_id, "Starter", SAMPLE_MON, "player")

    # A separate connection/thread observes committed data.
    with ThreadPoolExecutor(max_workers=1) as pool:
        profile = pool.submit(account_db.get_profile, user_id).result()

    assert [p["label"] for p in profile["savedPokemon"]] == ["Starter"]
    assert profile["savedPokemon"][0]["pokemon"] == SAMPLE_MON


def test_ping_returns_positive_latency_in_milliseconds(db):
    latency = account_db.ping()
    assert isinstance(latency, float)
    assert latency >= 0.0
    assert latency < 5000.0


def test_ping_works_before_schema_is_initialised(monkeypatch, tmp_path):
    # /health may probe a database file that has never been initialised.
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "empty.db"))
    assert account_db.ping(timeout=0.5) >= 0.0


def test_ping_raises_sqlite_error_when_database_is_unreachable(monkeypatch, tmp_path):
    # A directory path is a portable way to make sqlite unable to open a DB.
    directory = tmp_path / "not-a-db"
    directory.mkdir()
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(directory))

    with pytest.raises(sqlite3.Error):
        account_db.ping(timeout=0.2)

    # The probe must not create or mutate schema in an unreachable location.
    assert list(directory.iterdir()) == []


def test_ping_raises_when_parent_directory_does_not_exist(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "missing" / "accounts.db"))
    with pytest.raises(sqlite3.Error):
        account_db.ping(timeout=0.2)
    assert not (tmp_path / "missing").exists()


# ---------------------------------------------------------------------------
# Credential storage at rest
# ---------------------------------------------------------------------------
def test_passwords_are_stored_as_salted_pbkdf2_hashes_not_plaintext(db):
    user_id = _user("ash", "pikachu123")
    second_id = _user("misty", "pikachu123")  # same password, different account

    with sqlite3.connect(db) as conn:
        conn.row_factory = sqlite3.Row
        rows = {
            row["id"]: row
            for row in conn.execute("SELECT id, salt, password_hash FROM users").fetchall()
        }

    first, second = rows[user_id], rows[second_id]
    for row in (first, second):
        assert "pikachu123" not in row["password_hash"]
        assert row["password_hash"] != "pikachu123"
        assert len(row["password_hash"]) == 64
        int(row["password_hash"], 16)  # lowercase hex digest
        assert len(row["salt"]) == 32
        int(row["salt"], 16)
        assert verify_password("pikachu123", row["salt"], row["password_hash"])

    # Same password never produces the same salt or digest twice.
    assert first["salt"] != second["salt"]
    assert first["password_hash"] != second["password_hash"]
    assert hash_password("pikachu123", first["salt"]) == first["password_hash"]


def test_register_normalises_username_and_defaults_display_name(db):
    user_id = account_db.register("  ASH  ", "pikachu123", "   ")
    assert account_db.authenticate("ash", "pikachu123") == user_id

    with sqlite3.connect(db) as conn:
        username, display_name = conn.execute(
            "SELECT username, display_name FROM users WHERE id = ?", (user_id,)
        ).fetchone()
    assert username == "ash"
    assert display_name == "ash"

    # Explicit display names are trimmed, not case-folded.
    other = account_db.register("Misty", "starmie456", "  Misty Waterflower  ")
    assert account_db.get_profile(other)["displayName"] == "Misty Waterflower"


def test_register_rejects_short_username_and_password_before_touching_db(db):
    with pytest.raises(account_db.AccountError) as excinfo:
        account_db.register(" a ", "long-enough", "A")
    assert _error_code(excinfo) == "USERNAME_TOO_SHORT"

    with pytest.raises(account_db.AccountError) as excinfo:
        account_db.register("ash", "1234567", "Ash")
    assert _error_code(excinfo) == "PASSWORD_TOO_SHORT"

    with pytest.raises(account_db.AccountError) as excinfo:
        account_db.register("ash", "onlyletters", "Ash")
    assert _error_code(excinfo) == "WEAK_PASSWORD"

    account_db.register("ash", "pikachu123", "Ash")
    with pytest.raises(account_db.AccountError) as excinfo:
        # Collides after trimming + case-folding.
        account_db.register(" ASH ", "different1", "Other")
    assert _error_code(excinfo) == "USERNAME_EXISTS"

    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1
        assert conn.execute("SELECT username FROM users").fetchone()[0] == "ash"


def test_authenticate_distinguishes_unknown_user_from_wrong_password(db):
    _user("ash", "pikachu123")

    with pytest.raises(account_db.AccountError) as excinfo:
        account_db.authenticate("nobody", "pikachu123")
    assert _error_code(excinfo) == "ACCOUNT_NOT_FOUND"

    for bad in ("wrong", "PIKACHU123", "pikachu123 ", "pikachu12"):
        with pytest.raises(account_db.AccountError) as excinfo:
            account_db.authenticate("ash", bad)
        assert _error_code(excinfo) == "INCORRECT_PASSWORD"


# ---------------------------------------------------------------------------
# Unknown-user / unknown-record boundaries
# ---------------------------------------------------------------------------
def test_user_exists_is_false_for_missing_or_malformed_ids(db):
    user_id = _user()
    assert account_db.user_exists(user_id) is True
    assert account_db.user_exists("missing") is False
    assert account_db.user_exists("") is False
    assert account_db.user_exists(user_id.upper()) is False


def test_profile_read_and_update_raise_account_not_found_for_unknown_user(db):
    with pytest.raises(account_db.AccountError) as excinfo:
        account_db.get_profile("ghost")
    assert _error_code(excinfo) == "ACCOUNT_NOT_FOUND"

    with pytest.raises(account_db.AccountError) as excinfo:
        account_db.update_profile("ghost", {"displayName": "Ghost", "bio": "boo"})
    assert _error_code(excinfo) == "ACCOUNT_NOT_FOUND"


def test_every_mutation_rejects_unknown_user_without_creating_orphans(db):
    battle = {
        "endedAt": 1734567890123,
        "winner": "player",
        "turnCount": 3,
        "mode": "local",
    }
    operations = {
        "add_pokemon": lambda: account_db.add_pokemon("ghost", "x", SAMPLE_MON, "player"),
        "delete_pokemon": lambda: account_db.delete_pokemon("ghost", "p1"),
        "add_team": lambda: account_db.add_team("ghost", "Team", _team_entries(), "player"),
        "update_team": lambda: account_db.update_team("ghost", "t1", {"name": "New"}),
        "duplicate_team": lambda: account_db.duplicate_team("ghost", "t1"),
        "rename_team": lambda: account_db.rename_team("ghost", "t1", "New"),
        "delete_team": lambda: account_db.delete_team("ghost", "t1"),
        "add_battle": lambda: account_db.add_battle("ghost", battle),
    }

    for name, operation in operations.items():
        with pytest.raises(account_db.AccountError, match="Account not found.") as excinfo:
            operation()
        assert _error_code(excinfo) == "ACCOUNT_NOT_FOUND", name

    with sqlite3.connect(db) as conn:
        for table in ("saved_pokemon", "saved_teams", "battle_history"):
            assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0, table


def test_mutations_on_unknown_record_ids_are_noops_for_existing_user(db):
    user_id = _user()
    before = account_db.get_profile(user_id)

    assert account_db.update_team(user_id, "missing", {"name": "Nope"}) == before
    assert account_db.duplicate_team(user_id, "missing") == before
    assert account_db.rename_team(user_id, "missing", "Nope") == before
    assert account_db.delete_team(user_id, "missing") == before
    assert account_db.delete_pokemon(user_id, "missing") == before
    assert account_db.get_profile(user_id) == before


def test_other_users_records_are_invisible_to_mutation_by_id(db):
    ash = _user("ash", "pikachu123")
    misty = _user("misty", "starmie456")

    with_pokemon = account_db.add_pokemon(ash, "Pika", SAMPLE_MON, "player")
    pokemon_id = with_pokemon["savedPokemon"][0]["id"]
    with_team = account_db.add_team(ash, "Ash Team", _team_entries(), "player")
    team_id = with_team["savedTeams"][0]["id"]
    account_db.add_battle(ash, {
        "endedAt": 1734567890123, "winner": "player", "turnCount": 3, "mode": "local",
    })
    ash_before = account_db.get_profile(ash)

    # Misty guesses Ash's record ids: nothing is read, changed, copied or deleted.
    assert account_db.delete_pokemon(misty, pokemon_id)["savedPokemon"] == []
    assert account_db.update_team(misty, team_id, {"name": "Stolen"})["savedTeams"] == []
    assert account_db.duplicate_team(misty, team_id)["savedTeams"] == []
    assert account_db.rename_team(misty, team_id, "Stolen")["savedTeams"] == []
    assert account_db.delete_team(misty, team_id)["savedTeams"] == []

    assert account_db.get_profile(ash) == ash_before
    assert account_db.get_profile(misty)["savedPokemon"] == []
    assert account_db.get_profile(misty)["battleHistory"] == []


# ---------------------------------------------------------------------------
# Team operations
# ---------------------------------------------------------------------------
def test_duplicate_team_deep_copies_entries_with_fresh_ids(db):
    user_id = _user()
    profile = account_db.add_team(user_id, "Kanto Crew", _team_entries(), "player")
    original = profile["savedTeams"][0]

    profile = account_db.duplicate_team(user_id, original["id"])

    assert len(profile["savedTeams"]) == 2
    copy, kept_original = profile["savedTeams"]  # newest first
    assert copy["id"] != original["id"]
    assert copy["name"] == "Kanto Crew (Copy)"
    assert copy["side"] == "player"
    assert [e["pokemon"] for e in copy["entries"]] == [e["pokemon"] for e in original["entries"]]

    original_entry_ids = {e["id"] for e in original["entries"]}
    copy_entry_ids = {e["id"] for e in copy["entries"]}
    assert len(copy_entry_ids) == len(copy["entries"])
    assert copy_entry_ids.isdisjoint(original_entry_ids)

    # The stored original is untouched.
    assert kept_original["id"] == original["id"]
    assert kept_original["name"] == "Kanto Crew"
    assert kept_original["entries"] == original["entries"]


def test_duplicate_team_twice_produces_independent_copies(db):
    user_id = _user()
    team_id = account_db.add_team(user_id, "Solo", [], "opponent")["savedTeams"][0]["id"]

    account_db.duplicate_team(user_id, team_id)
    profile = account_db.duplicate_team(user_id, team_id)

    copies = [t for t in profile["savedTeams"] if t["id"] != team_id]
    assert len(copies) == 2
    assert [t["name"] for t in copies] == ["Solo (Copy)", "Solo (Copy)"]
    assert len({t["id"] for t in profile["savedTeams"]}) == 3
    assert all(t["side"] == "opponent" and t["entries"] == [] for t in copies)


def test_duplicate_team_copies_six_entries_and_caps_overlong_teams(db):
    user_id = _user()
    entries = [{"id": f"e{i}", "pokemon": {"name": f"mon{i}"}} for i in range(9)]
    profile = account_db.add_team(user_id, "Big", entries, "player")
    team = profile["savedTeams"][0]
    assert len(team["entries"]) == 6

    profile = account_db.duplicate_team(user_id, team["id"])
    copy = profile["savedTeams"][0]

    assert [e["pokemon"] for e in copy["entries"]] == [{"name": f"mon{i}"} for i in range(6)]
    assert len({e["id"] for e in copy["entries"]}) == 6


def test_update_team_patch_semantics_and_rename_alias(db):
    user_id = _user()
    entries = _team_entries()
    team_id = account_db.add_team(user_id, "Original", entries, "player")["savedTeams"][0]["id"]

    # Renaming only keeps side and entries.
    profile = account_db.update_team(user_id, team_id, {"name": "  Renamed  "})
    team = profile["savedTeams"][0]
    assert (team["name"], team["side"], team["entries"]) == ("Renamed", "player", entries)

    # Blank or whitespace-only names are ignored rather than clearing the name.
    profile = account_db.update_team(user_id, team_id, {"name": "   "})
    assert profile["savedTeams"][0]["name"] == "Renamed"

    # Missing keys leave fields unchanged; provided fields are applied.
    replacement = [{"id": "new-1", "pokemon": {"name": "eevee"}}]
    profile = account_db.update_team(user_id, team_id, {"entries": replacement})
    team = profile["savedTeams"][0]
    assert (team["name"], team["side"], team["entries"]) == ("Renamed", "player", replacement)

    profile = account_db.update_team(user_id, team_id, {"side": "opponent"})
    team = profile["savedTeams"][0]
    assert (team["name"], team["side"], team["entries"]) == ("Renamed", "opponent", replacement)

    # Only one team exists throughout: patches update in place.
    assert len(profile["savedTeams"]) == 1

    profile = account_db.rename_team(user_id, team_id, "  Final Name  ")
    assert profile["savedTeams"][0]["name"] == "Final Name"


def test_update_team_truncates_names_and_entries(db):
    user_id = _user()
    team_id = account_db.add_team(user_id, "Team", [], "player")["savedTeams"][0]["id"]
    entries = [{"id": f"e{i}", "pokemon": {"name": f"mon{i}"}} for i in range(8)]

    profile = account_db.update_team(user_id, team_id, {"name": "x" * 80, "entries": entries})
    team = profile["savedTeams"][0]
    assert team["name"] == "x" * 48
    assert [e["id"] for e in team["entries"]] == [f"e{i}" for i in range(6)]


def test_add_team_and_add_pokemon_fill_default_labels_when_blank(db):
    user_id = _user()

    pokemon_profile = account_db.add_pokemon(user_id, "   ", {"name": "snorlax"}, "opponent")
    assert pokemon_profile["savedPokemon"][0]["label"] == "snorlax"

    team_profile = account_db.add_team(user_id, "   ", _team_entries(), "opponent")
    assert team_profile["savedTeams"][0]["name"] == "opponent team (2)"


def test_deleting_records_is_scoped_and_persistent(db):
    user_id = _user()
    profile = account_db.add_pokemon(user_id, "One", SAMPLE_MON, "player")
    first = profile["savedPokemon"][0]["id"]
    profile = account_db.add_pokemon(user_id, "Two", SAMPLE_MON, "player")
    profile = account_db.add_team(user_id, "Team A", _team_entries(), "player")
    team_a = profile["savedTeams"][0]["id"]
    profile = account_db.add_team(user_id, "Team B", _team_entries(), "player")
    assert len(profile["savedPokemon"]) == 2 and len(profile["savedTeams"]) == 2

    profile = account_db.delete_pokemon(user_id, first)
    assert [p["label"] for p in profile["savedPokemon"]] == ["Two"]
    assert len(profile["savedTeams"]) == 2

    profile = account_db.delete_team(user_id, team_a)
    assert len(profile["savedTeams"]) == 1 and profile["savedTeams"][0]["id"] != team_a
    # Re-reading from disk matches the returned profile.
    assert account_db.get_profile(user_id) == profile


# ---------------------------------------------------------------------------
# Concurrency
# ---------------------------------------------------------------------------
def test_concurrent_registration_of_same_username_has_exactly_one_winner(db):
    workers = 6
    barrier = threading.Barrier(workers)

    def attempt(index):
        barrier.wait(timeout=10)
        # Same account spelled with different case/whitespace in every thread.
        spelling = ("ash", " ASH ", "Ash", "\tash", "  aSh  ", "ASH")[index]
        try:
            return account_db.register(spelling, f"password-{index}", f"Ash {index}")
        except account_db.AccountError as exc:
            return exc.code

    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(attempt, range(workers)))

    failures = [r for r in results if r == "USERNAME_EXISTS"]
    winners = [r for r in results if r not in {"USERNAME_EXISTS"}]
    assert len(failures) == workers - 1, results
    assert len(winners) == 1 and isinstance(winners[0], str) and len(winners[0]) == 36, results

    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1


def test_concurrent_mutations_are_serialised_without_lost_updates(db):
    user_id = _user()
    workers, per_worker = 6, 8

    def add_batch(worker):
        for i in range(per_worker):
            profile = account_db.add_pokemon(user_id, f"w{worker}-{i}", SAMPLE_MON, "player")
            # Every call returns a consistent snapshot capped at 100.
            assert len(profile["savedPokemon"]) <= 100
        return worker

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(add_batch, range(workers)))

    profile = account_db.get_profile(user_id)
    labels = {p["label"] for p in profile["savedPokemon"]}
    assert len(profile["savedPokemon"]) == workers * per_worker
    assert labels == {f"w{w}-{i}" for w in range(workers) for i in range(per_worker)}
    assert len({p["id"] for p in profile["savedPokemon"]}) == workers * per_worker


def test_concurrent_duplicate_team_from_same_source_creates_distinct_copies(db):
    user_id = _user()
    team_id = account_db.add_team(user_id, "Race", _team_entries(), "player")["savedTeams"][0]["id"]
    barrier = threading.Barrier(4)

    def duplicate(_):
        barrier.wait(timeout=10)
        return account_db.duplicate_team(user_id, team_id)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(duplicate, range(4)))

    profile = account_db.get_profile(user_id)
    assert len(profile["savedTeams"]) == 5
    assert len({t["id"] for t in profile["savedTeams"]}) == 5
    copies = [t for t in profile["savedTeams"] if t["id"] != team_id]
    assert all(t["name"] == "Race (Copy)" for t in copies)
    entry_ids = [e["id"] for t in copies for e in t["entries"]]
    assert len(entry_ids) == 8 and len(set(entry_ids)) == 8

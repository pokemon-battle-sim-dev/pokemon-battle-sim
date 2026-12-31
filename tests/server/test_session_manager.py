"""Unit tests for ``src.server.session_manager``.

These exercise the registry contract directly (no HTTP layer): identity of
returned sessions/locks, factory argument forwarding, unknown-id errors, and
the guarantee that ``delete_session`` waits for the battle's own lock.
"""

from __future__ import annotations

import asyncio
import uuid

import pytest

from helpers import default_opponent_team, default_player_team
from src.server.session_manager import BattleSessionManager, UnknownBattleError
from src.session import BattleSession, BattleSessionFactory


class _FakeSession:
    """Opaque stand-in for a BattleSession."""

    def __init__(self, player_team, opponent_team, mode, lang):
        self.player_team = player_team
        self.opponent_team = opponent_team
        self.mode = mode
        self.lang = lang


class _FakeFactory:
    def __init__(self, error: Exception | None = None):
        self.calls = []
        self.error = error

    def create(self, player_team, opponent_team, *, mode="normal", lang="en"):
        self.calls.append(
            {
                "player_team": player_team,
                "opponent_team": opponent_team,
                "mode": mode,
                "lang": lang,
            }
        )
        if self.error is not None:
            raise self.error
        return _FakeSession(player_team, opponent_team, mode, lang)


def _run(coro):
    return asyncio.run(coro)


def _manager():
    factory = _FakeFactory()
    return BattleSessionManager(factory), factory


# ---------------------------------------------------------------------------
# Construction / factory
# ---------------------------------------------------------------------------
def test_default_constructor_builds_a_real_factory():
    manager = BattleSessionManager()
    assert isinstance(manager.factory, BattleSessionFactory)
    assert manager.list_battle_ids() == []


def test_custom_factory_is_exposed_unchanged():
    factory = _FakeFactory()
    assert BattleSessionManager(factory).factory is factory


def test_create_session_uses_real_factory_and_returns_registered_battle():
    manager = BattleSessionManager()
    player, opponent = default_player_team(), default_opponent_team()

    battle_id = manager.create_session(player, opponent, mode="fast", lang="zh")

    assert manager.has_session(battle_id)
    session = manager.get_session(battle_id)
    assert isinstance(session, BattleSession)
    assert manager.list_battle_ids() == [battle_id]


def test_create_session_forwards_teams_mode_and_lang_to_factory():
    manager, factory = _manager()
    player, opponent = default_player_team(), default_opponent_team()

    battle_id = manager.create_session(player, opponent, mode="fast", lang="zh")

    assert factory.calls == [
        {
            "player_team": player,
            "opponent_team": opponent,
            "mode": "fast",
            "lang": "zh",
        }
    ]
    session = manager.get_session(battle_id)
    assert session.player_team is player
    assert session.opponent_team is opponent
    assert (session.mode, session.lang) == ("fast", "zh")


def test_create_session_defaults_to_normal_mode_and_english():
    manager, factory = _manager()

    manager.create_session([], [])

    assert factory.calls[0]["mode"] == "normal"
    assert factory.calls[0]["lang"] == "en"


def test_factory_failure_registers_nothing():
    manager = BattleSessionManager(_FakeFactory(error=RuntimeError("bad team")))

    with pytest.raises(RuntimeError, match="bad team"):
        manager.create_session([], [])

    assert manager.list_battle_ids() == []


# ---------------------------------------------------------------------------
# Identity / uniqueness
# ---------------------------------------------------------------------------
def test_each_created_session_gets_a_unique_uuid_and_distinct_lock():
    manager, _ = _manager()
    ids = [manager.create_session([], []) for _ in range(25)]

    assert len(set(ids)) == 25
    for battle_id in ids:
        # Canonical hyphenated UUID form; never derived from team content.
        assert str(uuid.UUID(battle_id)) == battle_id

    locks = [manager.get_lock(battle_id) for battle_id in ids]
    assert len({id(lock) for lock in locks}) == 25


def test_team_contents_do_not_influence_the_battle_id():
    manager, _ = _manager()
    player, opponent = default_player_team(), default_opponent_team()

    first = manager.create_session(player, opponent)
    second = manager.create_session(player, opponent)

    assert first != second
    # Both sessions are independently retrievable even with identical teams.
    assert manager.get_session(first) is not manager.get_session(second)


def test_list_battle_ids_preserves_creation_order_and_is_a_copy():
    manager, _ = _manager()
    first = manager.create_session([], [])
    second = manager.create_session([], [])
    third = manager.create_session([], [])

    listed = manager.list_battle_ids()
    assert listed == [first, second, third]

    listed.clear()
    listed.append("tampered")
    assert manager.list_battle_ids() == [first, second, third]


# ---------------------------------------------------------------------------
# Lookup / unknown ids
# ---------------------------------------------------------------------------
def test_get_session_and_get_lock_return_the_registered_objects():
    manager, _ = _manager()
    battle_id = manager.create_session([], [])

    assert manager.get_session(battle_id) is manager.get_session(battle_id)
    assert manager.get_lock(battle_id) is manager.get_lock(battle_id)
    assert isinstance(manager.get_lock(battle_id), asyncio.Lock)


@pytest.mark.parametrize("battle_id", ["", "missing", "not-a-uuid", "0" * 32])
def test_unknown_lookup_raises_unknown_battle_error_without_side_effects(battle_id):
    manager, _ = _manager()
    existing = manager.create_session([], [])

    for lookup in (manager.get_session, manager.get_lock):
        with pytest.raises(UnknownBattleError) as excinfo:
            lookup(battle_id)
        assert excinfo.value.battle_id == battle_id
        assert isinstance(excinfo.value, KeyError)
        assert excinfo.value.args == (battle_id,)

    assert manager.list_battle_ids() == [existing]


def test_has_session_distinguishes_registered_and_unknown_ids():
    manager, _ = _manager()
    battle_id = manager.create_session([], [])

    assert manager.has_session(battle_id) is True
    assert manager.has_session("missing") is False
    assert manager.has_session("") is False
    assert manager.has_session(battle_id.upper()) is False


# ---------------------------------------------------------------------------
# Deletion
# ---------------------------------------------------------------------------
def test_delete_session_removes_session_and_lock():
    manager, _ = _manager()
    battle_id = manager.create_session([], [])
    lock = manager.get_lock(battle_id)

    _run(manager.delete_session(battle_id))

    assert manager.has_session(battle_id) is False
    assert manager.list_battle_ids() == []
    with pytest.raises(UnknownBattleError):
        manager.get_session(battle_id)
    with pytest.raises(UnknownBattleError):
        manager.get_lock(battle_id)
    # The lock object handed out earlier was removed from the registry.
    assert not lock.locked()


def test_delete_unknown_session_raises_unknown_battle_error():
    manager, _ = _manager()
    existing = manager.create_session([], [])

    with pytest.raises(UnknownBattleError) as excinfo:
        _run(manager.delete_session("ghost"))

    assert excinfo.value.battle_id == "ghost"
    assert manager.list_battle_ids() == [existing]


def test_deleting_twice_raises_unknown_battle_error_the_second_time():
    manager, _ = _manager()
    battle_id = manager.create_session([], [])

    _run(manager.delete_session(battle_id))

    with pytest.raises(UnknownBattleError):
        _run(manager.delete_session(battle_id))


def test_delete_only_removes_the_targeted_battle():
    manager, _ = _manager()
    keep = manager.create_session([], [])
    drop = manager.create_session([], [])
    keep_session, keep_lock = manager.get_session(keep), manager.get_lock(keep)

    _run(manager.delete_session(drop))

    assert manager.list_battle_ids() == [keep]
    assert manager.has_session(keep)
    assert manager.get_session(keep) is keep_session
    assert manager.get_lock(keep) is keep_lock
    with pytest.raises(UnknownBattleError):
        manager.get_session(drop)


def test_locks_are_independent_between_battles():
    async def scenario():
        manager, _ = _manager()
        first = manager.create_session([], [])
        second = manager.create_session([], [])

        async with manager.get_lock(first):
            assert manager.get_lock(first).locked()
            # A different battle's lock is unaffected by the held lock.
            assert not manager.get_lock(second).locked()
            async with manager.get_lock(second):
                assert manager.get_lock(second).locked()

    _run(scenario())


def test_delete_session_waits_for_an_in_flight_lock_holder():
    async def scenario():
        manager, _ = _manager()
        battle_id = manager.create_session([], [])
        lock = manager.get_lock(battle_id)

        await lock.acquire()
        delete_task = asyncio.create_task(manager.delete_session(battle_id))
        # Give the delete task every chance to run while the lock is held.
        for _ in range(5):
            await asyncio.sleep(0)

        assert not delete_task.done()
        assert manager.has_session(battle_id) is True
        assert manager.get_lock(battle_id) is lock

        lock.release()
        await asyncio.wait_for(delete_task, timeout=1.0)

        assert manager.has_session(battle_id) is False
        assert manager.list_battle_ids() == []
        with pytest.raises(UnknownBattleError):
            manager.get_lock(battle_id)

    _run(scenario())


def test_concurrent_creations_never_collide_or_overwrite():
    async def scenario():
        manager, _ = _manager()

        async def create_many():
            return [manager.create_session([], []) for _ in range(20)]

        batches = await asyncio.gather(create_many(), create_many())
        ids = [battle_id for batch in batches for battle_id in batch]

        assert len(ids) == 40
        assert len(set(ids)) == 40
        assert set(manager.list_battle_ids()) == set(ids)
        sessions = {id(manager.get_session(battle_id)) for battle_id in ids}
        locks = {id(manager.get_lock(battle_id)) for battle_id in ids}
        assert len(sessions) == 40
        assert len(locks) == 40

    _run(scenario())


def test_sessions_are_not_shared_between_manager_instances():
    first, _ = _manager()
    second, _ = _manager()
    battle_id = first.create_session([], [])

    assert first.has_session(battle_id)
    assert not second.has_session(battle_id)
    with pytest.raises(UnknownBattleError):
        second.get_session(battle_id)


def test_ai_session_cap_prunes_oldest_idle_sessions():
    manager = BattleSessionManager(_FakeFactory(), max_ai_sessions=16, idle_ttl_seconds=60.0)
    ids = [manager.create_session([], []) for _ in range(20)]
    assert len(manager.list_battle_ids()) == 16
    assert ids[0] not in manager.list_battle_ids()
    assert ids[-1] in manager.list_battle_ids()

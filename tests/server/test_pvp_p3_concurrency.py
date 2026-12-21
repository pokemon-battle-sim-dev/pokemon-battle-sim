"""PvP Phase 3: two-client concurrency and disconnect/rejoin verification.

Unlike ``test_pvp_api.py`` (single ``TestClient``, sequential requests), every
test here drives the real FastAPI app through **two independent async HTTP
clients** over ``httpx.ASGITransport`` running on the same event loop, so the
host's and guest's requests genuinely interleave at the server's ``await``
points. That is what exercises:

* two seats submitting in the same round (``owed_sides`` / ``available_actions``
  gating, exactly-once round resolution, no double damage / PP application);
* one seat double-submitting concurrently (exactly one action may be parked);
* a full battle played concurrently by both seats ending with an identical
  event stream and identical ``/result`` summary on both seats;
* one client dropping mid-battle (its pending action stays parked, the other
  seat sees an intact state and cannot force the round), then rejoining via the
  invite code from a fresh app instance (persisted SQLite session).

All assertions are invariant-based (never dependent on a particular damage
roll), so the tests are deterministic across RNG seeds.
"""

from __future__ import annotations

import asyncio
import contextlib
from typing import Awaitable, Callable, Dict, List, Optional, Tuple

import httpx
import pytest

from helpers import make_move, make_pokemon, team_to_json
from src.server.auth import decode_token

PVP_PREFIX = "/api/v1"
# Fields a seat's own view may legitimately differ in: they are derived from
# the requesting seat's identity, not from the canonical battle state.
SEAT_DERIVED_FIELDS = {"available_actions", "needs_switch"}
ALL_FALSE = {"move": False, "switch": False, "needs_switch": False, "finished": False}
ALL_TRUE = {"move": True, "switch": True, "needs_switch": False, "finished": False}
FORCED_SWITCH = {"move": False, "switch": True, "needs_switch": True, "finished": False}


# ---------------------------------------------------------------------------
# Fixtures / builders
# ---------------------------------------------------------------------------
@pytest.fixture()
def pvp_env(monkeypatch, tmp_path):
    """Isolate both SQLite stores per test so persistence never leaks."""
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    monkeypatch.setenv("PVP_DB_PATH", str(tmp_path / "pvp.db"))
    return tmp_path


def _make_team(prefix: str, *, hp: int = 500, speed: int = 100, power: int = 40, pp: int = 20) -> List[dict]:
    """Two fainting-capable Pokémon with distinct moves (tackle / scratch)."""
    moves = [make_move("tackle", power=power, pp=pp), make_move("scratch", power=power, pp=pp)]
    return team_to_json([
        {"id": f"{prefix}1", "pokemon": make_pokemon(f"{prefix}lead", hp=hp, speed=speed, moves=moves)},
        {"id": f"{prefix}2", "pokemon": make_pokemon(f"{prefix}reserve", hp=hp, speed=speed, moves=moves)},
    ])


@contextlib.asynccontextmanager
async def _app_clients():
    """Fresh app (fresh in-memory manager) over the same SQLite env vars."""
    from src.server.app import create_app

    app = create_app()
    transport = httpx.ASGITransport(app=app)
    try:
        yield app, transport
    finally:
        await transport.aclose()


async def _new_client(transport: httpx.AsyncBaseTransport) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=transport, base_url="http://pvp.test")


async def _register(client: httpx.AsyncClient, username: str) -> Tuple[str, dict]:
    resp = await client.post(
        f"{PVP_PREFIX}/auth/register",
        json={"username": username, "password": "pikachu123", "displayName": username.title()},
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["token"]
    return decode_token(token), {"Authorization": f"Bearer {token}"}


async def _start_battle(host: httpx.AsyncClient, guest: httpx.AsyncClient, host_team: List[dict], guest_team: List[dict]) -> dict:
    """Create an invite lobby as host, join it as guest; return the active lobby."""
    created = await host.post(f"{PVP_PREFIX}/pvp/lobbies", json={"team": host_team})
    assert created.status_code == 201, created.text
    lobby = created.json()
    joined = await guest.post(f"{PVP_PREFIX}/pvp/lobbies/{lobby['code']}/join", json={"team": guest_team})
    assert joined.status_code == 200, joined.text
    active = joined.json()
    assert active["status"] == "active" and active["battle_id"]
    return active


async def _state(client: httpx.AsyncClient, battle_id: str) -> dict:
    resp = await client.get(f"{PVP_PREFIX}/battles/{battle_id}")
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _events(client: httpx.AsyncClient, battle_id: str, after_sequence: Optional[int] = None) -> dict:
    params = {} if after_sequence is None else {"after_sequence": after_sequence}
    resp = await client.get(f"{PVP_PREFIX}/battles/{battle_id}/events", params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _result(client: httpx.AsyncClient, battle_id: str) -> dict:
    resp = await client.get(f"{PVP_PREFIX}/battles/{battle_id}/result")
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _simultaneous(*calls: Callable[[], Awaitable[httpx.Response]]) -> List[httpx.Response]:
    """Fire all request coroutines at the same instant, racing at every await."""
    gate = asyncio.Event()

    async def _run(call: Callable[[], Awaitable[httpx.Response]]) -> httpx.Response:
        await gate.wait()
        return await call()

    tasks = [asyncio.create_task(_run(call)) for call in calls]
    await asyncio.sleep(0)  # let every task reach the gate
    gate.set()
    return await asyncio.gather(*tasks)


def _canonical(state: dict) -> Dict[str, object]:
    """The seat-independent part of a battle-state DTO."""
    return {k: v for k, v in state.items() if k not in SEAT_DERIVED_FIELDS}


def _sequences(events: List[dict]) -> List[int]:
    return [e["sequence"] for e in events]


# ---------------------------------------------------------------------------
# (2) Both seats submit a move in the same round
# ---------------------------------------------------------------------------
def test_simultaneous_moves_resolve_exactly_once_per_round(pvp_env):
    """Two async clients racing a move every round: one resolution, no corruption."""
    from src.server import pvp_db

    async def scenario() -> None:
        async with _app_clients() as (app, transport):
            host = await _new_client(transport)
            guest = await _new_client(transport)
            try:
                host_id, host_auth = await _register(host, "ash")
                guest_id, guest_auth = await _register(guest, "misty")
                host.headers.update(host_auth)
                guest.headers.update(guest_auth)
                active = await _start_battle(
                    host, guest,
                    # Host is faster so move order is stable; damage stays small
                    # enough (power 40, HP 500) that nobody faints within 4 rounds.
                    _make_team("a", speed=200, power=40, hp=500),
                    _make_team("b", speed=100, power=40, hp=500),
                )
                bid = active["battle_id"]
                assert app.state.manager.get_participants(bid) == {"player": host_id, "opponent": guest_id}

                full_events: List[dict] = []
                expected_pp = {"player": [20, 20], "opponent": [20, 20]}  # cumulative PP per move
                for round_index in range(4):
                    before_h = await _state(host, bid)
                    before_g = await _state(guest, bid)
                    assert _canonical(before_h) == _canonical(before_g)
                    assert before_h["turn_count"] == round_index + 1
                    assert before_h["status"] == "waiting_for_action"
                    assert before_h["owed_sides"] == ["player", "opponent"]
                    assert before_h["pending_sides"] == []
                    assert before_h["available_actions"] == ALL_TRUE
                    assert before_g["available_actions"] == ALL_TRUE

                    host_move = round_index % 2  # alternate which move the host picks
                    guest_move = (round_index + 1) % 2
                    host_req = lambda hm=host_move: host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": hm})  # noqa: E731
                    guest_req = lambda gm=guest_move: guest.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": gm})  # noqa: E731
                    host_resp, guest_resp = await _simultaneous(host_req, guest_req)

                    assert host_resp.status_code == 200, host_resp.text
                    assert guest_resp.status_code == 200, guest_resp.text
                    bodies = {"player": host_resp.json(), "opponent": guest_resp.json()}
                    resolving = [side for side, body in bodies.items() if body["events"]]
                    parked = [side for side, body in bodies.items() if not body["events"]]
                    # Exactly one seat's request completed the round; the other
                    # only parked its action (empty logs, no winner, same turn).
                    assert len(resolving) == 1 and len(parked) == 1, bodies
                    parked_body = bodies[parked[0]]
                    assert parked_body["logs"] == [] and parked_body["winner"] is None
                    assert parked_body["status"] == "waiting_for_action"
                    resolved_body = bodies[resolving[0]]
                    assert resolved_body["turn"] == round_index + 1
                    assert resolved_body["winner"] is None
                    assert resolved_body["status"] == "waiting_for_action"

                    # Event stream continuity: the resolving response carries
                    # exactly the events after the previous cursor, contiguous.
                    resolved_events = resolved_body["events"]
                    prior_count = len(full_events)
                    assert _sequences(resolved_events) == list(range(prior_count, prior_count + len(resolved_events)))
                    full_events.extend(resolved_events)
                    assert [e["type"] for e in resolved_events].count("move_start") == 2
                    assert [e["type"] for e in resolved_events].count("damage") == 2
                    actors = [e["actor"] for e in resolved_events if e["type"] == "move_start"]
                    assert sorted(actors) == ["opponent", "player"]
                    assert actors[0] == "player"  # faster host acts first

                    after_h = await _state(host, bid)
                    after_g = await _state(guest, bid)
                    assert _canonical(after_h) == _canonical(after_g)
                    assert after_h["turn_count"] == round_index + 2
                    assert after_h["pending_sides"] == [] and after_h["owed_sides"] == ["player", "opponent"]
                    assert after_h["available_actions"] == ALL_TRUE and after_g["available_actions"] == ALL_TRUE
                    assert after_h["status"] == "waiting_for_action"

                    # No double application: each side's active Pokémon lost HP
                    # exactly equal to the single damage event aimed at it.
                    dmg_to_player = sum(e["amount"] for e in resolved_events if e["type"] == "damage" and e["target"] == "player")
                    dmg_to_opponent = sum(e["amount"] for e in resolved_events if e["type"] == "damage" and e["target"] == "opponent")
                    assert dmg_to_player > 0 and dmg_to_opponent > 0
                    assert after_h["player_active"]["current_hp"] == before_h["player_active"]["current_hp"] - dmg_to_player
                    assert after_h["opponent_active"]["current_hp"] == before_h["opponent_active"]["current_hp"] - dmg_to_opponent

                    # PP was spent exactly once per seat on the move that seat
                    # chose this round; every other move keeps its prior PP.
                    expected_pp["player"][host_move] -= 1
                    expected_pp["opponent"][guest_move] -= 1
                    for side, state_view in (("player", after_h), ("opponent", after_g)):
                        active_mon = state_view[f"{side}_active"]
                        assert [m["current_pp"] for m in active_mon["moves"]] == expected_pp[side]
                        assert active_mon["name"] == f"{'a' if side == 'player' else 'b'}lead"

                    # Incremental polling from either seat returns only the new
                    # events and an identical cursor.
                    cursor = prior_count - 1  # -1 means "no cursor yet" -> full log
                    after = cursor if cursor >= 0 else None
                    delta_h = await _events(host, bid, after_sequence=after)
                    delta_g = await _events(guest, bid, after_sequence=after)
                    assert delta_h == delta_g
                    assert delta_h["events"] == resolved_events
                    assert delta_h["latest_sequence"] == len(full_events) - 1

                # Full event log is identical for both seats and contiguous.
                events_h = await _events(host, bid)
                events_g = await _events(guest, bid)
                assert events_h == events_g
                assert events_h["events"] == full_events
                assert _sequences(events_h["events"]) == list(range(len(full_events)))
                assert events_h["latest_sequence"] == len(full_events) - 1

                # The persisted SQLite session mirrors the live one (turn 5, no
                # leftover parked actions, same event cursor).
                row = pvp_db.load_battle(bid)
                assert row is not None
                saved = row["session_state"]
                assert saved["pvp"] is True
                assert saved["state"]["turn_count"] == 5
                assert saved["pvp_pending_actions"] == {}
                assert saved["event_sequence"] == len(full_events)
                assert saved["events"] == full_events
            finally:
                await host.aclose()
                await guest.aclose()

    asyncio.run(scenario())


def test_same_seat_double_submit_under_concurrency_parks_once(pvp_env):
    """Two simultaneous moves from one seat: one parks, one gets 409, round still needs the other seat."""
    async def scenario() -> None:
        async with _app_clients() as (_, transport):
            host = await _new_client(transport)
            guest = await _new_client(transport)
            try:
                _, host_auth = await _register(host, "ash")
                _, guest_auth = await _register(guest, "misty")
                host.headers.update(host_auth)
                guest.headers.update(guest_auth)
                active = await _start_battle(
                    host, guest,
                    _make_team("a", speed=200, power=40, hp=500),
                    _make_team("b", speed=100, power=40, hp=500),
                )
                bid = active["battle_id"]

                r1, r2 = await _simultaneous(
                    lambda: host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0}),
                    lambda: host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0}),
                )
                codes = sorted([r1.status_code, r2.status_code])
                assert codes == [200, 409], (r1.text, r2.text)
                loser = r1 if r1.status_code == 409 else r2
                winner = r2 if r1.status_code == 409 else r1
                assert loser.json()["detail"]["code"] == "NOT_YOUR_TURN"
                assert winner.json()["events"] == []  # parked, not resolved
                assert winner.json()["turn"] == 1 and winner.json()["status"] == "waiting_for_action"

                # Only one host action is parked; nothing executed, no AI reply.
                mid_h = await _state(host, bid)
                mid_g = await _state(guest, bid)
                assert _canonical(mid_h) == _canonical(mid_g)
                assert mid_h["turn_count"] == 1
                assert mid_h["pending_sides"] == ["player"] and mid_h["owed_sides"] == ["opponent"]
                assert mid_h["available_actions"] == ALL_FALSE
                assert mid_g["available_actions"] == ALL_TRUE
                assert mid_h["player_active"]["moves"][0]["current_pp"] == 20  # not spent until resolution
                assert mid_h["player_active"]["current_hp"] == 500 and mid_h["opponent_active"]["current_hp"] == 500
                assert (await _events(host, bid))["events"] == []

                # A third host submission is rejected; only the guest can move on.
                third = await host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0})
                assert third.status_code == 409 and third.json()["detail"]["code"] == "NOT_YOUR_TURN"

                resolved = await guest.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0})
                assert resolved.status_code == 200, resolved.text
                body = resolved.json()
                assert body["status"] == "waiting_for_action" and body["turn"] == 1
                assert [e["type"] for e in body["events"]].count("move_start") == 2
                assert [e["type"] for e in body["events"]].count("damage") == 2

                # The parked host move executed exactly once: 1 PP spent, single
                # damage event from the host, turn advanced by exactly one.
                after_h = await _state(host, bid)
                after_g = await _state(guest, bid)
                assert _canonical(after_h) == _canonical(after_g)
                assert after_h["turn_count"] == 2
                assert after_h["pending_sides"] == [] and after_h["owed_sides"] == ["player", "opponent"]
                assert after_h["available_actions"] == ALL_TRUE
                assert after_h["player_active"]["moves"][0]["current_pp"] == 19
                assert after_h["player_active"]["moves"][1]["current_pp"] == 20
                assert [e["actor"] for e in body["events"] if e["type"] == "damage"] == ["player", "opponent"]
                assert len((await _events(host, bid))["events"]) == len(body["events"])
            finally:
                await host.aclose()
                await guest.aclose()

    asyncio.run(scenario())


# ---------------------------------------------------------------------------
# (1) Full battle: identical stream + summary on both seats
# ---------------------------------------------------------------------------
def test_full_concurrent_battle_identical_stream_and_summary_on_both_seats(pvp_env):
    """Both seats race through an entire battle (incl. forced switches); streams and summary match."""
    from src.server import pvp_db

    async def scenario() -> None:
        collected: List[dict] = []
        resolution_count = 0
        async with _app_clients() as (_, transport):
            host = await _new_client(transport)
            guest = await _new_client(transport)
            try:
                _, host_auth = await _register(host, "ash")
                _, guest_auth = await _register(guest, "misty")
                host.headers.update(host_auth)
                guest.headers.update(guest_auth)
                # Strong moves + moderate bulk so the battle ends quickly but
                # still involves knockouts and therefore forced-substitute turns.
                active = await _start_battle(
                    host, guest,
                    _make_team("a", hp=500, speed=150, power=160, pp=20),
                    _make_team("b", hp=500, speed=110, power=160, pp=20),
                )
                bid = active["battle_id"]
                clients = {"player": host, "opponent": guest}
                saw_forced_switch = False

                for _ in range(80):
                    st_h = await _state(host, bid)
                    st_g = await _state(guest, bid)
                    assert _canonical(st_h) == _canonical(st_g), "seats disagree mid-battle"
                    if st_h["status"] == "finished":
                        break
                    if st_h["status"] == "waiting_for_switch":
                        saw_forced_switch = True
                        owed = st_h["owed_sides"]
                        assert len(owed) == 1, st_h
                        assert st_h["pending_sides"] == []
                        seat = owed[0]
                        other = "opponent" if seat == "player" else "player"
                        # Only the fainted seat may act; the other seat owes nothing.
                        view_of = {"player": st_h, "opponent": st_g}
                        assert view_of[seat]["available_actions"] == FORCED_SWITCH
                        assert view_of[seat]["needs_switch"] is True
                        assert view_of[other]["available_actions"] == ALL_FALSE
                        assert view_of[other]["needs_switch"] is False
                        refused = await clients[other].post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0})
                        # The other seat owes nothing, so it is "not your turn"
                        # rather than "switch required" (which only the owed seat gets).
                        assert refused.status_code == 409 and refused.json()["detail"]["code"] == "NOT_YOUR_TURN"
                        refused_other = await clients[other].post(f"{PVP_PREFIX}/battles/{bid}/switch", json={"target_index": 0})
                        assert refused_other.status_code == 409
                        assert refused_other.json()["detail"]["code"] in ("NOT_YOUR_TURN", "INVALID_SWITCH")
                        team = st_h[f"{seat}_team"]
                        active_idx = st_h[f"{seat}_idx"]
                        target = next(i for i, mon in enumerate(team) if i != active_idx and mon["current_hp"] > 0)
                        resp = await clients[seat].post(f"{PVP_PREFIX}/battles/{bid}/switch", json={"target_index": target})
                        assert resp.status_code == 200, resp.text
                        body = resp.json()
                        events = body["events"]
                        assert events, "forced switch must emit switch-in events"
                        assert _sequences(events) == list(range(len(collected), len(collected) + len(events)))
                        assert any(e["type"] == "switch_in" and e["actor"] == seat for e in events), events
                        assert body["needs_switch"] is False  # single forced switch per round in this setup
                        collected.extend(events)
                        after = await _state(host, bid)
                        assert after[f"{seat}_idx"] == target
                        assert after["status"] in ("waiting_for_action", "finished")
                        assert after["pending_sides"] == []
                        continue

                    assert st_h["status"] == "waiting_for_action", st_h["status"]
                    assert st_h["pending_sides"] == [] and st_h["owed_sides"] == ["player", "opponent"]
                    assert st_h["available_actions"] == ALL_TRUE and st_g["available_actions"] == ALL_TRUE
                    turn = st_h["turn_count"]
                    host_resp, guest_resp = await _simultaneous(
                        lambda: host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0}),
                        lambda: guest.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0}),
                    )
                    assert host_resp.status_code == 200, host_resp.text
                    assert guest_resp.status_code == 200, guest_resp.text
                    bodies = {"player": host_resp.json(), "opponent": guest_resp.json()}
                    resolving = [side for side, b in bodies.items() if b["events"]]
                    assert len(resolving) == 1, bodies
                    resolution_count += 1
                    body = bodies[resolving[0]]
                    assert body["turn"] == turn
                    events = body["events"]
                    assert _sequences(events) == list(range(len(collected), len(collected) + len(events)))
                    collected.extend(events)

                    # The TurnResult's needs_switch flag is the canonical-player
                    # (host) flag; the next state poll carries the seat-specific
                    # available_actions, and both must line up for each seat.
                    next_h = await _state(host, bid)
                    next_g = await _state(guest, bid)
                    assert _canonical(next_h) == _canonical(next_g)
                    if next_h["status"] == "waiting_for_switch":
                        owed = next_h["owed_sides"]
                        assert owed in (["player"], ["opponent"])
                        assert body["needs_switch"] is ("player" in owed)
                        view_of = {"player": next_h, "opponent": next_g}
                        assert view_of[owed[0]]["available_actions"] == FORCED_SWITCH
                        assert view_of["opponent" if owed[0] == "player" else "player"]["available_actions"] == ALL_FALSE
                    elif next_h["status"] == "waiting_for_action":
                        assert body["needs_switch"] is False
                        assert body["status"] == "waiting_for_action"
                        assert next_h["turn_count"] == turn + 1
                        assert next_h["pending_sides"] == [] and next_h["available_actions"] == ALL_TRUE
                    else:
                        assert next_h["status"] == "finished"
                        assert body["needs_switch"] is False
                else:  # pragma: no cover - guard against a stuck state machine
                    raise AssertionError("battle did not finish within 80 iterations")

                assert saw_forced_switch, "test setup should produce at least one knockout"

                final_h = await _state(host, bid)
                final_g = await _state(guest, bid)
                assert final_h["status"] == "finished" and final_g["status"] == "finished"
                assert final_h["winner"] in ("player", "opponent", "draw")
                assert _canonical(final_h) == _canonical(final_g)
                for view in (final_h, final_g):
                    assert view["available_actions"] == {"move": False, "switch": False, "needs_switch": False, "finished": True}
                    assert view["owed_sides"] == [] and view["pending_sides"] == []
                    assert view["needs_switch"] is False

                # Both seats poll the identical full event stream; the
                # concurrent responses are exactly that stream in order.
                events_h = await _events(host, bid)
                events_g = await _events(guest, bid)
                assert events_h == events_g
                assert events_h["events"] == collected
                assert _sequences(collected) == list(range(len(collected)))
                assert events_h["latest_sequence"] == len(collected) - 1

                # "Summary lands on both": /result is identical for both seats
                # and consistent with the final state and the event stream.
                result_h = await _result(host, bid)
                result_g = await _result(guest, bid)
                assert result_h == result_g
                assert result_h["battle_id"] == bid
                assert result_h["finished"] is True
                assert result_h["winner"] == final_h["winner"]
                assert result_h["turn_count"] == final_h["turn_count"] == resolution_count
                if result_h["winner"] == "player":
                    assert result_h["opponent_alive"] == 0 and result_h["player_alive"] > 0
                elif result_h["winner"] == "opponent":
                    assert result_h["player_alive"] == 0 and result_h["opponent_alive"] > 0
                alive_host = sum(1 for mon in final_h["player_team"] if mon["current_hp"] > 0)
                alive_guest = sum(1 for mon in final_h["opponent_team"] if mon["current_hp"] > 0)
                assert result_h["player_alive"] == alive_host
                assert result_h["opponent_alive"] == alive_guest

                # No further action is accepted after the battle ended.
                late = await host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0})
                assert late.status_code == 409 and late.json()["detail"]["code"] in ("BATTLE_FINISHED", "INVALID_STATE")
                late_switch = await guest.post(f"{PVP_PREFIX}/battles/{bid}/switch", json={"target_index": 0})
                assert late_switch.status_code == 409

                # Persistence mirrors the finished session.
                row = pvp_db.load_battle(bid)
                assert row is not None and row["session_state"]["status"] == "finished"
                assert row["session_state"]["event_sequence"] == len(collected)
                assert row["session_state"]["pvp_pending_actions"] == {}
                assert row["session_state"]["state"]["winner"] == result_h["winner"]
            finally:
                await host.aclose()
                await guest.aclose()

    asyncio.run(scenario())


# ---------------------------------------------------------------------------
# (3) Disconnect / rejoin via invite code + persisted SQLite session
# ---------------------------------------------------------------------------
def test_disconnect_mid_battle_other_seat_intact_and_leaver_rejoins(pvp_env):
    """Guest drops mid-battle; the parked round survives a restart and guest rejoins via the invite code."""
    from src.server import pvp_db

    async def scenario() -> None:
        async with _app_clients() as (app, transport):
            host = await _new_client(transport)
            guest = await _new_client(transport)
            try:
                host_id, host_auth = await _register(host, "ash")
                guest_id, guest_auth = await _register(guest, "misty")
                host.headers.update(host_auth)
                guest.headers.update(guest_auth)
                active = await _start_battle(
                    host, guest,
                    _make_team("a", speed=200, power=40, hp=500),
                    _make_team("b", speed=100, power=40, hp=500),
                )
                code, bid = active["code"], active["battle_id"]
                assert app.state.manager.get_participants(bid) == {"player": host_id, "opponent": guest_id}

                # Two complete rounds played concurrently before the drop.
                for round_index in range(2):
                    r1, r2 = await _simultaneous(
                        lambda: host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0}),
                        lambda: guest.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0}),
                    )
                    assert r1.status_code == 200 and r2.status_code == 200, (r1.text, r2.text)
                    assert (await _state(host, bid))["turn_count"] == round_index + 2

                checkpoint = await _state(host, bid)
                assert checkpoint["turn_count"] == 3 and checkpoint["player_idx"] == 0 and checkpoint["opponent_idx"] == 0
                events_before_drop = (await _events(host, bid))["events"]
                assert len(events_before_drop) > 0

                # --- Guest's client drops: its session is closed mid-battle. ---
                await guest.aclose()

                # Host acts alone: its action is only parked, nothing executes
                # and the opponent's Pokémon is untouched.
                parked = await host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 1})
                assert parked.status_code == 200, parked.text
                parked_body = parked.json()
                assert parked_body["events"] == [] and parked_body["logs"] == []
                assert parked_body["turn"] == 3 and parked_body["status"] == "waiting_for_action"
                stranded = await _state(host, bid)
                assert stranded["turn_count"] == 3
                assert stranded["pending_sides"] == ["player"] and stranded["owed_sides"] == ["opponent"]
                assert stranded["available_actions"] == ALL_FALSE
                assert stranded["player_active"]["current_hp"] == checkpoint["player_active"]["current_hp"]
                assert stranded["opponent_active"]["current_hp"] == checkpoint["opponent_active"]["current_hp"]
                assert stranded["player_active"]["moves"][1]["current_pp"] == checkpoint["player_active"]["moves"][1]["current_pp"]
                assert stranded["battle_type"] == "pvp" and stranded["status"] == "waiting_for_action"
                again = await host.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0})
                assert again.status_code == 409 and again.json()["detail"]["code"] == "NOT_YOUR_TURN"
                assert (await _events(host, bid))["events"] == events_before_drop  # no progress, no AI takeover
                assert (await _state(host, bid))["turn_count"] == 3

                # Persisted SQLite session already holds the parked action.
                row = pvp_db.load_battle(bid)
                assert row is not None
                assert row["host_user_id"] == host_id and row["guest_user_id"] == guest_id
                saved = row["session_state"]
                assert saved["pvp"] is True and saved["state"]["turn_count"] == 3
                assert saved["pvp_pending_actions"] == {"player": {"type": "move", "move_index": 1}}
                assert saved["status"] == "waiting_for_action"
                assert saved["events"] == events_before_drop
                lobby_row = pvp_db.get_lobby(code)
                assert lobby_row["battle_id"] == bid and lobby_row["status"] == "active"
            finally:
                with contextlib.suppress(Exception):
                    await host.aclose()

        # --- Simulate a server restart: brand-new app/manager over the same DBs. ---
        async with _app_clients() as (app2, transport2):
            assert app2.state.manager.list_battle_ids() == []  # lazy hydration
            host2 = await _new_client(transport2)
            guest2 = await _new_client(transport2)
            outsider = await _new_client(transport2)
            try:
                host2.headers.update(host_auth)
                guest2.headers.update(guest_auth)
                _, outsider_auth = await _register(outsider, "brock")
                outsider.headers.update(outsider_auth)

                # Leaver rejoins from the invite code: lobby still active + battle id.
                lobby_resp = await guest2.get(f"{PVP_PREFIX}/pvp/lobbies/{code}")
                assert lobby_resp.status_code == 200, lobby_resp.text
                lobby = lobby_resp.json()
                assert lobby["status"] == "active" and lobby["battle_id"] == bid
                assert lobby["guest_user_id"] == guest_id and lobby["host_user_id"] == host_id
                # Case-insensitive code also works for rejoin.
                lower = await guest2.get(f"{PVP_PREFIX}/pvp/lobbies/{code.lower()}")
                assert lower.status_code == 200 and lower.json()["battle_id"] == bid

                # Seat ownership is restored: an outsider holding the same
                # invite code cannot read, join or act on the battle.
                assert (await outsider.get(f"{PVP_PREFIX}/pvp/lobbies/{code}")).status_code == 403
                hijack = await outsider.post(f"{PVP_PREFIX}/pvp/lobbies/{code}/join", json={"team": _make_team("z")})
                assert hijack.status_code == 409 and hijack.json()["detail"]["code"] == "LOBBY_FULL"
                assert (await outsider.get(f"{PVP_PREFIX}/battles/{bid}")).status_code == 403
                assert (await outsider.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0})).status_code == 403
                assert (await guest2.get(f"{PVP_PREFIX}/battles/{bid}")).status_code == 200  # guest still owns the seat

                # Restored seat views: guest is owed a move, host is still parked.
                restored_g = await _state(guest2, bid)
                restored_h = await _state(host2, bid)
                assert _canonical(restored_g) == _canonical(restored_h)
                assert restored_g["battle_type"] == "pvp"
                assert restored_g["turn_count"] == 3
                assert restored_g["pending_sides"] == ["player"] and restored_g["owed_sides"] == ["opponent"]
                assert restored_g["available_actions"] == ALL_TRUE
                assert restored_h["available_actions"] == ALL_FALSE
                assert restored_h["player_active"]["current_hp"] == checkpoint["player_active"]["current_hp"]
                assert restored_h["opponent_active"]["current_hp"] == checkpoint["opponent_active"]["current_hp"]

                # Guest resumes: its move completes the parked round once.
                resumed = await guest2.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0})
                assert resumed.status_code == 200, resumed.text
                resumed_body = resumed.json()
                assert resumed_body["turn"] == 3 and resumed_body["status"] == "waiting_for_action"
                resumed_events = resumed_body["events"]
                assert [e["actor"] for e in resumed_events if e["type"] == "move_start"] == ["player", "opponent"]
                # Host's parked action was move_index 1 ("scratch"), executed now.
                host_moves_used = [e["move"] for e in resumed_events if e["type"] == "move_start" and e["actor"] == "player"]
                assert host_moves_used == ["scratch"], host_moves_used

                after_h = await _state(host2, bid)
                after_g = await _state(guest2, bid)
                assert _canonical(after_h) == _canonical(after_g)
                assert after_h["turn_count"] == 4
                assert after_h["pending_sides"] == [] and after_h["owed_sides"] == ["player", "opponent"]
                assert after_h["available_actions"] == ALL_TRUE and after_g["available_actions"] == ALL_TRUE
                # Exactly one PP spent per side this round, on the right move.
                assert after_h["player_active"]["moves"][0]["current_pp"] == checkpoint["player_active"]["moves"][0]["current_pp"]
                assert after_h["player_active"]["moves"][1]["current_pp"] == checkpoint["player_active"]["moves"][1]["current_pp"] - 1
                assert after_h["opponent_active"]["moves"][0]["current_pp"] == checkpoint["opponent_active"]["moves"][0]["current_pp"] - 1
                assert after_h["opponent_active"]["moves"][1]["current_pp"] == checkpoint["opponent_active"]["moves"][1]["current_pp"]

                # Both seats see the same complete stream and can keep playing.
                all_h = await _events(host2, bid)
                all_g = await _events(guest2, bid)
                assert all_h == all_g
                assert _sequences(all_h["events"]) == list(range(len(all_h["events"])))
                assert all_h["events"][-len(resumed_events):] == resumed_events
                assert len(all_h["events"]) > len(resumed_events)

                # Seat symmetry after rejoin: guest parks first, host completes.
                guest_parks = await guest2.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 1})
                assert guest_parks.status_code == 200 and guest_parks.json()["events"] == []
                sym_h = await _state(host2, bid)
                sym_g = await _state(guest2, bid)
                assert sym_h["pending_sides"] == ["opponent"] and sym_h["owed_sides"] == ["player"]
                assert sym_h["available_actions"] == ALL_TRUE and sym_g["available_actions"] == ALL_FALSE
                completed = await host2.post(f"{PVP_PREFIX}/battles/{bid}/moves", json={"move_index": 0})
                assert completed.status_code == 200 and completed.json()["events"]
                final_h = await _state(host2, bid)
                final_g = await _state(guest2, bid)
                assert _canonical(final_h) == _canonical(final_g)
                assert final_h["turn_count"] == 5 and final_h["pending_sides"] == []

                row_after = pvp_db.load_battle(bid)
                assert row_after["session_state"]["state"]["turn_count"] == 5
                assert row_after["session_state"]["pvp_pending_actions"] == {}
            finally:
                await host2.aclose()
                await guest2.aclose()
                await outsider.aclose()

    asyncio.run(scenario())

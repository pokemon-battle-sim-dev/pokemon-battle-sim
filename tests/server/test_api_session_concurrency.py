"""Concurrency tests: per-session locking serializes writes to one battle."""

import asyncio

import httpx

from helpers import make_client
from src.server.app import create_app


def _high_hp_payload():
    """A battle that survives many turns (high HP, splash opponent)."""
    from helpers import make_move, make_pokemon, team_to_json
    player = [{"id": "p1", "pokemon": make_pokemon(
        "bulbasaur", hp=5000, moves=[make_move("tackle", power=40)])}]
    opponent = [{"id": "o1", "pokemon": make_pokemon(
        "charmander", hp=5000,
        moves=[make_move("splash", power=0, damage_class="status")])}]
    return {"player_team": team_to_json(player),
            "opponent_team": team_to_json(opponent),
            "mode": "fast"}


async def _run_concurrent(app, n_requests):
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        created = await ac.post("/api/v1/battles", json=_high_hp_payload())
        battle_id = created.json()["battle_id"]
        initial = (await ac.get(f"/api/v1/battles/{battle_id}")).json()

        responses = await asyncio.gather(*[
            ac.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})
            for _ in range(n_requests)
        ])

        final = (await ac.get(f"/api/v1/battles/{battle_id}")).json()
        events = (await ac.get(f"/api/v1/battles/{battle_id}/events")).json()
        return initial, responses, final, events


def test_concurrent_moves_serialize_without_lost_updates():
    app = create_app()
    n = 6
    initial, responses, final, events = asyncio.run(_run_concurrent(app, n))

    # Every request succeeded.
    assert all(r.status_code == 200 for r in responses)

    # No lost turn: exactly N turns advanced.
    assert final["turn_count"] == initial["turn_count"] + n

    # No double PP deduction: exactly N PP spent.
    initial_pp = initial["player_active"]["moves"][0]["current_pp"]
    final_pp = final["player_active"]["moves"][0]["current_pp"]
    assert final_pp == initial_pp - n

    # No event-sequence collision: unique, monotonic sequences.
    seqs = [e["sequence"] for e in events["events"]]
    assert seqs == sorted(seqs)
    assert len(seqs) == len(set(seqs))


def test_concurrent_moves_across_two_battles_are_independent():
    app = create_app()
    initial_a, responses_a, final_a, _ = asyncio.run(_run_concurrent(app, 3))

    # A second battle on the same app advances independently.
    initial_b, responses_b, final_b, _ = asyncio.run(_run_concurrent(app, 4))

    assert all(r.status_code == 200 for r in responses_a + responses_b)
    assert final_a["turn_count"] == initial_a["turn_count"] + 3
    assert final_b["turn_count"] == initial_b["turn_count"] + 4

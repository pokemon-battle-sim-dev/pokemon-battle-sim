"""Phase 3C tests: BattleSession owns its input teams (defensive deep-copy).

These verify that a ``BattleSession`` (whether built through
``BattleSessionFactory.create``, constructed directly, or restored via
``BattleSessionFactory.restore``) never shares Pokémon objects with the caller's
input teams or with another session built from the same input. Mutating one
session must leave every other session and the original inputs untouched.
"""

from __future__ import annotations

import json
import random
import unittest

from src.models import Move, PokemonBattleData, Stats, TransformSnapshot
from src.session import BattleSession, BattleSessionFactory


def _move(name, *, power=0, damage_class="status", move_type="normal", pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type=move_type, damage_class=damage_class, effect_chance=None)


_BASE_STATS = {
    "hp": 100, "attack": 50, "defense": 50,
    "special-attack": 50, "special-defense": 50, "speed": 50,
}


def _pk(name, *, hp=300, ability="none", moves=None, types=None, base_stats=None):
    return PokemonBattleData(
        name=name, level=50, types=types or ["normal"], ability=ability,
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, current_hp=hp,
        moves=moves if moves is not None else [_move("tackle", power=40, damage_class="physical")],
        base_stats=base_stats,
    )


def _snapshot():
    """A non-empty TransformSnapshot so its identity can be checked."""
    return TransformSnapshot(
        types=["normal"], ability="limber",
        stats=Stats(hp=300, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        base_stats=dict(_BASE_STATS), weight=40,
        moves=[_move("transform")],
        stat_stages={"attack": 0, "defense": 0, "sp_attack": 0,
                     "sp_defense": 0, "speed": 0, "accuracy": 0, "evasion": 0},
    )


def _shared_player_team():
    """A single reusable player-team object, with rich nested state."""
    lead = _pk("bulbasaur", hp=300,
               moves=[_move("tackle", power=40, damage_class="physical")],
               base_stats=dict(_BASE_STATS))
    lead.transform_snapshot = _snapshot()
    reserve = _pk("pikachu", hp=250, base_stats=dict(_BASE_STATS))
    return [{"id": "p1", "pokemon": lead}, {"id": "p2", "pokemon": reserve}]


def _shared_opponent_team():
    return [{"id": "o1", "pokemon": _pk("charmander", hp=300,
                                        moves=[_move("splash")],
                                        base_stats=dict(_BASE_STATS))}]


class TwoFactorySharedInputTests(unittest.TestCase):
    """One input team object given to two factories must yield two owned teams."""

    def test_two_factories_isolate_shared_input_team(self):
        shared_team = _shared_player_team()
        opponent_team = _shared_opponent_team()
        factory_a = BattleSessionFactory(rng_factory=lambda: random.Random(1))
        factory_b = BattleSessionFactory(rng_factory=lambda: random.Random(2))

        session_a = factory_a.create(shared_team, opponent_team, mode="fast")
        session_b = factory_b.create(shared_team, opponent_team, mode="fast")

        # Identity isolation: neither session shares the list/entry/Pokémon.
        self.assertIsNot(session_a.player_team, session_b.player_team)
        self.assertIsNot(session_a.player_team[0], session_b.player_team[0])
        self.assertIsNot(
            session_a.player_team[0]["pokemon"],
            session_b.player_team[0]["pokemon"],
        )
        self.assertIsNot(session_a.player_team[0]["pokemon"], shared_team[0]["pokemon"])

        # Session A acts and mutates its own team.
        session_a.submit_move(0)
        session_a.player_team[0]["pokemon"].current_hp = 123
        session_a.player_team[0]["pokemon"].moves[0].current_pp = 0

        # Session B and the original input team are untouched.
        self.assertEqual(session_b.player_team[0]["pokemon"].current_hp, 300)
        self.assertEqual(session_b.player_team[0]["pokemon"].moves[0].current_pp, 20)
        self.assertEqual(shared_team[0]["pokemon"].current_hp, 300)
        self.assertEqual(shared_team[0]["pokemon"].moves[0].current_pp, 20)
        self.assertEqual(session_b.state.turn_count, 1)


class DirectConstructorIsolationTests(unittest.TestCase):
    """Isolation must live in BattleSession's constructor, not just the factory."""

    def test_direct_battle_session_constructor_copies_teams(self):
        shared_team = _shared_player_team()
        opponent_team = _shared_opponent_team()

        s1 = BattleSession(shared_team, opponent_team, mode="normal")
        s2 = BattleSession(shared_team, opponent_team, mode="normal")

        self.assertIsNot(s1.player_team, s2.player_team)
        self.assertIsNot(s1.opponent_team, s2.opponent_team)
        self.assertIsNot(s1.player_team[0]["pokemon"], s2.player_team[0]["pokemon"])
        self.assertIsNot(s1.opponent_team[0]["pokemon"], s2.opponent_team[0]["pokemon"])
        self.assertIsNot(s1.player_team[0]["pokemon"], shared_team[0]["pokemon"])
        self.assertIsNot(s1.opponent_team[0]["pokemon"], opponent_team[0]["pokemon"])


class NestedStateIdentityTests(unittest.TestCase):
    """Every nested mutable field of the team must be copied, not shared."""

    def test_shared_input_team_has_independent_nested_pokemon_state(self):
        shared_team = _shared_player_team()
        opponent_team = _shared_opponent_team()
        a = BattleSession(shared_team, opponent_team, mode="normal")
        b = BattleSession(shared_team, opponent_team, mode="normal")

        pa = a.player_team[0]["pokemon"]
        pb = b.player_team[0]["pokemon"]

        self.assertIsNot(pa, pb)
        self.assertIsNot(pa.moves, pb.moves)
        self.assertIsNot(pa.moves[0], pb.moves[0])
        self.assertIsNot(pa.stats, pb.stats)
        self.assertIsNot(pa.base_stats, pb.base_stats)
        self.assertIsNot(pa.stat_stages, pb.stat_stages)
        self.assertIsNot(pa.volatile_statuses, pb.volatile_statuses)
        self.assertIsNot(pa.types, pb.types)
        self.assertIsNot(pa.transform_snapshot, pb.transform_snapshot)
        # The snapshot's own nested fields are independent too.
        self.assertIsNot(pa.transform_snapshot.moves, pb.transform_snapshot.moves)
        self.assertIsNot(pa.transform_snapshot.moves[0], pb.transform_snapshot.moves[0])
        self.assertIsNot(pa.transform_snapshot.stats, pb.transform_snapshot.stats)
        self.assertIsNot(pa.transform_snapshot.base_stats, pb.transform_snapshot.base_stats)

        # Also isolate the opponent side.
        oa = a.opponent_team[0]["pokemon"]
        ob = b.opponent_team[0]["pokemon"]
        self.assertIsNot(oa, ob)
        self.assertIsNot(oa.moves, ob.moves)
        self.assertIsNot(oa.base_stats, ob.base_stats)


class BattleMutationIsolationTests(unittest.TestCase):
    """Mutations from one session's turns never reach a sibling session."""

    def setUp(self):
        self.factory_a = BattleSessionFactory(rng_factory=lambda: random.Random(1))
        self.factory_b = BattleSessionFactory(rng_factory=lambda: random.Random(2))

    def _sessions(self, player_team, opponent_team):
        return (
            self.factory_a.create(player_team, opponent_team, mode="fast"),
            self.factory_b.create(player_team, opponent_team, mode="fast"),
        )

    def test_attack_mutation_is_isolated(self):
        player = [{"id": "p1", "pokemon": _pk("bulbasaur", hp=300,
                    moves=[_move("tackle", power=40, damage_class="physical")])}]
        opp = _shared_opponent_team()
        a, b = self._sessions(player, opp)

        a.submit_move(0)

        b_pk = b.player_team[0]["pokemon"]
        self.assertEqual(b_pk.moves[0].current_pp, b_pk.moves[0].pp)
        self.assertEqual(b.state.turn_count, 1)
        # A's attack damaged its own (copied) opponent; B's opponent is intact.
        self.assertLess(a.opponent_team_hps[0], b.opponent_team_hps[0])
        self.assertEqual(b.opponent_team_hps[0], 300)

    def test_substitute_mutation_is_isolated(self):
        player = [{"id": "p1", "pokemon": _pk("bulbasaur", hp=300,
                    moves=[_move("substitute")])}]
        opp = _shared_opponent_team()
        a, b = self._sessions(player, opp)

        a.submit_move(0)

        self.assertGreater(a.player_team[0]["pokemon"].substitute_hp, 0)
        self.assertEqual(b.player_team[0]["pokemon"].substitute_hp, 0)
        self.assertEqual(b.player_team[0]["pokemon"].current_hp, 300)

    def test_focus_energy_mutation_is_isolated(self):
        player = [{"id": "p1", "pokemon": _pk("bulbasaur", hp=300,
                    moves=[_move("focus-energy")])}]
        opp = _shared_opponent_team()
        a, b = self._sessions(player, opp)

        a.submit_move(0)

        self.assertIn("focus-energy", a.player_team[0]["pokemon"].volatile_statuses)
        self.assertNotIn("focus-energy", b.player_team[0]["pokemon"].volatile_statuses)

    def test_switch_mutation_is_isolated(self):
        player = [{"id": "p1", "pokemon": _pk("bulbasaur", hp=300,
                    moves=[_move("tackle", power=40, damage_class="physical")])},
                  {"id": "p2", "pokemon": _pk("pikachu", hp=250)}]
        opp = _shared_opponent_team()
        a, b = self._sessions(player, opp)

        a.submit_switch(1)

        self.assertEqual(a.state.player_idx, 1)
        self.assertEqual(b.state.player_idx, 0)

    def test_transform_mutation_is_isolated(self):
        ditto = _pk("ditto", hp=200, ability="limber", moves=[_move("transform")])
        gengar = _pk("gengar", hp=200, ability="levitate", types=["ghost", "poison"],
                     moves=[_move("shadow-ball", power=80, move_type="ghost",
                                  damage_class="special")])
        player = [{"id": "p1", "pokemon": ditto}]
        opp = [{"id": "o1", "pokemon": gengar}]
        a, b = self._sessions(player, opp)

        a.submit_move(0)  # Ditto transforms into Gengar.

        a_ditto = a.player_team[0]["pokemon"]
        b_ditto = b.player_team[0]["pokemon"]
        self.assertEqual(a_ditto.transformed_into, "gengar")
        self.assertIsNotNone(a_ditto.transform_snapshot)
        self.assertEqual(a_ditto.ability, "levitate")
        # B's Ditto is untouched.
        self.assertIsNone(b_ditto.transformed_into)
        self.assertIsNone(b_ditto.transform_snapshot)
        self.assertEqual(b_ditto.ability, "limber")
        self.assertEqual(b_ditto.types, ["normal"])


class OriginalInputUnchangedTests(unittest.TestCase):
    """A session must never mutate the caller's original input teams."""

    def test_session_does_not_mutate_original_input_teams(self):
        player_team = [{"id": "p1", "pokemon": _pk("bulbasaur", hp=300,
                        moves=[_move("tackle", power=40, damage_class="physical")])}]
        opponent_team = _shared_opponent_team()
        orig_player = player_team[0]["pokemon"]
        orig_hp = orig_player.current_hp
        orig_pp = orig_player.moves[0].current_pp
        orig_stage = orig_player.stat_stages["attack"]

        session = BattleSession(player_team, opponent_team, mode="fast",
                                rng=random.Random(1))
        session.initialize()
        session.submit_move(0)

        # Mutate the session's copy directly.
        pk = session.player_team[0]["pokemon"]
        pk.current_hp = 1
        pk.moves[0].current_pp = 0
        pk.stat_stages["attack"] = 3

        # Originals are untouched.
        self.assertEqual(orig_player.current_hp, orig_hp)
        self.assertEqual(orig_player.moves[0].current_pp, orig_pp)
        self.assertEqual(orig_player.stat_stages["attack"], orig_stage)

    def test_transform_does_not_mutate_original_input_teams(self):
        ditto = _pk("ditto", hp=200, ability="limber", moves=[_move("transform")])
        gengar = _pk("gengar", hp=200, ability="levitate", types=["ghost", "poison"],
                     moves=[_move("shadow-ball", power=80, move_type="ghost",
                                  damage_class="special")])
        player_team = [{"id": "p1", "pokemon": ditto}]
        opponent_team = [{"id": "o1", "pokemon": gengar}]

        session = BattleSession(player_team, opponent_team, mode="fast",
                                rng=random.Random(1))
        session.initialize()
        session.submit_move(0)

        # The original Ditto object the caller passed in is still untransformed.
        self.assertIsNone(ditto.transformed_into)
        self.assertIsNone(ditto.transform_snapshot)
        self.assertEqual(ditto.ability, "limber")
        self.assertEqual(ditto.types, ["normal"])


class RestoreIsolationTests(unittest.TestCase):
    """Restoring the same serialized data twice yields independent sessions."""

    def test_restored_sessions_do_not_share_pokemon_objects(self):
        factory = BattleSessionFactory(rng_factory=lambda: random.Random(42))
        player_team = [{"id": "p1", "pokemon": _pk("bulbasaur", hp=300,
                        moves=[_move("tackle", power=40, damage_class="physical")])},
                       {"id": "p2", "pokemon": _pk("pikachu", hp=250)}]
        opponent_team = _shared_opponent_team()
        session = factory.create(player_team, opponent_team, mode="fast")
        session.submit_move(0)
        data = json.loads(json.dumps(session.to_dict()))

        r1 = factory.restore(data)
        r2 = factory.restore(data)

        self.assertIsNot(r1.player_team, r2.player_team)
        self.assertIsNot(r1.player_team[0]["pokemon"], r2.player_team[0]["pokemon"])
        self.assertIsNot(r1.player_team[0]["pokemon"].moves[0],
                         r2.player_team[0]["pokemon"].moves[0])
        self.assertIsNot(r1.player_team[0]["pokemon"].stats,
                         r2.player_team[0]["pokemon"].stats)
        self.assertIsNot(r1.player_team[0]["pokemon"].stat_stages,
                         r2.player_team[0]["pokemon"].stat_stages)

        r2_hps = r2.player_team_hps
        data_hp_before = data["player_team"][0]["pokemon"]["current_hp"]

        # r1 acts and mutates its own copy.
        r1.submit_move(0)
        r1.player_team[0]["pokemon"].current_hp = 999

        # r2 and the original serialized data are untouched.
        self.assertEqual(r2.player_team_hps, r2_hps)
        self.assertEqual(data["player_team"][0]["pokemon"]["current_hp"], data_hp_before)


class InternalReferenceConsistencyTests(unittest.TestCase):
    """Deep-copying must not split the session's single internal object graph."""

    def test_session_internal_object_graph_is_unified(self):
        player_team = [{"id": "p1", "pokemon": _pk("bulbasaur", hp=300)},
                       {"id": "p2", "pokemon": _pk("pikachu", hp=250)}]
        opponent_team = _shared_opponent_team()
        session = BattleSession(player_team, opponent_team, mode="fast")
        session.initialize()

        # PartyState wraps the session's own team list (not the input list).
        self.assertIs(session.player_party.entries, session.player_team)
        self.assertIs(session.opponent_party.entries, session.opponent_team)
        self.assertIsNot(session.player_team, player_team)
        self.assertIsNot(session.opponent_team, opponent_team)

        # Active members are the same objects the team slots reference.
        self.assertIs(
            session.player_team[session.state.player_idx]["pokemon"],
            session.player_party.pokemon_at(session.state.player_idx),
        )
        self.assertIs(
            session.opponent_team[session.state.opponent_idx]["pokemon"],
            session.opponent_party.pokemon_at(session.state.opponent_idx),
        )

        # Reserves point back at the session's own teammates.
        active = session.player_team[0]["pokemon"]
        self.assertTrue(active.reserves)
        self.assertIs(active.reserves[0].pokemon, session.player_team[1]["pokemon"])
        # The input team's Pokémon never got reserves rebuilt (it stayed detached).
        self.assertEqual(player_team[0]["pokemon"].reserves, [])


if __name__ == "__main__":
    unittest.main()

"""Phase 3B tests: Metronome catalog is isolated per BattleSession.

These verify that two factories with different Metronome catalogs no longer
cross-contaminate, and that a Session always reads its own catalog (create,
restore, alternating execution, and across threads).
"""

from __future__ import annotations

import json
import random
import threading
import unittest

from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSessionFactory


def _move(name, *, power=0, damage_class="status", move_type="normal", pp=40):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type=move_type, damage_class=damage_class, effect_chance=None)


def _pk(name, *, hp=300, moves=None):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, current_hp=hp,
        moves=moves if moves is not None else [_move("splash")],
    )


def _team(side, metronome=True):
    moves = [_move("metronome", pp=40)] if metronome else [_move("splash")]
    return [{"id": side, "pokemon": _pk(side, moves=moves)}]


def _opponent(side):
    return [{"id": side + "-opp", "pokemon": _pk(side + "-opp", moves=[_move("splash")])}]


def _called_move(result) -> str:
    for line in result.logs:
        if "Metronome called" in line:
            return line.split("Metronome called ")[1].replace("!", "").strip().replace(" ", "-").lower()
    return ""


class MetronomeCatalogIsolationTests(unittest.TestCase):
    """Two factories with different catalogs must not leak into each other."""

    def setUp(self):
        self.cat_a = {"ember": _move("ember", power=40, damage_class="special", move_type="fire")}
        self.cat_b = {"water-gun": _move("water-gun", power=40, damage_class="special", move_type="water")}
        self.factory_a = BattleSessionFactory(metronome_catalog=self.cat_a,
                                              rng_factory=lambda: random.Random(1))
        self.factory_b = BattleSessionFactory(metronome_catalog=self.cat_b,
                                              rng_factory=lambda: random.Random(2))

    def _make_a(self):
        return self.factory_a.create(_team("a"), _opponent("a"), mode="fast")

    def _make_b(self):
        return self.factory_b.create(_team("b"), _opponent("b"), mode="fast")

    def test_alternating_sessions_use_their_own_catalog(self):
        session_a = self._make_a()
        session_b = self._make_b()
        # A, B, A, B — every call must resolve from that session's own catalog.
        self.assertEqual(_called_move(session_a.submit_move(0)), "ember")
        self.assertEqual(_called_move(session_b.submit_move(0)), "water-gun")
        self.assertEqual(_called_move(session_a.submit_move(0)), "ember")
        self.assertEqual(_called_move(session_b.submit_move(0)), "water-gun")

    def test_create_order_does_not_matter(self):
        # Create B first, then A — A must still use catalog A.
        session_b = self._make_b()
        session_a = self._make_a()
        self.assertEqual(_called_move(session_a.submit_move(0)), "ember")
        self.assertEqual(_called_move(session_b.submit_move(0)), "water-gun")

    def test_restore_keeps_own_catalog(self):
        session_a = self._make_a()
        session_b = self._make_b()
        data_a = json.loads(json.dumps(session_a.to_dict()))
        data_b = json.loads(json.dumps(session_b.to_dict()))
        restored_a = self.factory_a.restore(data_a)
        restored_b = self.factory_b.restore(data_b)
        # Restore B first, then A — A still uses catalog A.
        self.assertEqual(_called_move(restored_b.submit_move(0)), "water-gun")
        self.assertEqual(_called_move(restored_a.submit_move(0)), "ember")
        self.assertEqual(_called_move(restored_a.submit_move(0)), "ember")
        self.assertEqual(_called_move(restored_b.submit_move(0)), "water-gun")

    def test_restore_does_not_disturb_other_session(self):
        session_a = self._make_a()
        # Restoring a DIFFERENT session must not change session_a's catalog.
        other = self.factory_b.create(_team("x"), _opponent("x"), mode="fast")
        self.factory_b.restore(json.loads(json.dumps(other.to_dict())))
        self.assertEqual(_called_move(session_a.submit_move(0)), "ember")


class SingleFactoryMultiSessionTests(unittest.TestCase):
    """One factory may share its read-only catalog across sessions safely."""

    def test_shared_catalog_is_read_only(self):
        cat = {"ember": _move("ember", power=40, damage_class="special", move_type="fire")}
        factory = BattleSessionFactory(metronome_catalog=cat, rng_factory=lambda: random.Random(3))
        s1 = factory.create(_team("a"), _opponent("a"), mode="fast")
        s2 = factory.create(_team("b"), _opponent("b"), mode="fast")
        self.assertEqual(_called_move(s1.submit_move(0)), "ember")
        self.assertEqual(_called_move(s2.submit_move(0)), "ember")
        # The shared catalog's Move objects were never mutated.
        self.assertEqual(cat["ember"].current_pp, cat["ember"].pp)


class MetronomeThreadIsolationTests(unittest.TestCase):
    """Two sessions in two threads each resolve from their own catalog."""

    def test_threads_use_their_own_catalog(self):
        cat_a = {"ember": _move("ember", power=40, damage_class="special", move_type="fire")}
        cat_b = {"water-gun": _move("water-gun", power=40, damage_class="special", move_type="water")}
        fa = BattleSessionFactory(metronome_catalog=cat_a, rng_factory=lambda: random.Random(1))
        fb = BattleSessionFactory(metronome_catalog=cat_b, rng_factory=lambda: random.Random(2))
        session_a = fa.create(_team("a"), _opponent("a"), mode="fast")
        session_b = fb.create(_team("b"), _opponent("b"), mode="fast")

        results = {}

        def run(name, session):
            results[name] = _called_move(session.submit_move(0))

        t1 = threading.Thread(target=run, args=("a", session_a))
        t2 = threading.Thread(target=run, args=("b", session_b))
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        self.assertEqual(results["a"], "ember")
        self.assertEqual(results["b"], "water-gun")


if __name__ == "__main__":
    unittest.main()

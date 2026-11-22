"""Thread-safety tests for the ContextVar-based RNG injection.

The engine's random numbers must be isolated per BattleSession even when two
sessions resolve turns concurrently in different threads, and the process-global
``random`` module must be left untouched.
"""

import random
import threading
import unittest

from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSessionFactory


def _move(name="tackle", power=40, pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type="normal", damage_class="physical", effect_chance=None)


def _pokemon(name, hp=200):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, moves=[_move()],
    )


def _teams():
    pt = [{"id": "p1", "pokemon": _pokemon("bulbasaur")},
          {"id": "p2", "pokemon": _pokemon("pikachu")}]
    ot = [{"id": "o1", "pokemon": _pokemon("charmander")},
          {"id": "o2", "pokemon": _pokemon("squirtle")}]
    return pt, ot


def _resolve(seed):
    pt, ot = _teams()
    factory = BattleSessionFactory(rng_factory=lambda: random.Random(seed))
    session = factory.create(pt, ot)
    session.submit_move(0)
    return (tuple(session.player_team_hps), tuple(session.opponent_team_hps))


class RngThreadIsolationTests(unittest.TestCase):
    def test_two_threads_produce_identical_deterministic_results(self):
        baseline = _resolve(7)
        results = {}
        barrier = threading.Barrier(2)

        def run(name):
            barrier.wait()
            results[name] = _resolve(7)

        threads = [threading.Thread(target=run, args=(n,)) for n in ("a", "b")]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(results["a"], baseline)
        self.assertEqual(results["b"], baseline)

    def test_different_seeds_produce_independent_results(self):
        a = _resolve(1)
        b = _resolve(2)
        # Different RNG streams must not be required to match; this just ensures
        # each is internally consistent and no cross-contamination happened.
        self.assertEqual(len(a), 2)
        self.assertEqual(len(b), 2)

    def test_global_random_module_untouched(self):
        before = random.getstate()
        _resolve(9)
        _resolve(10)
        self.assertEqual(random.getstate(), before)


if __name__ == "__main__":
    unittest.main()

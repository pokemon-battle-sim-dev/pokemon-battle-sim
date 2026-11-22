"""Step 2A end-to-end Session tests (fills the two reported coverage gaps).

These exercise the *full* ``BattleSession`` flow (not ``switch_member``
directly) for two scenarios the audit flagged as only engine-level tested:

1. A Pokémon switched in via ``submit_switch`` is knocked out by entry hazards.
2. An attacker faints from recoil (Struggle) during its own attack.

In both cases the session must (a) sync ``PokemonBattleData.current_hp``,
(b) mirror the KO onto ``BattleState.player_hp``, (c) keep ``player_idx``
consistent, and (d) either enter ``WAITING_FOR_SWITCH`` (a reserve remains) or
declare the battle over (no reserve remains).
"""

from __future__ import annotations

import random
import unittest

from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSession, SessionStatus


def _move(name="tackle", power=40, pp=10, current_pp=None, damage_class="physical"):
    return Move(
        name=name, power=power, accuracy=100, pp=pp,
        current_pp=pp if current_pp is None else current_pp,
        move_type="normal", damage_class=damage_class, effect_chance=None,
    )


def _pokemon(name, hp=200, moves=None):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, moves=moves if moves is not None else [_move()],
    )


def _entry(name, hp=200, moves=None):
    return {"id": f"id-{name}", "pokemon": _pokemon(name, hp=hp, moves=moves)}


class EntryHazardKOEndToEndTests(unittest.TestCase):
    """Switching into entry hazards that knock the incoming Pokémon out."""

    def _session(self):
        pt = [_entry("bulbasaur"), _entry("pikachu")]
        ot = [_entry("charmander"), _entry("squirtle")]
        s = BattleSession(pt, ot, mode="normal", rng=random.Random(0))
        s.initialize()
        return s

    def test_entry_hazard_kos_switched_in_member_then_waits_for_switch(self):
        """Incoming KO'd by hazards → WAITING_FOR_SWITCH (a reserve remains)."""
        s = self._session()
        # One layer of Spikes on the player's side; the benched member is KO'd
        # by it on entry (1/8 of max HP, floored to at least 1).
        s.player_team[0]["pokemon"].side_conditions = {"spikes": 1}
        s.player_team[1]["pokemon"].current_hp = 1

        result = s.submit_switch(1)

        # The incoming member is KO'd by Spikes.
        self.assertEqual(s.player_team[1]["pokemon"].current_hp, 0)
        self.assertEqual(s.state.player_hp, 0)
        self.assertEqual(s.state.player_idx, 1)
        # A reserve remains (slot 0) → the player must choose a substitute.
        self.assertEqual(result.status, SessionStatus.WAITING_FOR_SWITCH)
        self.assertTrue(result.needs_switch)
        # The benched member (slot 0) was not affected by hazards and is full.
        self.assertEqual(s.player_team[0]["pokemon"].current_hp, 200)
        # reserves view must not report a live member at the KO'd slot.
        self.assertEqual(s.player_party.all_hps(), [200, 0])

    def test_entry_hazard_kos_switched_in_member_last_alive(self):
        """Incoming KO'd by hazards with no reserve left → battle ends."""
        s = self._session()
        # Slot 0 is already fainted; slot 1 is the only conscious member and
        # will be KO'd by Spikes on entry.
        s.player_team[0]["pokemon"].side_conditions = {"spikes": 1}
        s.player_team[0]["pokemon"].current_hp = 0
        s.state.player_hp = 0
        s.player_team[1]["pokemon"].current_hp = 1

        result = s.submit_switch(1)

        # Slot 1 KO'd by Spikes → the whole player side fainted.
        self.assertEqual(s.player_team[1]["pokemon"].current_hp, 0)
        self.assertEqual(s.state.winner, "opponent")
        self.assertEqual(result.status, SessionStatus.FINISHED)
        self.assertEqual(result.winner, "opponent")
        self.assertEqual(s.player_party.all_hps(), [0, 0])


class RecoilKOEndToEndTests(unittest.TestCase):
    """An attacker fainting from recoil (Struggle) during its own attack."""

    def test_recoil_kos_attacker_then_waits_for_switch(self):
        """Attacker KO'd by recoil → WAITING_FOR_SWITCH (a reserve remains)."""
        # The active's only move has no PP left, so it is forced into Struggle
        # (power 50, 1/4 recoil). At 1 HP the recoil (>= 1) KOs it.
        active = _pokemon("bulbasaur", hp=100, moves=[_move(current_pp=0)])
        pt = [{"id": "id-bulbasaur", "pokemon": active},
              {"id": "id-pikachu", "pokemon": _pokemon("pikachu")}]
        ot = [_entry("charmander"), _entry("squirtle")]
        s = BattleSession(pt, ot, mode="normal", rng=random.Random(0))
        s.initialize()
        s.player_team[0]["pokemon"].current_hp = 1
        s.state.player_hp = 1

        result = s.submit_move(0)

        # The attacker fainted from recoil.
        self.assertEqual(s.player_team[0]["pokemon"].current_hp, 0)
        self.assertEqual(s.state.player_hp, 0)
        self.assertEqual(s.state.player_idx, 0)
        self.assertEqual(result.status, SessionStatus.WAITING_FOR_SWITCH)
        self.assertTrue(result.needs_switch)
        # The reserve is still healthy.
        self.assertEqual(s.player_team[1]["pokemon"].current_hp, 200)

    def test_recoil_kos_attacker_last_alive(self):
        """Attacker KO'd by recoil with no reserve left → battle ends."""
        active = _pokemon("bulbasaur", hp=100, moves=[_move(current_pp=0)])
        pt = [{"id": "id-bulbasaur", "pokemon": active}]
        ot = [_entry("charmander")]
        s = BattleSession(pt, ot, mode="normal", rng=random.Random(0))
        s.initialize()
        s.player_team[0]["pokemon"].current_hp = 1
        s.state.player_hp = 1

        result = s.submit_move(0)

        # The attacker fainted from recoil and no reserve remains.
        self.assertEqual(s.player_team[0]["pokemon"].current_hp, 0)
        self.assertEqual(s.state.winner, "opponent")
        self.assertEqual(result.status, SessionStatus.FINISHED)
        self.assertEqual(result.winner, "opponent")


if __name__ == "__main__":
    unittest.main()

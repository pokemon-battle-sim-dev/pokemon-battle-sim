"""Tests for the localized battle meta-text (src/i18n.py) and its threading.

The battle *engine* keeps English flavour text; only the session-level meta
strings (faint / switch-in / turn end / battle end) and the move-recommendation
reasons are localized. These tests pin the en/zh behaviour and the ``lang``
parameter threading through ``_handle_knockouts``.
"""

import unittest

from src.i18n import normalize_lang, reason, t


class I18nUnitTests(unittest.TestCase):
    def test_normalize_lang_accepts_variants(self):
        self.assertEqual(normalize_lang("en"), "en")
        self.assertEqual(normalize_lang("zh"), "zh")
        self.assertEqual(normalize_lang("zh-CN"), "zh")
        self.assertEqual(normalize_lang("zh-TW"), "zh")
        self.assertEqual(normalize_lang("fr"), "en")
        self.assertEqual(normalize_lang(""), "en")

    def test_t_localizes_session_meta(self):
        self.assertEqual(t("en", "faint_player", name="Pikachu"), "Pikachu fainted!")
        self.assertEqual(t("zh", "faint_player", name="Pikachu"), "Pikachu 倒下了！")
        self.assertEqual(t("en", "turn_end", turn=3), "Turn 3 ended")
        self.assertEqual(t("zh", "turn_end", turn=3), "第 3 回合结束")

    def test_t_falls_back_to_english_for_unknown_lang(self):
        self.assertEqual(t("xx", "faint_player", name="Pikachu"), "Pikachu fainted!")

    def test_reason_localizes(self):
        self.assertEqual(reason("en", "stab"), "Same-type attack bonus (STAB)")
        self.assertEqual(reason("zh", "stab"), "与属性一致（STAB）")


class KnockoutI18nTests(unittest.TestCase):
    def test_handle_knockouts_localizes_by_lang(self):
        from src.battle_events import active_recorder, begin_recording, stop_recording
        from src.models import BattleState, Move, PokemonBattleData, Stats
        from src.session.battle_session import _handle_knockouts

        def _pokemon(name):
            return PokemonBattleData(
                name=name, level=50, types=["normal"], ability="none",
                stats=Stats(hp=200, attack=100, defense=100, sp_attack=100,
                            sp_defense=100, speed=100),
                max_hp=200,
                moves=[Move(name="tackle", power=40, accuracy=100, pp=20,
                            current_pp=20, move_type="normal",
                            damage_class="physical", effect_chance=None)],
            )

        player_team = [{"pokemon": _pokemon("bulbasaur")}]
        opponent_team = [{"pokemon": _pokemon("charmander")}]
        state = BattleState(player_hp=0, opponent_hp=200, turn_count=1, winner=None)

        begin_recording(player_team[0]["pokemon"], opponent_team[0]["pokemon"], 0, 200)
        logs_en, _ = _handle_knockouts(
            state, player_team, opponent_team, [0], [200], lang="en"
        )
        stop_recording()
        self.assertTrue(any("fainted" in line for line in logs_en))

        state2 = BattleState(player_hp=0, opponent_hp=200, turn_count=1, winner=None)
        begin_recording(player_team[0]["pokemon"], opponent_team[0]["pokemon"], 0, 200)
        logs_zh, _ = _handle_knockouts(
            state2, player_team, opponent_team, [0], [200], lang="zh"
        )
        stop_recording()
        self.assertTrue(any("倒下了" in line for line in logs_zh))


if __name__ == "__main__":
    unittest.main()

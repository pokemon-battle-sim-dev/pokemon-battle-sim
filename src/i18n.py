"""Localized battle meta-text strings (en / zh).

The battle *engine* (``src.battle`` / ``src.effects`` / ``src.damage``) emits
English flavour text that is deliberately kept as-is (localizing hundreds of
engine sentences is out of scope). This module only localizes the handful of
session-level meta strings — switch-in, faint, turn end, battle end — that the
frontend surfaces as turn/battle banners, plus the move-recommendation reasons
in ``planning.py``.

The style keys used by the recommendation logic (``均衡型``, ``物理强攻``, ...)
are stable business identifiers and are **not** translated here.
"""

from __future__ import annotations

# session-level meta strings
STRINGS = {
    "en": {
        "faint_player": "{name} fainted!",
        "faint_opponent": "Wild {name} fainted!",
        "send_out_player": "Go! {name}!",
        "send_out_opponent": "Opponent sent out {name}!",
        "opening_player": "Go! {name}!",
        "opening_opponent": "Your opponent sent out {name}!",
        "turn_end": "Turn {turn} ended",
        "battle_end_win": "🏁 Battle over!",
        "battle_end_lose": "🏁 Battle over...",
        "battle_forfeit": "🏳️ A trainer forfeited the battle!",
    },
    "zh": {
        "faint_player": "{name} 倒下了！",
        "faint_opponent": "野生 {name} 倒下了！",
        "send_out_player": "上吧，{name}！",
        "send_out_opponent": "对手派出了 {name}！",
        "opening_player": "上吧，{name}！",
        "opening_opponent": "你的对手派出了 {name}！",
        "turn_end": "第 {turn} 回合结束",
        "battle_end_win": "🏁 战斗结束！",
        "battle_end_lose": "🏁 战斗结束……",
        "battle_forfeit": "🏳️ 有一方认输了，战斗结束。",
    },
}

# move-recommendation reason phrases (display-only)
REASONS = {
    "en": {
        "stab": "Same-type attack bonus (STAB)",
        "status": "Can inflict a status condition",
        "stat_change": "Has stat changes",
        "physical": "Physical move",
        "special": "Special move",
        "direct_output": "Direct damage",
        "support": "Support / defense",
        "direct_damage": "Direct damage output",
        "balanced": "Balanced filler",
    },
    "zh": {
        "stab": "与属性一致（STAB）",
        "status": "可施加异常状态",
        "stat_change": "附带能力变化",
        "physical": "物理攻击招式",
        "special": "特殊攻击招式",
        "direct_output": "直接输出",
        "support": "辅助/防守",
        "direct_damage": "直接伤害输出",
        "balanced": "均衡补充",
    },
}


def t(lang: str, key: str, **kwargs) -> str:
    """Return the localized template for ``key`` formatted with ``kwargs``.

    Unknown languages fall back to English; unknown keys fall back to the
    English template, and finally to the key itself.
    """
    table = STRINGS.get(lang) or STRINGS["en"]
    template = table.get(key) or STRINGS["en"].get(key) or key
    return template.format(**kwargs)


def reason(lang: str, key: str) -> str:
    """Return a localized move-recommendation reason phrase."""
    table = REASONS.get(lang) or REASONS["en"]
    return table.get(key) or REASONS["en"].get(key) or key


def normalize_lang(lang: str) -> str:
    """Coerce an arbitrary language hint to a supported ``en``/``zh`` code."""
    if lang in ("zh", "zh-CN", "zh-TW", "cn", "Chinese"):
        return "zh"
    return "en"

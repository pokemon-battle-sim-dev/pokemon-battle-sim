"""Shared constants and RNG proxy for the battle engine.

Pure leaf module (depends only on ``src.rng``) so extracted engine modules
(helpers, switching, special status moves, end-of-turn) can share move tags,
switch reason constants, and the single ``RngProxy`` instance without circular
imports.

Keeping one shared ``battle_random`` proxy preserves full compatibility with
existing tests that call ``patch("src.battle.random.<method>", ...)`` — patching
``src.battle.random`` mutates the same proxy instance imported here.
"""

from __future__ import annotations

from src.rng import RngProxy

# Single RngProxy shared across src.battle and its extracted engine modules.
battle_random = RngProxy()

CHARGE_TURN_STAT_MOVES = {"meteor-beam", "skull-bash"}
CHARGE_TURN_STAT_CHANGES = {
    "meteor-beam": {"sp_attack": 1},
    "skull-bash": {"defense": 1},
}
LOCKED_COMBO_MOVES = {"rollout", "ice-ball"}
POWER_RAMP_MOVES = LOCKED_COMBO_MOVES | {"fury-cutter"}
SEMI_INVULNERABLE_CHARGE_MOVES = {
    "bounce": {"gust", "hurricane", "sky-uppercut", "smack-down", "thousand-arrows", "thunder", "twister"},
    "dig": {"earthquake", "magnitude"},
    "dive": {"surf", "whirlpool"},
    "fly": {"gust", "hurricane", "sky-uppercut", "smack-down", "thousand-arrows", "thunder", "twister"},
    "phantom-force": set(),
    "shadow-force": set(),
    "sky-drop": {"gust", "hurricane", "sky-uppercut", "smack-down", "thousand-arrows", "thunder", "twister"},
}
USER_HALF_HEAL_MOVES = {
    "heal-order", "milk-drink", "moonlight", "morning-sun", "recover",
    "roost", "shore-up", "slack-off", "soft-boiled", "synthesis",
}
NO_BATTLE_EFFECT_MOVES = {"celebrate", "happy-hour", "hold-hands", "splash", "teleport"}
USER_HEALING_MOVES = USER_HALF_HEAL_MOVES | {
    "rest", "life-dew", "jungle-healing", "lunar-blessing", "swallow",
}
SPREAD_MOVES = {
    "blizzard", "brutal-swing", "dazzling-gleam", "discharge", "earthquake",
    "heat-wave", "icy-wind", "muddy-water", "razor-leaf", "rock-slide",
    "snarl", "surf",
}
PROTECT_DAMAGING_ONLY_MOVES = {
    "burning-bulwark", "kings-shield", "obstruct", "silk-trap",
}
PROTECT_MOVES = PROTECT_DAMAGING_ONLY_MOVES | {
    "baneful-bunker", "detect", "max-guard", "protect", "spiky-shield",
}
PROTECT_VARIANT_KEYS = tuple(
    sorted(PROTECT_MOVES - {"detect", "max-guard", "protect"})
)
ESCAPE_PREVENTION_MOVES = {"block", "mean-look", "shadow-hold", "spider-web"}
# Draining moves heal the user for a fraction of the damage they inflict.
# Most drain half; a few drain three-quarters. bouncy-bubble and parabolic-charge
# also heal half of the damage dealt (bouncy-bubble heals half per target in
# doubles, but in singles it is equivalent to a half-drain).
DRAIN_HALF_MOVES = {
    "absorb", "bouncy-bubble", "drain-punch", "dream-eater", "giga-drain",
    "horn-leech", "leech-life", "mega-drain", "parabolic-charge",
}
DRAIN_THREE_QUARTER_MOVES = {"draining-kiss", "oblivion-wing"}
TARGETED_SELF_STATUS_MOVES = USER_HEALING_MOVES | {
    "acupressure", "aqua-ring", "belly-drum", "charge", "conversion",
    "curse", "endure", "focus-energy", "ingrain", "laser-focus", "magnet-rise",
    "power-shift", "power-trick", "protect", "stockpile", "substitute",
}

# Sound-based moves. A Pokémon affected by Throat Chop's "silence" effect
# cannot use any of these until the effect wears off.
SOUND_MOVES = {
    "boomburst", "bug-buzz", "chatter", "clanging-scales", "clangorous-soul",
    "clangorous-soulblaze", "confide", "disarming-voice", "echoed-voice",
    "eerie-spell", "grass-whistle", "growl", "heal-bell", "howl",
    "hyper-voice", "metal-sound", "noble-roar", "overdrive", "parting-shot",
    "perish-song", "relic-song", "roar", "round", "screech", "sing",
    "snarl", "snore", "sparkling-aria", "supersonic", "uproar",
}

# Sound-based moves that target the defender (and are therefore blocked by the
# Soundproof ability). Self-/team-targeting sound moves such as Howl, Heal Bell
# and Clangorous Soul are excluded because Soundproof only grants immunity to
# sound moves that hit the Pokémon with the ability.
SOUNDPROOF_BLOCKED_MOVES = SOUND_MOVES - {
    "clangorous-soul", "clangorous-soulblaze", "heal-bell", "howl",
}

# Status moves whose effect targets the defender (used for Crafty Shield /
# Substitute checks).
STATUS_TARGETING_DEFENDER_MOVES = {
    "bestow", "block", "conversion-2", "corrosive-gas", "curse", "disable",
    "electrify", "embargo", "encore", "foresight", "gastro-acid", "heal-block",
    "leech-seed", "magic-powder", "mean-look", "miracle-eye", "octolock",
    "odor-sleuth", "pain-split", "perish-song", "powder", "psycho-shift", "quash",
    "shadow-down", "shadow-hold", "shadow-mist", "shadow-panic", "simple-beam",
    "soak", "spider-web", "spite", "switcheroo", "taunt", "torment", "trick",
    "yawn",
}

# ---------------------------------------------------------------------------
# Switching / phazing
# ---------------------------------------------------------------------------
# PokéAPI's ``meta.category`` cannot fully express switch behaviour: Dragon Tail
# and Circle Throw are classified "damage" yet force the target out after the
# hit, and U-turn / Volt Switch / Flip Turn are "damage" yet switch the user.
# This name-keyed mapping is the single source of truth for switch effects; the
# move's power/accuracy/priority still come from the local PokéAPI data.
FORCE_TARGET_SWITCH_MOVES = {"roar", "whirlwind"}
DAMAGE_THEN_FORCE_SWITCH_MOVES = {"dragon-tail", "circle-throw"}
DAMAGE_THEN_SWITCH_USER_MOVES = {"u-turn", "volt-switch", "flip-turn"}
STATUS_THEN_SWITCH_USER_MOVES = {"parting-shot"}
BATON_PASS_MOVE = "baton-pass"

# Reasons a Pokémon leaves the field, used by the unified switch path.
SWITCH_MANUAL = "manual"
SWITCH_FORCED = "forced"
SWITCH_PIVOT = "pivot"
SWITCH_BATON_PASS = "baton-pass"

# Volatile conditions Baton Pass carries over to the replacement (stat stages
# are always passed). Permanent status (burn/poison/etc.) is intentionally
# excluded. See Bulbapedia "Baton Pass" for the transferable set.
BATON_PASS_TRANSFERABLE_VOLATILES = {
    "aqua-ring", "confusion", "critical-stage", "curse", "embargo",
    "escape-prevention", "focus-energy", "heal-block", "ingrain",
    "leech-seed", "lock-on", "magnet-rise", "perish-song", "power-trick",
    "substitute", "taunt", "telekinesis", "torment",
}

# ---------------------------------------------------------------------------
# Metronome
# ---------------------------------------------------------------------------
# Moves Metronome may never call, per the local PokéAPI effect text. This is a
# name-keyed set (English slugs); "moves the user already knows are not
# eligible" is enforced separately by filtering against the user's moveset.
METRONOME_EXCLUDED_MOVES = {
    "assist", "chatter", "copycat", "counter", "covet", "destiny-bond",
    "detect", "endure", "feint", "focus-punch", "follow-me", "helping-hand",
    "me-first", "metronome", "mimic", "mirror-coat", "mirror-move", "protect",
    "quick-guard", "sketch", "sleep-talk", "snatch", "struggle", "switcheroo",
    "thief", "trick", "wide-guard",
}

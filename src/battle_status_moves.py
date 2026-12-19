"""Special status move resolution beyond generic stat changes and ailments.

Extracted from `src.battle` so the main turn-resolution module stays focused
on move execution flow. Moves that recursively invoke another move (Copycat,
Mirror Move, Assist, Metronome, Sleep Talk, Nature Power, Me First, Instruct)
call back through ``perform_attack_fn`` to avoid circular imports and preserve
``patch("src.battle.accuracy_check", ...)`` behavior in tests.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Callable, List, Tuple

from src.battle_constants import (
    BATON_PASS_MOVE,
    BATON_PASS_TRANSFERABLE_VOLATILES,
    FORCE_TARGET_SWITCH_MOVES,
    STATUS_THEN_SWITCH_USER_MOVES,
    SWITCH_BATON_PASS,
    SWITCH_FORCED,
    SWITCH_PIVOT,
    battle_random as random,
)
from src.battle_helpers import (
    _consume_berry,
    _copied_move,
    _custom_stat_changes,
    build_metronome_pool,
)
from src.battle_switching import (
    BatonPassState,
    _force_switch,
    _switch_active,
)
from src.damage import stage_multiplier, type_effectiveness
from src.effects import maybe_apply_ailment
from src.models import Move, PokemonBattleData
from src.party import PartyState, party_from_pokemon

def _perform_special_status_move(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move,
    attacker_hp: int,
    defender_hp: int,
    *,
    force_hit: bool,
    force_effect: bool,
    attacker_party: PartyState | None = None,
    defender_party: PartyState | None = None,
    attacker_idx: List[int] | None = None,
    defender_idx: List[int] | None = None,
    metronome_catalog: dict[str, Move] | None = None,
    perform_attack_fn: Callable[..., Tuple[int, int, List[str]]] | None = None,
) -> Tuple[int, int, List[str]] | None:
    """Resolve status moves that need state beyond ordinary stats and ailments."""
    # Ensure a team context for switch effects. When the caller does not pass a
    # party (legacy direct calls / tests), build a temporary one from the
    # Pokémon's own ``reserves`` view so the same team-index switch path runs.
    if attacker_party is None:
        attacker_party = party_from_pokemon(attacker)
        attacker_idx = [0]
    if defender_party is None:
        defender_party = party_from_pokemon(defender)
        defender_idx = [0]
    if perform_attack_fn is None:
        from src.battle import _perform_attack as perform_attack_fn
    name = move.name
    logs: List[str] = []

    if name in {"after-you", "quash"}:
        key = "act-next" if name == "after-you" else "act-last"
        defender.volatile_statuses[key] = 1
        logs.append(
            f"{defender.name.title()} will act {'next' if name == 'after-you' else 'last'} this turn."
        )
    elif name == "ally-switch":
        logs.append("Ally Switch requires an active ally, so it failed in a single battle.")
    elif name in {"block", "mean-look", "shadow-hold", "spider-web"}:
        defender.volatile_statuses["escape-prevention"] = 1
        logs.append(f"{defender.name.title()} can no longer escape or switch out!")
    elif name == "conversion":
        candidates = [candidate.move_type for candidate in attacker.moves if candidate.name != name]
        if not candidates:
            logs.append("Conversion failed because the user has no move type to copy.")
        else:
            attacker.types = [random.choice(candidates)]
            logs.append(f"{attacker.name.title()} became {attacker.types[0]} type!")
    elif name == "conversion-2":
        if not defender.last_move_received_type and not attacker.last_move_received_type:
            logs.append("Conversion 2 failed because no opposing move was recorded.")
        else:
            attacking_type = attacker.last_move_received_type or defender.last_move_received_type
            all_types = (
                "normal", "fire", "water", "electric", "grass", "ice", "fighting",
                "poison", "ground", "flying", "psychic", "bug", "rock", "ghost",
                "dragon", "dark", "steel", "fairy",
            )
            candidates = [
                candidate for candidate in all_types
                if type_effectiveness(attacking_type, [candidate]) < 1
            ]
            if not candidates:
                logs.append("Conversion 2 could not find a resistant type.")
            else:
                attacker.types = [random.choice(candidates)]
                logs.append(f"{attacker.name.title()} became resistant with {attacker.types[0]} type!")
    elif name in {"copycat", "mirror-move"}:
        copied = _copied_move(defender.last_used_move)
        if copied is None or copied.name == name:
            logs.append(f"{name.replace('-', ' ').title()} failed because the target has no usable last move.")
        else:
            logs.append(f"{attacker.name.title()} copied {copied.name.replace('-', ' ').title()}!")
            return perform_attack_fn(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
    elif name == "assist":
        candidates = [
            candidate
            for idx in attacker_party.alive_indices(exclude=attacker_idx[0])
            for candidate in attacker_party.pokemon_at(idx).moves
            if candidate.name != "assist"
        ]
        if not candidates:
            logs.append("Assist failed because no conscious ally knows a usable move.")
        else:
            copied = _copied_move(random.choice(candidates))
            logs.append(f"Assist called {copied.name.replace('-', ' ').title()}!")
            return perform_attack_fn(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
    elif name == "metronome":
        # Metronome calls a random move from the full generation move pool,
        # excluding the banned moves and any move the user already knows. The
        # pool is built from the locally-injected PokéAPI catalog; with no
        # catalog injected the move fails gracefully rather than fabricating.
        pool = build_metronome_pool(attacker.moves, move_catalog=metronome_catalog)
        if not pool:
            logs.append("Metronome failed because no move is available to call.")
        else:
            copied = _copied_move(random.choice(pool))
            new_hp, new_defender_hp, called_logs = perform_attack_fn(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
            return new_hp, new_defender_hp, [
                f"Metronome called {copied.name.replace('-', ' ').title()}!"
            ] + called_logs
    elif name == "sleep-talk":
        # Sleep Talk calls one of the user's own other moves at random; it must
        # never call the defender's moves or another uncallable move.
        excluded = {"assist", "copycat", "instruct", "me-first", "metronome",
                    "mirror-move", "nature-power", "sketch", "sleep-talk", "snatch"}
        candidates = [
            candidate for candidate in attacker.moves
            if candidate.name not in excluded
        ]
        if not candidates:
            logs.append("Sleep Talk failed because no move is available to call.")
        else:
            copied = _copied_move(random.choice(candidates))
            new_hp, new_defender_hp, called_logs = perform_attack_fn(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
            return new_hp, new_defender_hp, [
                f"Sleep Talk called {copied.name.replace('-', ' ').title()}!"
            ] + called_logs
    elif name == "nature-power":
        terrain = attacker.battle_effects.get("terrain", {})
        terrain_name = terrain.get("name") if isinstance(terrain, dict) else None
        called_name, called_type, power = {
            "electric": ("thunderbolt", "electric", 90),
            "grassy": ("energy-ball", "grass", 90),
            "misty": ("moonblast", "fairy", 95),
            "psychic": ("psychic", "psychic", 90),
        }.get(terrain_name, ("tri-attack", "normal", 80))
        called = Move(
            name=called_name, power=power, accuracy=100, pp=20, current_pp=20,
            move_type=called_type, damage_class="special", effect_chance=None,
        )
        logs.append(f"Nature Power became {called_name.replace('-', ' ').title()}!")
        return perform_attack_fn(
            attacker, defender, called, attacker_hp, defender_hp,
            force_hit=force_hit, force_effect=force_effect,
            ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
            attacker_party=attacker_party, defender_party=defender_party,
            attacker_idx=attacker_idx, defender_idx=defender_idx,
            metronome_catalog=metronome_catalog,
        )
    elif name == "me-first":
        copied = _copied_move(defender.selected_move)
        if copied is None or copied.damage_class == "status":
            logs.append("Me First failed because the target did not select a damaging move.")
        else:
            copied.power = max(1, int((copied.power or 0) * 1.5))
            logs.append(f"{attacker.name.title()} used {copied.name.replace('-', ' ').title()} before the target!")
            return perform_attack_fn(
                attacker, defender, copied, attacker_hp, defender_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=attacker_party, defender_party=defender_party,
                attacker_idx=attacker_idx, defender_idx=defender_idx,
                metronome_catalog=metronome_catalog,
            )
    elif name == "instruct":
        copied = _copied_move(defender.last_used_move)
        if copied is None or copied.name == "instruct":
            logs.append("Instruct failed because the target has no repeatable move.")
        else:
            logs.append(f"{defender.name.title()} repeated {copied.name.replace('-', ' ').title()}!")
            target_hp, user_hp, repeated_logs = perform_attack_fn(
                defender, attacker, copied, defender_hp, attacker_hp,
                force_hit=force_hit, force_effect=force_effect,
                ignore_status_restrictions=True, skip_pp=True, skip_reflection=True,
                attacker_party=defender_party, defender_party=attacker_party,
                attacker_idx=defender_idx, defender_idx=attacker_idx,
                metronome_catalog=metronome_catalog,
            )
            return user_hp, target_hp, logs + repeated_logs
    elif name in {"mimic", "sketch"}:
        copied = _copied_move(defender.last_used_move)
        if copied is None or copied.name in {"mimic", "sketch"}:
            logs.append(f"{name.title()} failed because there is no move to copy.")
        else:
            replaced = False
            new_moves = []
            for candidate in attacker.moves:
                if candidate.name == name and not replaced:
                    new_moves.append(copied)
                    replaced = True
                else:
                    new_moves.append(candidate)
            if not replaced:
                new_moves.append(copied)
            attacker.moves = new_moves
            attacker.last_used_move = copied
            logs.append(f"{attacker.name.title()} learned {copied.name.replace('-', ' ').title()} with {name.title()}!")
    elif name == "disable":
        if defender.last_used_move is None:
            logs.append("Disable failed because the target has not used a move.")
        else:
            defender.disabled_moves[defender.last_used_move.name] = 4
            logs.append(f"{defender.name.title()}'s {defender.last_used_move.name.replace('-', ' ').title()} was disabled!")
    elif name == "encore":
        if defender.last_used_move is None:
            logs.append("Encore failed because the target has not used a move.")
        else:
            defender.encored_move = defender.last_used_move.name
            defender.encore_turns = 3
            logs.append(f"{defender.name.title()} was forced to repeat {defender.encored_move.replace('-', ' ').title()}!")
    elif name == "spite":
        if defender.last_used_move is None:
            logs.append("Spite failed because the target has not used a move.")
        else:
            lost = min(4, defender.last_used_move.current_pp)
            defender.last_used_move.current_pp -= lost
            for candidate in defender.moves:
                if candidate.name == defender.last_used_move.name:
                    candidate.current_pp = defender.last_used_move.current_pp
            logs.append(f"The target's last move lost {lost} PP!")
    elif name == "torment":
        defender.volatile_statuses["torment"] = 1
        logs.append(f"{defender.name.title()} was tormented!")
    elif name == "imprison":
        attacker.volatile_statuses["imprison"] = 1
        logs.append(f"{attacker.name.title()} sealed the opponent's matching moves!")
    elif name in {"bestow", "trick", "switcheroo"}:
        if name == "bestow":
            if not attacker.held_item or defender.held_item:
                logs.append("Bestow failed because the item cannot be transferred.")
            else:
                defender.held_item, attacker.held_item = attacker.held_item, None
                logs.append(f"{defender.name.title()} received {defender.held_item.replace('-', ' ')}!")
        else:
            if not attacker.held_item and not defender.held_item:
                logs.append(f"{name.title()} failed because neither Pokémon holds an item.")
            else:
                attacker.held_item, defender.held_item = defender.held_item, attacker.held_item
                logs.append("The Pokémon swapped their held items!")
    elif name == "corrosive-gas":
        if not defender.held_item:
            logs.append("Corrosive Gas failed because the target holds no item.")
        else:
            item = defender.held_item
            defender.consumed_item = item
            defender.held_item = None
            logs.append(f"{defender.name.title()} lost its {item.replace('-', ' ')} to Corrosive Gas!")
    elif name == "recycle":
        if attacker.held_item or not attacker.consumed_item:
            logs.append("Recycle failed because there is no consumed item to recover.")
        else:
            attacker.held_item = attacker.consumed_item
            attacker.consumed_item = None
            logs.append(f"{attacker.name.title()} recycled its {attacker.held_item.replace('-', ' ')}!")
    elif name == "embargo":
        defender.volatile_statuses["embargo"] = 5
        logs.append(f"{defender.name.title()} cannot use its held item for five turns!")
    elif name == "magic-room":
        attacker.battle_effects["magic-room"] = 5
        logs.append("Held items lost their effects in Magic Room!")
    elif name == "teatime":
        attacker_hp, berry_logs, _ = _consume_berry(attacker, attacker_hp)
        logs.extend(berry_logs)
        defender_hp, berry_logs, _ = _consume_berry(defender, defender_hp)
        logs.extend(berry_logs)
        if not logs:
            logs.append("Teatime had no berries to serve.")
    elif name in {"foresight", "odor-sleuth", "miracle-eye"}:
        key = "miracle-eye" if name == "miracle-eye" else "identified"
        defender.volatile_statuses[key] = 1
        logs.append(f"{defender.name.title()} was identified and its evasion is ignored!")
    elif name == "gastro-acid":
        if defender.ability.lower() in {"none", "unknown"}:
            logs.append("Gastro Acid failed because the target has no suppressible ability.")
        else:
            defender.original_ability = defender.original_ability or defender.ability
            defender.ability = "none"
            defender.volatile_statuses["ability-suppressed"] = 1
            logs.append(f"{defender.name.title()}'s ability was suppressed!")
    elif name in {"simple-beam", "doodle"}:
        if name == "simple-beam":
            defender.original_ability = defender.original_ability or defender.ability
            defender.ability = "simple"
            logs.append(f"{defender.name.title()}'s ability became Simple!")
        else:
            attacker.ability = defender.ability
            logs.append(f"{attacker.name.title()} copied the target's ability with Doodle!")
    elif name == "magic-powder":
        defender.types = ["psychic"]
        logs.append(f"{defender.name.title()} became Psychic type!")
    elif name == "psycho-shift":
        if attacker.status is None or defender.status is not None:
            logs.append("Psycho Shift failed because no status can be transferred.")
        else:
            transferred_status = attacker.status
            transfer_move = deepcopy(move)
            transfer_move.ailment = transferred_status
            transfer_move.ailment_chance = 100
            message = maybe_apply_ailment(transfer_move, defender, force_effect=True)
            if defender.status == transferred_status:
                attacker.status = None
                logs.append(f"{attacker.name.title()} transferred {transferred_status} to the target!")
            elif message:
                logs.append(message)
            else:
                logs.append("Psycho Shift failed to transfer the status.")
    elif name == "pain-split":
        shared_hp = (attacker_hp + defender_hp) // 2
        attacker_hp = min(attacker.max_hp, shared_hp)
        defender_hp = min(defender.max_hp, shared_hp)
        logs.append("The Pokémon shared their HP equally!")
    elif name == "speed-swap":
        attacker.stats.speed, defender.stats.speed = defender.stats.speed, attacker.stats.speed
        logs.append("The Pokémon swapped their Speed stats!")
    elif name == "heal-block":
        defender.volatile_statuses["heal-block"] = 5
        logs.append(f"{defender.name.title()} was prevented from healing!")
    elif name == "lunar-blessing":
        if attacker.volatile_statuses.get("heal-block", 0) > 0:
            logs.append(f"{attacker.name.title()} cannot heal while Heal Block is active.")
        else:
            restored = min(max(1, attacker.max_hp // 2), attacker.max_hp - attacker_hp)
            attacker_hp += restored
            attacker.status = None
            logs.append(f"Lunar Blessing restored {restored} HP and cured the user's status!")
    elif name in {"substitute", "shed-tail"}:
        # Substitute costs floor(max HP / 4); Shed Tail costs ceil(max HP / 2).
        if name == "shed-tail":
            cost = max(1, (attacker.max_hp + 1) // 2)
        else:
            cost = max(1, attacker.max_hp // 4)
        if attacker.substitute_hp > 0:
            logs.append("But the user already has a substitute.")
        elif attacker_hp <= cost:
            logs.append("But the user lacks enough HP to create a substitute.")
        elif name == "shed-tail" and not attacker_party.alive_indices(exclude=attacker_idx[0]):
            logs.append("Shed Tail failed because there is no available replacement.")
        else:
            attacker_hp -= cost
            attacker.substitute_hp = cost
            logs.append(f"{attacker.name.title()} created a substitute with {cost} HP!")
            if name == "shed-tail":
                # Shed Tail only passes the substitute to the replacement; the
                # user's stat stages are NOT transferred (unlike Baton Pass).
                substitute_hp = attacker.substitute_hp
                attacker_idx[0], attacker_hp, switch_logs, switched = _force_switch(
                    attacker_party, attacker_idx[0], reason=SWITCH_PIVOT,
                    opponent=defender, active_hp=attacker_hp
                )
                logs.extend(switch_logs)
                if switched:
                    attacker = attacker_party.pokemon_at(attacker_idx[0])
                    attacker.substitute_hp = substitute_hp
    elif name == BATON_PASS_MOVE:
        # Baton Pass transfers stat stages and a defined set of volatile effects
        # (Substitute, Ingrain, Leech Seed, ...) to the replacement. Permanent
        # status and non-transferable volatiles stay on the outgoing Pokémon.
        # The state is collected here (independent copies) and applied inside
        # switch_member *before* entry hazards / entry abilities, so Sticky Web
        # and Imposter resolve after the transfer per the target generation.
        transferred_volatile = {
            key: value
            for key, value in attacker.volatile_statuses.items()
            if key in BATON_PASS_TRANSFERABLE_VOLATILES
        }
        baton_pass = BatonPassState(
            stat_stages=dict(attacker.stat_stages),
            substitute_hp=attacker.substitute_hp,
            volatiles=dict(transferred_volatile),
        )
        attacker_idx[0], attacker_hp, switch_logs, switched = _force_switch(
            attacker_party, attacker_idx[0], reason=SWITCH_BATON_PASS,
            opponent=defender, active_hp=attacker_hp, baton_pass=baton_pass,
        )
        logs.extend(switch_logs)
        if switched:
            logs.append("Baton Pass transferred the user's stat stages and effects!")
    elif name in {"healing-wish", "lunar-dance"}:
        candidates = attacker_party.alive_indices(exclude=attacker_idx[0])
        if not candidates:
            logs.append(f"{name.replace('-', ' ').title()} failed because there is no available replacement.")
        else:
            attacker_idx[0], attacker_hp, switch_logs = _switch_active(
                attacker_party, attacker_idx[0], candidates[0], reason=SWITCH_PIVOT,
                opponent=defender, active_hp=0
            )
            logs.extend(switch_logs)
            attacker = attacker_party.pokemon_at(attacker_idx[0])
            attacker_hp = attacker.max_hp
            attacker.current_hp = attacker.max_hp
            attacker.status = None
            if name == "lunar-dance":
                for candidate in attacker.moves:
                    candidate.current_pp = candidate.pp
            logs.append("The replacement was fully healed" + (" and its PP was restored!" if name == "lunar-dance" else "!"))
    elif name == "revival-blessing":
        # Revival Blessing is a revival mechanic, not a switch: it directly
        # updates the fainted member's persistent current_hp (and refreshes the
        # engine-compat reserves view).
        fainted = [
            idx for idx in range(len(attacker_party))
            if idx != attacker_idx[0] and attacker_party.hp_at(idx) <= 0
        ]
        if not fainted:
            logs.append("Revival Blessing failed because no reserve Pokémon has fainted.")
        else:
            revived = attacker_party.pokemon_at(fainted[0])
            revived.current_hp = max(1, revived.max_hp // 2)
            attacker_party.rebuild_reserves()
            logs.append(f"{revived.name.title()} was revived with {revived.current_hp} HP!")
    elif name in FORCE_TARGET_SWITCH_MOVES:
        defender_idx[0], defender_hp, switch_logs, switched = _force_switch(
            defender_party, defender_idx[0], reason=SWITCH_FORCED,
            opponent=attacker, active_hp=defender_hp
        )
        logs.extend(switch_logs)
        defender = defender_party.pokemon_at(defender_idx[0])
    elif name in STATUS_THEN_SWITCH_USER_MOVES:
        # Parting Shot lowers the target's Attack and Special Attack, then the
        # user switches out (if it still has a conscious reserve). The stat
        # changes come from the local PokéAPI data, not hardcoded values.
        changes = dict(move.stat_changes) if move.stat_changes else {"attack": -1, "sp_attack": -1}
        logs.extend(
            _custom_stat_changes(attacker, defender, move, changes, "target")
        )
        attacker_idx[0], attacker_hp, switch_logs, switched = _force_switch(
            attacker_party, attacker_idx[0], reason=SWITCH_PIVOT,
            opponent=defender, active_hp=attacker_hp
        )
        logs.extend(switch_logs)
        attacker = attacker_party.pokemon_at(attacker_idx[0])
    elif name in {"spikes", "toxic-spikes", "stealth-rock", "sticky-web"}:
        maximum = {"spikes": 3, "toxic-spikes": 2}.get(name, 1)
        layers = int(defender.side_conditions.get(name, 0) or 0)
        if layers >= maximum:
            logs.append(f"{name.replace('-', ' ').title()} cannot add another layer.")
        else:
            defender.side_conditions[name] = layers + 1
            logs.append(f"{name.replace('-', ' ').title()} was scattered around the target's side ({layers + 1}/{maximum}).")
    elif name == "court-change":
        attacker.side_conditions, defender.side_conditions = defender.side_conditions, attacker.side_conditions
        logs.append("Court Change swapped the side conditions!")
    elif name == "shadow-shed":
        attacker.battle_effects.pop("screens", None)
        attacker.battle_effects.pop("safeguard", None)
        logs.append("Shadow Shed removed screens and Safeguard from the field!")
    elif name == "shadow-sky":
        attacker.battle_effects["weather"] = {"name": "shadow-sky", "turns": 5}
        logs.append("A Shadow Sky began to rage!")
    elif name in {"shadow-down", "shadow-mist"}:
        changes = {"defense": -2} if name == "shadow-down" else {"evasion": -2}
        logs.extend(_custom_stat_changes(attacker, defender, move, changes, "target"))
    elif name == "shadow-panic":
        if defender.status is None and "confusion" not in defender.volatile_statuses:
            defender.volatile_statuses["confusion"] = random.randint(2, 5)
            logs.append(f"{defender.name.title()} became confused by Shadow Panic!")
        else:
            logs.append("Shadow Panic could not confuse the target.")
    elif name == "octolock":
        defender.volatile_statuses["octolock"] = 1
        defender.volatile_statuses["escape-prevention"] = 1
        logs.append(f"{defender.name.title()} was trapped by Octolock!")
    elif name == "electrify":
        defender.volatile_statuses["electrify"] = 1
        logs.append(f"{defender.name.title()}'s next move will become Electric type!")
    elif name == "ion-deluge":
        attacker.battle_effects["ion-deluge"] = 1
        logs.append("Normal moves will become Electric type for the rest of the turn!")
    elif name == "powder":
        defender.volatile_statuses["powder"] = 1
        logs.append(f"{defender.name.title()} was covered in explosive powder!")
    elif name == "fairy-lock":
        attacker.volatile_statuses["fairy-lock"] = 2
        defender.volatile_statuses["fairy-lock"] = 2
        logs.append("Fairy Lock prevents all Pokémon from switching next turn!")
    elif name == "magnet-rise":
        attacker.volatile_statuses["magnet-rise"] = 5
        logs.append(f"{attacker.name.title()} levitated with Magnet Rise!")
    elif name == "lucky-chant":
        attacker.battle_effects["lucky-chant"] = 5
        logs.append("Lucky Chant prevents opposing critical hits!")
    elif name in {"crafty-shield", "mat-block", "quick-guard", "wide-guard"}:
        if name == "mat-block" and attacker.turns_active > 0:
            logs.append("Mat Block failed because the user did not just enter battle.")
        else:
            attacker.volatile_statuses[name] = 1
            logs.append(f"{name.replace('-', ' ').title()} protected the user's side!")
    elif name in {"destiny-bond", "grudge", "magic-coat", "snatch"}:
        attacker.volatile_statuses[name] = 1
        logs.append(f"{attacker.name.title()} prepared {name.replace('-', ' ').title()}!")
    elif name in {"follow-me", "rage-powder"}:
        attacker.volatile_statuses["redirection"] = 1
        logs.append(f"{attacker.name.title()} became the center of attention!")
    elif name == "spotlight":
        defender.volatile_statuses["redirection"] = 1
        logs.append(f"{defender.name.title()} became the spotlight's target!")
    elif name == "helping-hand":
        attacker.volatile_statuses["helping-hand"] = 1
        logs.append(f"{attacker.name.title()} received a Helping Hand power boost!")
    elif name == "dragon-cheer":
        increase = 2 if "dragon" in attacker.types else 1
        attacker.volatile_statuses["critical-stage"] = min(
            3, attacker.volatile_statuses.get("critical-stage", 0) + increase
        )
        logs.append(f"Dragon Cheer raised {attacker.name.title()}'s critical-hit ratio by {increase} stages!")
    elif name == "mind-reader":
        defender.volatile_statuses["lock-on"] = 2
        logs.append(f"{attacker.name.title()} took careful aim at {defender.name.title()}!")
    elif name == "memento":
        # Memento sharply lowers the target's Attack and Special Attack, then
        # the user faints to make room for a teammate.
        logs.extend(
            _custom_stat_changes(
                attacker, defender, move,
                {"attack": -2, "sp_attack": -2}, "target",
            )
        )
        attacker_hp = 0
        logs.append(f"{attacker.name.title()} fainted after using Memento!")
    elif name == "strength-sap":
        # Strength Sap lowers the target's Attack by one stage and heals the
        # user by the target's Attack stat (including stage modifiers).
        logs.extend(
            _custom_stat_changes(attacker, defender, move, {"attack": -1}, "target")
        )
        target_attack = int(defender.stats.attack * stage_multiplier(defender.stat_stages["attack"]))
        if attacker.volatile_statuses.get("heal-block", 0) > 0:
            logs.append(f"{attacker.name.title()} couldn't recover HP because of Heal Block.")
        else:
            restored = min(max(1, target_attack), attacker.max_hp - attacker_hp)
            if restored > 0:
                attacker_hp += restored
                logs.append(f"{attacker.name.title()} drained {restored} HP from the target's strength!")
    elif name == "tar-shot":
        # Tar Shot lowers the target's Speed and coats it in tar so that
        # Fire-type moves deal double damage until it switches out.
        logs.extend(
            _custom_stat_changes(attacker, defender, move, {"speed": -1}, "target")
        )
        defender.volatile_statuses["tar-shot"] = 1
        logs.append(f"{defender.name.title()} was coated in tar; Fire moves will be super effective!")
    elif name == "defog":
        # Defog lowers the target's evasion and removes the target's side of
        # entry hazards and its field of screens.
        logs.extend(
            _custom_stat_changes(attacker, defender, move, {"evasion": -1}, "target")
        )
        for hazard in ("spikes", "toxic-spikes", "stealth-rock", "sticky-web"):
            if defender.side_conditions.pop(hazard, None) is not None:
                logs.append(f"The {hazard.replace('-', ' ')} were blown away!")
        screens = defender.battle_effects.get("screens")
        if isinstance(screens, dict) and screens:
            defender.battle_effects["screens"] = {}
            logs.append("The protective screens were blown away!")
    elif name == "flower-shield":
        # Flower Shield raises the Defense of every Grass-type Pokémon on the
        # field, not just the user.
        boosted = False
        for pokemon in (attacker, defender):
            if "grass" in pokemon.types:
                logs.extend(
                    _custom_stat_changes(attacker, pokemon, move, {"defense": 1}, "target")
                )
                boosted = True
        if not boosted:
            logs.append("Flower Shield had no Grass-type Pokémon to protect.")
    elif name in {"doom-desire", "future-sight"}:
        # These are damaging moves handled earlier in _perform_attack; they
        # should never reach this status-only path. Kept as a safety net.
        return None
    else:
        return None
    return attacker_hp, defender_hp, logs



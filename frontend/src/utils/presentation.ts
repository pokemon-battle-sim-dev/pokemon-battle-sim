// Battle presentation helpers: derive the currently-visible active Pokémon
// ("presentation state") from the canonical battle state plus event snapshots.
//
// Each BattleEvent already carries a full snapshot of both sides' HP, status,
// stat stages, volatile statuses, substitute HP and active species at the
// moment it was recorded (see src/battle_events.py). The final event equals the
// authoritative end-of-turn state, so replaying snapshots in sequence converges
// exactly on the real state — no client-side guessing of damage/status.

import type { BattleEvent, BattleStateResponse, TeamMemberInfo } from "../types";

export interface ActiveView {
  name: string; // active species name
  species: string; // sprite key (transform-aware)
  current_hp: number;
  max_hp: number;
  status: string | null;
  stat_stages: Record<string, number>;
  volatile_statuses: Record<string, number>;
  substitute_hp: number;
}

export interface Presentation {
  player: ActiveView;
  opponent: ActiveView;
}

export function fromMember(m: TeamMemberInfo): ActiveView {
  // ``name`` keeps the original identity (still "ditto" after Transform) while
  // ``species`` is the sprite key reflecting a post-Transform form (Ditto ->
  // target). Fall back to ``name`` for older payloads without the field.
  return {
    name: m.name,
    species: m.species ?? m.name,
    current_hp: m.current_hp,
    max_hp: m.max_hp,
    status: m.status,
    stat_stages: { ...m.stat_stages },
    volatile_statuses: { ...m.volatile_statuses },
    substitute_hp: m.substitute_hp,
  };
}

export function initialPresentation(state: BattleStateResponse): Presentation {
  return {
    player: fromMember(state.player_active),
    opponent: fromMember(state.opponent_active),
  };
}

/** Apply one played event's snapshot to the given side's active view. */
export function applyEvent(view: ActiveView, side: "player" | "opponent", ev: BattleEvent): ActiveView {
  const isPlayer = side === "player";
  const name = isPlayer ? ev.name_player : ev.name_opponent;
  const species = isPlayer ? ev.species_player : ev.species_opponent;
  const hp = isPlayer ? ev.hp_player : ev.hp_opponent;
  const maxHp = isPlayer ? ev.max_hp_player : ev.max_hp_opponent;
  const stages = isPlayer ? ev.stat_player : ev.stat_opponent;
  const volatile = isPlayer ? ev.volatile_status_player : ev.volatile_status_opponent;
  const substitute = isPlayer ? ev.substitute_hp_player : ev.substitute_hp_opponent;
  return {
    name: name ?? view.name,
    species: species ?? view.species,
    current_hp: hp ?? view.current_hp,
    max_hp: maxHp ?? view.max_hp,
    // status is authoritative at snapshot time: null means "no status".
    status: isPlayer ? ev.status_player : ev.status_opponent,
    stat_stages: stages ?? view.stat_stages,
    volatile_statuses: volatile ?? view.volatile_statuses,
    substitute_hp: substitute ?? view.substitute_hp,
  };
}

/**
 * Merge a presentation view back into a full ``TeamMemberInfo`` for the card.
 * Static fields (types, ability, level, moves) come from the matching team
 * member; dynamic fields come from the view. ``name`` stays the original
 * identity (Ditto keeps its name) while ``species`` drives the sprite key so a
 * transformed form is rendered (not reverted to Ditto).
 */
export function mergeActive(
  canonicalActive: TeamMemberInfo,
  team: TeamMemberInfo[],
  view: ActiveView
): TeamMemberInfo {
  const base = team.find((m) => m.name === view.name) ?? canonicalActive;
  return {
    ...base,
    name: view.name,
    species: view.species,
    current_hp: view.current_hp,
    max_hp: view.max_hp,
    fainted: view.current_hp <= 0,
    status: view.status,
    stat_stages: view.stat_stages,
    volatile_statuses: view.volatile_statuses,
    substitute_hp: view.substitute_hp,
  };
}

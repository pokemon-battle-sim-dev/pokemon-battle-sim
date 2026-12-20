// Bridge between the Daily Challenge data model and the browser battle engine.
//
// The Daily Challenge reuses the local engine and the battle presentation
// helpers, but never installs the MCTS opponent picker used by LocalBattlePage.
// Keeping the snapshot + state projection here leaves the shared local/online
// pages untouched.

import type { BattleSnapshot } from "../battle/runtime/contracts";
import type {
  BattleEvent,
  BattleStateResponse,
  BuiltPokemon,
  MoveInfo,
  TeamEntryInput,
  TeamMemberInfo,
} from "../types";
import type { DailyBoss, DailyInfo } from "./dailyChallenge";

function cloneEntry(entry: TeamEntryInput): TeamEntryInput {
  return {
    ...entry,
    pokemon: {
      ...entry.pokemon,
      types: [...entry.pokemon.types],
      stats: { ...entry.pokemon.stats },
      moves: entry.pokemon.moves.map((move) => ({ ...move, effect_entries: [...(move.effect_entries ?? [])] })),
    },
  };
}

/** Deep-clone entries so the engine never shares arrays with React state. */
export function cloneTeamEntries(entries: TeamEntryInput[]): TeamEntryInput[] {
  return entries.map(cloneEntry);
}

/**
 * Fresh Daily snapshot: the player's team (capped to today's Boss team size)
 * versus today's Boss entries. Determinism comes from the caller's engine seed,
 * which is `info.battleSeed` — retries start from this same snapshot + seed.
 */
export function createDailySnapshot(
  info: DailyInfo,
  playerTeam: TeamEntryInput[],
  boss: DailyBoss,
  mode: "fast" | "normal" = "normal"
): BattleSnapshot {
  const maxPlayer = info.tier.teamSize;
  return {
    battle_id: `daily-${info.dayKey}-${crypto.randomUUID()}`,
    status: "waiting_for_action",
    mode,
    turn_count: 0,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    player_team: cloneTeamEntries(playerTeam.slice(0, maxPlayer)),
    opponent_team: cloneTeamEntries(boss.entries),
    events: [],
    last_sequence: -1,
    environment: {},
  };
}

// The two helpers below mirror LocalBattlePage's projections. They translate a
// runtime snapshot into the wire-shaped team members the shared battle cards
// and selectors expect, including last-event overrides for HP / status / stages.

export function toMemberInfo(entry: TeamEntryInput, override?: Partial<TeamMemberInfo>): TeamMemberInfo {
  const p = entry.pokemon;
  const currentHp = override?.current_hp ?? p.current_hp ?? p.max_hp;
  const moves: MoveInfo[] = (p.moves ?? []).map((m) => ({
    name: m.name,
    current_pp: m.current_pp ?? m.pp ?? 15,
    pp: m.pp ?? 15,
    move_type: m.move_type ?? "normal",
    power: m.power ?? 0,
    accuracy: m.accuracy ?? 100,
    damage_class: m.damage_class ?? "physical",
    effect_chance: m.effect_chance ?? null,
    effect_entries: m.effect_entries ?? [],
    priority: m.priority ?? 0,
    ailment: m.ailment ?? null,
    ailment_chance: null,
    stat_changes: m.stat_changes ?? {},
  }));
  const transformedInto =
    override?.transformed_into ?? (p as unknown as { transformed_into?: string | null }).transformed_into ?? null;
  return {
    id: entry.id,
    name: p.name,
    species: override?.species ?? transformedInto ?? p.name,
    transformed_into: transformedInto,
    level: p.level ?? 50,
    ability: p.ability ?? "none",
    current_hp: currentHp,
    max_hp: p.max_hp,
    fainted: currentHp <= 0,
    status: override?.status ?? p.status ?? null,
    types: p.types ?? ["normal"],
    stat_stages:
      override?.stat_stages ?? (p as unknown as { stat_stages?: Record<string, number> }).stat_stages ?? {},
    substitute_hp:
      override?.substitute_hp ?? (p as unknown as { substitute_hp?: number }).substitute_hp ?? 0,
    volatile_statuses:
      override?.volatile_statuses ??
      (p as unknown as { volatile_statuses?: Record<string, number> }).volatile_statuses ??
      {},
    moves,
  };
}

function lastEvent(snapshot: BattleSnapshot): BattleEvent | undefined {
  return snapshot.events[snapshot.events.length - 1];
}

/** Project a runtime snapshot into the shared BattleStateResponse shape. */
export function buildDailyStateResponse(
  snapshot: BattleSnapshot,
  mode: "fast" | "normal"
): BattleStateResponse {
  const last = lastEvent(snapshot);
  const playerTeam = snapshot.player_team.map((entry, idx) =>
    idx === snapshot.player_idx
      ? toMemberInfo(entry, {
          current_hp: last?.hp_player ?? entry.pokemon.current_hp ?? entry.pokemon.max_hp,
          species: last?.species_player ?? undefined,
          status: last?.status_player ?? entry.pokemon.status ?? null,
          stat_stages: last?.stat_player ?? undefined,
          volatile_statuses: last?.volatile_status_player ?? undefined,
          substitute_hp: last?.substitute_hp_player ?? undefined,
        })
      : toMemberInfo(entry)
  );
  const opponentTeam = snapshot.opponent_team.map((entry, idx) =>
    idx === snapshot.opponent_idx
      ? toMemberInfo(entry, {
          current_hp: last?.hp_opponent ?? entry.pokemon.current_hp ?? entry.pokemon.max_hp,
          species: last?.species_opponent ?? undefined,
          status: last?.status_opponent ?? entry.pokemon.status ?? null,
          stat_stages: last?.stat_opponent ?? undefined,
          volatile_statuses: last?.volatile_status_opponent ?? undefined,
          substitute_hp: last?.substitute_hp_opponent ?? undefined,
        })
      : toMemberInfo(entry)
  );
  const playerActive = playerTeam[snapshot.player_idx] ?? playerTeam[0];
  const opponentActive = opponentTeam[snapshot.opponent_idx] ?? opponentTeam[0];
  const needsSwitch = snapshot.status === "waiting_for_switch";
  const hasAliveReserve = playerTeam.some((m, i) => i !== snapshot.player_idx && !m.fainted);

  return {
    battle_id: snapshot.battle_id,
    status: snapshot.status,
    mode,
    turn_count: snapshot.turn_count,
    winner: snapshot.winner,
    player_idx: snapshot.player_idx,
    opponent_idx: snapshot.opponent_idx,
    needs_switch: needsSwitch,
    available_actions: {
      move: !snapshot.winner && !needsSwitch,
      switch: !snapshot.winner && hasAliveReserve,
      needs_switch: needsSwitch,
      finished: Boolean(snapshot.winner),
    },
    environment: snapshot.environment ?? {},
    player_team: playerTeam,
    opponent_team: opponentTeam,
    player_active: playerActive,
    opponent_active: opponentActive,
  };
}

/** Small, display-only projection of a Boss entry for hub cards. */
export function bossSummary(pokemon: BuiltPokemon): {
  name: string;
  types: string[];
  ability: string;
  moves: BuiltPokemon["moves"];
  stats: BuiltPokemon["stats"];
} {
  return {
    name: pokemon.name,
    types: pokemon.types,
    ability: pokemon.ability,
    moves: pokemon.moves,
    stats: pokemon.stats,
  };
}

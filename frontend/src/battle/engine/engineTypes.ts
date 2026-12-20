// Shared internal types and tiny pure accessors for the browser battle engine.
// Extracted from `battleEngine.ts` to keep module complexity focused and low.

import type { BattleEvent, BattleStateResponse, TeamEntryInput } from "../../types";
import type { EngineMove, EnginePokemon } from "./damage";
import type { FieldState } from "./moveEffects";

export type Side = "player" | "opponent";

export interface TransformBackup {
  types: string[];
  ability: string;
  stats: EnginePokemon["stats"];
  moves: EngineMove[];
  statStages: Record<string, number>;
}

/** A single battle participant tracked persistently inside its team. */
export interface Combatant {
  side: Side;
  id: string;
  pokemon: EnginePokemon;
  currentHp: number;
  substituteHp: number;
  moves: EngineMove[];
  transformedInto: string | null;
  transformBackup: TransformBackup | null;
  rawEntry: TeamEntryInput;
}

export interface SideState {
  side: Side;
  party: Combatant[];
  activeIdx: number;
  hazards: Record<string, number>;
}

export interface EngineState {
  battleId: string;
  status: BattleStateResponse["status"];
  mode: BattleStateResponse["mode"];
  turnCount: number;
  winner: BattleStateResponse["winner"];
  player: SideState;
  opponent: SideState;
  field: FieldState;
  nextSequence: number;
  events: BattleEvent[];
}

export function activeOf(sideState: SideState): Combatant {
  return sideState.party[sideState.activeIdx] ?? sideState.party[0];
}

export function otherSide(st: EngineState, side: Side): SideState {
  return side === "player" ? st.opponent : st.player;
}

export function sideStateOf(st: EngineState, side: Side): SideState {
  return side === "player" ? st.player : st.opponent;
}

export function emptyEvent(): BattleEvent {
  return {
    type: "",
    actor: null,
    target: null,
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: "",
    hp_player: null,
    hp_opponent: null,
    max_hp_player: null,
    max_hp_opponent: null,
    name_player: null,
    name_opponent: null,
    species_player: null,
    species_opponent: null,
    stat_player: null,
    stat_opponent: null,
    status_player: null,
    status_opponent: null,
    volatile_status_player: null,
    volatile_status_opponent: null,
    substitute_hp_player: null,
    substitute_hp_opponent: null,
    sequence: 0,
    turn: 0,
  };
}

export function cloneMove(m: EngineMove): EngineMove {
  return {
    ...m,
    statChanges: m.statChanges ? { ...m.statChanges } : undefined,
  };
}

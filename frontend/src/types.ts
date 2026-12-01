// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Shared TypeScript types mirroring the FastAPI response DTOs.

export type SessionStatus =
  | "created"
  | "waiting_for_action"
  | "waiting_for_switch"
  | "finished";

export interface MoveInfo {
  name: string;
  current_pp: number;
  pp: number;
  move_type: string;
  power: number;
  accuracy: number;
  damage_class: string;
  effect_chance: number | null;
  effect_entries: string[];
  priority: number;
  ailment: string | null;
  ailment_chance: number | null;
  stat_changes: Record<string, number>;
}

export interface TeamMemberInfo {
  id: string | null;
  name: string;
  species: string;
  transformed_into: string | null;
  level: number;
  ability: string;
  current_hp: number;
  max_hp: number;
  fainted: boolean;
  status: string | null;
  types: string[];
  stat_stages: Record<string, number>;
  substitute_hp: number;
  volatile_statuses: Record<string, number>;
  moves: MoveInfo[];
}

export interface AvailableActions {
  move: boolean;
  switch: boolean;
  needs_switch: boolean;
  finished: boolean;
}

export interface BattleStateResponse {
  battle_id: string;
  status: SessionStatus;
  mode: "fast" | "normal";
  turn_count: number;
  winner: string | null;
  player_idx: number;
  opponent_idx: number;
  needs_switch: boolean;
  available_actions: AvailableActions;
  environment: Record<string, unknown>;
  player_team: TeamMemberInfo[];
  opponent_team: TeamMemberInfo[];
  player_active: TeamMemberInfo;
  opponent_active: TeamMemberInfo;
}

export interface BattleEvent {
  type: string;
  actor: string | null;
  target: string | null;
  move: string | null;
  amount: number | null;
  stat: string | null;
  delta: number | null;
  status: string | null;
  text: string;
  hp_player: number | null;
  hp_opponent: number | null;
  max_hp_player: number | null;
  max_hp_opponent: number | null;
  name_player: string | null;
  name_opponent: string | null;
  species_player: string | null;
  species_opponent: string | null;
  stat_player: Record<string, number> | null;
  stat_opponent: Record<string, number> | null;
  status_player: string | null;
  status_opponent: string | null;
  volatile_status_player: Record<string, number> | null;
  volatile_status_opponent: Record<string, number> | null;
  substitute_hp_player: number | null;
  substitute_hp_opponent: number | null;
  sequence: number;
  turn: number;
}

export interface TurnActionResponse {
  turn: number;
  logs: string[];
  events: BattleEvent[];
  winner: string | null;
  needs_switch: boolean;
  status: SessionStatus;
}

export interface BattleResultResponse {
  battle_id: string;
  status: SessionStatus;
  finished: boolean;
  winner: string | null;
  turn_count: number | null;
  player_alive: number | null;
  opponent_alive: number | null;
}

export interface EventsResponse {
  events: BattleEvent[];
  latest_sequence: number;
}

// --- Pokédex / team building ------------------------------------------------

export interface PokemonProfile {
  id: number;
  name: string;
  weight: number;
  height: number;
  base_experience: number;
  types: string[];
  stats: Record<string, number>;
  abilities: string[];
  hidden_abilities: string[];
  move_names: string[];
  level_up_moves: string[];
}

export interface MoveProfile {
  name: string;
  power: number;
  accuracy: number;
  pp: number;
  current_pp: number;
  move_type: string;
  damage_class: string;
  effect_chance: number | null;
  effect_entries: string[];
  priority?: number;
  ailment?: string | null;
  stat_changes?: Record<string, number>;
  [key: string]: unknown;
}

export interface RecommendedMove extends MoveProfile {
  reason: string;
}

export interface PokedexCatalog {
  names: string[];
  pokemon: Record<string, PokemonProfile>;
  moves: Record<string, MoveProfile>;
  type_chart: Record<string, Record<string, number>>;
  missing_pokemon: string[];
  missing_moves: string[];
}

// ``PokemonBattleData.to_dict()`` shape returned by POST /pokemon/build.
export interface BuiltPokemon {
  name: string;
  level: number;
  types: string[];
  ability: string;
  stats: Record<string, number>;
  max_hp: number;
  current_hp: number;
  moves: MoveProfile[];
  nickname: string | null;
  nature: string;
  base_stats: Record<string, number> | null;
  weight: number;
  sprite_url: string | null;
  status: string | null;
  [key: string]: unknown;
}

export interface TeamEntryInput {
  id: string;
  pokemon: BuiltPokemon;
}

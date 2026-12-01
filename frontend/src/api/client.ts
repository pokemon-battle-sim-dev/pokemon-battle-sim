// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Thin HTTP client for the FastAPI battle API.

import type {
  BattleEvent,
  BattleResultResponse,
  BattleStateResponse,
  BuiltPokemon,
  PokedexCatalog,
  RecommendedMove,
  TeamEntryInput,
  TurnActionResponse,
} from "../types";

const BASE = "/api/v1";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    let detail: { code: string; message: string } = { code: "ERROR", message: res.statusText };
    try {
      const body = await res.json();
      if (body?.detail?.code) detail = body.detail;
    } catch {
      // keep default detail
    }
    throw new ApiError(res.status, detail.code, detail.message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  getPokedex: () => request<PokedexCatalog>("/pokedex"),

  buildPokemon: (body: {
    name: string;
    level?: number;
    nature?: string;
    nickname?: string;
    ability?: string;
    moves?: string[];
    randomize_ivs?: boolean;
    stats_override?: Record<string, number>;
  }) =>
    request<BuiltPokemon>("/pokemon/build", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  recommendMoves: (name: string, style: string) =>
    request<{ style: string; moves: RecommendedMove[]; ability: string }>(
      "/pokemon/recommend",
      { method: "POST", body: JSON.stringify({ name, style }) }
    ),

  statsPreview: (body: {
    name: string;
    nature: string;
    randomize_ivs: boolean;
    custom_stats?: Record<string, number> | null;
    seed?: number | null;
  }) =>
    request<{ stats: Record<string, number>; total: number; max_hp: number }>(
      "/pokemon/stats",
      { method: "POST", body: JSON.stringify(body) }
    ),

  initializeCache: () =>
    request<{ task_id: string; status: string }>("/pokedex/cache/initialize", {
      method: "POST",
    }),

  cacheStatus: () =>
    request<{
      status: string;
      task_id: string | null;
      step: number;
      total_steps: number;
      progress: number;
      message: string;
      completed: boolean;
      error: string | null;
      error_code: string | null;
    }>("/pokedex/cache/status"),

  createBattle: (body: {
    player_team: TeamEntryInput[];
    opponent_team: TeamEntryInput[];
    mode: string;
  }) =>
    request<{ battle_id: string; status: string }>("/battles", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getState: (battleId: string) => request<BattleStateResponse>(`/battles/${battleId}`),

  setMode: (battleId: string, mode: "fast" | "normal") =>
    request<{ battle_id: string; mode: string }>(`/battles/${battleId}/mode`, {
      method: "PATCH",
      body: JSON.stringify({ mode }),
    }),

  submitMove: (battleId: string, moveIndex: number) =>
    request<TurnActionResponse>(`/battles/${battleId}/moves`, {
      method: "POST",
      body: JSON.stringify({ move_index: moveIndex }),
    }),

  submitSwitch: (battleId: string, targetIndex: number) =>
    request<TurnActionResponse>(`/battles/${battleId}/switch`, {
      method: "POST",
      body: JSON.stringify({ target_index: targetIndex }),
    }),

  getEvents: (battleId: string, afterSequence?: number) =>
    request<{ events: BattleEvent[]; latest_sequence: number }>(
      `/battles/${battleId}/events${
        afterSequence != null ? `?after_sequence=${afterSequence}` : ""
      }`
    ),

  getResult: (battleId: string) =>
    request<BattleResultResponse>(`/battles/${battleId}/result`),

  deleteBattle: (battleId: string) =>
    request<void>(`/battles/${battleId}`, { method: "DELETE" }),
};

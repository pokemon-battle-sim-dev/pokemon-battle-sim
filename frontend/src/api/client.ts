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
import type { PublicAccountProfile } from "../data/accountStore";
import { getLanguage } from "../i18n";
import type { PvpForfeitResponse, PvpLobby, RawPvpBattleState } from "./pvpAdapter";
import type {
  TowerActiveResponse,
  TowerConfig,
  TowerNextResponse,
  TowerRecord,
  TowerRetireResponse,
  TowerStartResponse,
} from "../tower/types";

const BASE = "/api/v1";

let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Normalize FastAPI error shapes (object, string, or 422 validation list). */
export function normalizeApiErrorBody(
  body: unknown,
  status: number,
  statusText: string
): { code: string; message: string } {
  const fallback = statusText || `Request failed (${status})`;
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string" && detail) return { code: "ERROR", message: detail };
  if (Array.isArray(detail)) {
    const first = detail[0] as { loc?: unknown; msg?: unknown } | undefined;
    const loc = Array.isArray(first?.loc)
      ? first.loc
          .slice(1)
          .map((part) => String(part))
          .join(".")
      : "";
    const msg = typeof first?.msg === "string" ? first.msg : "Invalid request";
    return { code: "INVALID_REQUEST", message: loc ? `${loc}: ${msg}` : msg };
  }
  if (detail && typeof detail === "object") {
    const detailObj = detail as { code?: unknown; message?: unknown };
    return {
      code: typeof detailObj.code === "string" ? detailObj.code : "ERROR",
      message: typeof detailObj.message === "string" ? detailObj.message : fallback,
    };
  }
  return { code: "ERROR", message: fallback };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  });
  if (!res.ok) {
    let detail: { code: string; message: string } = {
      code: "ERROR",
      message: res.statusText || `Request failed (${res.status})`,
    };
    try {
      const body = await res.json();
      detail = normalizeApiErrorBody(body, res.status, res.statusText);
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
      { method: "POST", body: JSON.stringify({ name, style, lang: getLanguage() }) }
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
      body: JSON.stringify({ ...body, lang: getLanguage() }),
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

  // ---- PvP lobbies (private invite-code battles) ----
  createPvpLobby: (team: TeamEntryInput[]) =>
    request<PvpLobby>("/pvp/lobbies", {
      method: "POST",
      body: JSON.stringify({ team }),
    }),

  getPvpLobby: (code: string) =>
    request<PvpLobby>(`/pvp/lobbies/${encodeURIComponent(code)}`),

  joinPvpLobby: (code: string, team: TeamEntryInput[]) =>
    request<PvpLobby>(`/pvp/lobbies/${encodeURIComponent(code)}/join`, {
      method: "POST",
      body: JSON.stringify({ team }),
    }),

  getPvpBattle: (battleId: string) =>
    request<RawPvpBattleState>(`/battles/${encodeURIComponent(battleId)}`),

  getPvpEvents: (battleId: string, afterSequence?: number) =>
    request<{ events: BattleEvent[]; latest_sequence: number }>(
      `/battles/${encodeURIComponent(battleId)}/events${
        afterSequence != null ? `?after_sequence=${afterSequence}` : ""
      }`
    ),

  submitPvpMove: (battleId: string, moveIndex: number) =>
    request<unknown>(`/battles/${encodeURIComponent(battleId)}/moves`, {
      method: "POST",
      body: JSON.stringify({ move_index: moveIndex }),
    }),

  submitPvpSwitch: (battleId: string, targetIndex: number) =>
    request<unknown>(`/battles/${encodeURIComponent(battleId)}/switch`, {
      method: "POST",
      body: JSON.stringify({ target_index: targetIndex }),
    }),

  forfeitPvpBattle: (battleId: string) =>
    request<PvpForfeitResponse>(`/pvp/battles/${encodeURIComponent(battleId)}/forfeit`, {
      method: "POST",
    }),

  // ---- Trainer accounts (server-side register/login/JWT + cross-device sync) ----
  register: (body: { username: string; password: string; displayName?: string }) =>
    request<{ token: string; profile: PublicAccountProfile }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  login: (body: { username: string; password: string }) =>
    request<{ token: string; profile: PublicAccountProfile }>("/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getMe: () => request<PublicAccountProfile>("/account"),

  updateProfile: (patch: Record<string, unknown>) =>
    request<PublicAccountProfile>("/account", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  savePokemon: (body: { label: string; side: string; pokemon: BuiltPokemon }) =>
    request<PublicAccountProfile>("/account/pokemon", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deletePokemon: (id: string) =>
    request<PublicAccountProfile>(`/account/pokemon/${id}`, { method: "DELETE" }),

  saveTeam: (body: { name: string; side: string; entries: TeamEntryInput[] }) =>
    request<PublicAccountProfile>("/account/teams", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateTeam: (
    id: string,
    patch: { name?: string; side?: string; entries?: TeamEntryInput[] }
  ) =>
    request<PublicAccountProfile>(`/account/teams/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  duplicateTeam: (id: string) =>
    request<PublicAccountProfile>(`/account/teams/${id}/duplicate`, { method: "POST" }),

  deleteTeam: (id: string) =>
    request<PublicAccountProfile>(`/account/teams/${id}`, { method: "DELETE" }),

  recordBattle: (body: Record<string, unknown>) =>
    request<PublicAccountProfile>("/account/battles", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deleteBattleHistory: (id: string) =>
    request<PublicAccountProfile>(`/account/battles/${id}`, { method: "DELETE" }),

  // ---- Battle Tower (server-authoritative climb) ----
  getTowerConfig: () => request<TowerConfig>("/tower/config"),

  getTowerRecord: () => request<TowerRecord>("/tower/record"),

  getTowerActive: () => request<TowerActiveResponse>("/tower/runs/active"),

  startTowerRun: (team: TeamEntryInput[]) =>
    request<TowerStartResponse>("/tower/runs", {
      method: "POST",
      body: JSON.stringify({ team }),
    }),

  advanceTowerRun: (runId: string, floorResult: "won" | "lost", floor?: number) =>
    request<TowerNextResponse>(`/tower/runs/${encodeURIComponent(runId)}/next`, {
      method: "POST",
      body: JSON.stringify(floor === undefined ? { floorResult } : { floorResult, floor }),
    }),

  retireTowerRun: (runId: string) =>
    request<TowerRetireResponse>(`/tower/runs/${encodeURIComponent(runId)}/retire`, {
      method: "POST",
      body: "{}",
    }),
};

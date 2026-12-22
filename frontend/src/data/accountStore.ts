// Trainer Account Store backed by the server-side accounts API.
//
// Accounts, saved Pokémon, saved teams, and battle history now live server-side
// (SQLite + JWT auth) so they survive a backend restart and sync across devices.
// This module keeps the same `AccountStore` interface the React context and
// components already use, and only swaps the IndexedDB persistence for HTTP.
//
// The short-lived JWT is held in memory (`api`'s module state) and mirrored to
// `localStorage` so a page reload can rehydrate the session.

import type { BattleEvent, BuiltPokemon, TeamEntryInput, TeamMemberInfo } from "../types";
import { api, ApiError, getAuthToken, setAuthToken } from "../api/client";

const TOKEN_KEY = "pokemon-battle:auth-token";

export interface SavedPokemonRecord {
  id: string;
  label: string;
  side: "player" | "opponent" | "any";
  pokemon: BuiltPokemon;
  savedAt: number;
}

export interface SavedTeamRecord {
  id: string;
  name: string;
  side: "player" | "opponent";
  entries: TeamEntryInput[];
  savedAt: number;
}

export interface BattleSummarySnapshot {
  events: BattleEvent[];
  playerTeam: TeamMemberInfo[];
  opponentTeam: TeamMemberInfo[];
  aiBadge?: string | null;
}

export type BattleHistoryCategory = "local" | "online" | "tower" | "pvp";

export interface BattleHistoryRecord {
  id: string;
  endedAt: number;
  winner: string;
  turnCount: number;
  mode: "local" | "online";
  category?: BattleHistoryCategory;
  aiDifficulty?: string;
  playerTeamNames: string[];
  opponentTeamNames: string[];
  summarySnapshot?: BattleSummarySnapshot;
}

function compactMember(member: TeamMemberInfo): TeamMemberInfo {
  return {
    ...member,
    types: [...member.types],
    stat_stages: { ...member.stat_stages },
    volatile_statuses: { ...member.volatile_statuses },
    moves: (member.moves ?? []).map((m) => ({
      ...m,
      effect_entries: [],
    })),
  };
}

function compactSummarySnapshot(snapshot?: BattleSummarySnapshot): BattleSummarySnapshot | undefined {
  if (!snapshot) return undefined;
  return {
    events: snapshot.events.map((ev) => ({ ...ev })),
    playerTeam: snapshot.playerTeam.map(compactMember),
    opponentTeam: snapshot.opponentTeam.map(compactMember),
    aiBadge: snapshot.aiBadge ?? null,
  };
}

export interface AccountCustomization {
  displayName?: string;
  bio?: string;
  avatarSpecies?: string;
  bannerColor?: string;
  favoriteType?: string;
  equippedTitle?: string;
}

export interface AccountProfile {
  username: string;
  displayName: string;
  bio?: string;
  avatarSpecies?: string;
  bannerColor?: string;
  favoriteType?: string;
  equippedTitle?: string;
  createdAt: number;
  savedPokemon: SavedPokemonRecord[];
  savedTeams: SavedTeamRecord[];
  battleHistory: BattleHistoryRecord[];
}

export type PublicAccountProfile = AccountProfile;

function persistToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage restrictions; the in-memory token still works this session
  }
}

function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export interface AccountStore {
  register(username: string, password: string, displayName?: string): Promise<PublicAccountProfile>;
  login(username: string, password: string): Promise<PublicAccountProfile>;
  logout(): void;
  getActiveProfile(): Promise<PublicAccountProfile | null>;
  updateProfile(patch: AccountCustomization): Promise<PublicAccountProfile>;
  savePokemon(
    label: string,
    pokemon: BuiltPokemon,
    side?: "player" | "opponent" | "any"
  ): Promise<PublicAccountProfile>;
  deletePokemon(id: string): Promise<PublicAccountProfile>;
  saveTeam(
    name: string,
    entries: TeamEntryInput[],
    side: "player" | "opponent"
  ): Promise<PublicAccountProfile>;
  updateTeam(
    id: string,
    patch: { name?: string; entries?: TeamEntryInput[]; side?: "player" | "opponent" }
  ): Promise<PublicAccountProfile>;
  duplicateTeam(id: string): Promise<PublicAccountProfile>;
  renameTeam(id: string, name: string): Promise<PublicAccountProfile>;
  deleteTeam(id: string): Promise<PublicAccountProfile>;
  recordBattle(entry: Omit<BattleHistoryRecord, "id">): Promise<PublicAccountProfile | null>;
  deleteBattleHistory(id: string): Promise<PublicAccountProfile>;
}

export function createAccountStore(): AccountStore {
  // Rehydrate any persisted token so a page reload keeps the session.
  setAuthToken(loadToken());

  const requireAuth = (): void => {
    if (!getAuthToken()) throw new Error("Please sign in to save or manage data.");
  };

  return {
    async register(username, password, displayName) {
      const { token, profile } = await api.register({ username, password, displayName });
      setAuthToken(token);
      persistToken(token);
      return profile;
    },

    async login(username, password) {
      const { token, profile } = await api.login({ username, password });
      setAuthToken(token);
      persistToken(token);
      return profile;
    },

    logout() {
      setAuthToken(null);
      persistToken(null);
    },

    async getActiveProfile() {
      if (!getAuthToken()) return null;
      try {
        return await api.getMe();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          setAuthToken(null);
          persistToken(null);
          return null;
        }
        throw e;
      }
    },

    async updateProfile(patch) {
      requireAuth();
      return api.updateProfile(patch as Record<string, unknown>);
    },

    async savePokemon(label, pokemon, side = "any") {
      requireAuth();
      return api.savePokemon({ label: label.trim() || pokemon.name, side, pokemon });
    },

    async deletePokemon(id) {
      requireAuth();
      return api.deletePokemon(id);
    },

    async saveTeam(name, entries, side) {
      requireAuth();
      return api.saveTeam({
        name: name.trim().slice(0, 48) || `${side} team (${entries.length})`,
        side,
        entries: entries.slice(0, 6).map((e) => ({ id: e.id, pokemon: e.pokemon })),
      });
    },

    async updateTeam(id, patch) {
      requireAuth();
      return api.updateTeam(id, patch);
    },

    async duplicateTeam(id) {
      requireAuth();
      return api.duplicateTeam(id);
    },

    async renameTeam(id, name) {
      requireAuth();
      const nextName = name.trim();
      if (!nextName) return api.getMe();
      return api.updateTeam(id, { name: nextName.slice(0, 48) });
    },

    async deleteTeam(id) {
      requireAuth();
      return api.deleteTeam(id);
    },

    async recordBattle(entry) {
      if (!getAuthToken()) return null;
      try {
        return await api.recordBattle({
          ...entry,
          category: entry.category ?? entry.mode,
          summarySnapshot: compactSummarySnapshot(entry.summarySnapshot),
        });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },

    async deleteBattleHistory(id) {
      requireAuth();
      return api.deleteBattleHistory(id);
    },
  };
}

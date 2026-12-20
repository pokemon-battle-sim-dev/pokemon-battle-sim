// Local-first Trainer Account Store backed by IndexedDB (with in-memory fallback).
//
// Stores salted SHA-256 credentials plus per-account saved Pokémon, saved teams
// (both player & opponent sides), and battle history so everything persists
// offline and online behind a clean repository interface ready for future
// backend sync.

import type { BattleEvent, BuiltPokemon, TeamEntryInput, TeamMemberInfo } from "../types";

const DB_NAME = "pokemon-battle-accounts-v1";
const DB_VERSION = 1;
const STORE_NAME = "accounts";
const ACTIVE_KEY = "pokemon-battle:active-account";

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

export interface BattleHistoryRecord {
  id: string;
  endedAt: number;
  winner: string;
  turnCount: number;
  mode: "local" | "online";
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
  salt: string;
  passwordHash: string;
  createdAt: number;
  savedPokemon: SavedPokemonRecord[];
  savedTeams: SavedTeamRecord[];
  battleHistory: BattleHistoryRecord[];
}

export type PublicAccountProfile = Omit<AccountProfile, "salt" | "passwordHash">;

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined") {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Lightweight deterministic fallback for environments without Web Crypto.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

function normalizeUser(username: string): string {
  return username.trim().toLowerCase();
}

function toPublic(acc: AccountProfile): PublicAccountProfile {
  const { salt: _s, passwordHash: _p, ...rest } = acc;
  return {
    ...rest,
    savedPokemon: [...rest.savedPokemon],
    savedTeams: [...rest.savedTeams],
    battleHistory: [...rest.battleHistory],
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "username" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB open failed"));
  });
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
}

export function createAccountStore(): AccountStore {
  const memory = new Map<string, AccountProfile>();
  let activeUserMem: string | null = null;
  let dbPromise: Promise<IDBDatabase | null> | null = null;

  const getActiveKey = (): string | null => {
    try {
      return localStorage.getItem(ACTIVE_KEY) || activeUserMem;
    } catch {
      return activeUserMem;
    }
  };

  const setActiveKey = (username: string | null): void => {
    activeUserMem = username;
    try {
      if (username) localStorage.setItem(ACTIVE_KEY, username);
      else localStorage.removeItem(ACTIVE_KEY);
    } catch {
      // ignore storage restrictions
    }
  };

  const read = async (username: string): Promise<AccountProfile | null> => {
    const key = normalizeUser(username);
    if (!dbPromise) dbPromise = openDb().catch(() => null);
    const db = await dbPromise;
    if (!db) return memory.get(key) ?? null;
    try {
      return await new Promise<AccountProfile | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve((req.result as AccountProfile) ?? null);
        req.onerror = () => reject(req.error ?? new Error("read failed"));
      });
    } catch {
      return memory.get(key) ?? null;
    }
  };

  const write = async (acc: AccountProfile): Promise<void> => {
    memory.set(acc.username, acc);
    if (!dbPromise) dbPromise = openDb().catch(() => null);
    const db = await dbPromise;
    if (!db) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(acc);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("write failed"));
      });
    } catch {
      // keep in-memory copy
    }
  };

  const requireActive = async (): Promise<AccountProfile> => {
    const key = getActiveKey();
    if (!key) throw new Error("Please sign in to save or manage data.");
    const acc = await read(key);
    if (!acc) throw new Error("Active account not found.");
    return acc;
  };

  return {
    async register(username, password, displayName) {
      const key = normalizeUser(username);
      if (key.length < 2) throw new Error("Username must be at least 2 characters.");
      if (password.length < 4) throw new Error("Password must be at least 4 characters.");
      const existing = await read(key);
      if (existing) throw new Error("Username already exists.");
      const salt = makeId("salt");
      const passwordHash = await sha256Hex(`${salt}:${password}`);
      const acc: AccountProfile = {
        username: key,
        displayName: displayName?.trim() || username.trim(),
        salt,
        passwordHash,
        createdAt: Date.now(),
        savedPokemon: [],
        savedTeams: [],
        battleHistory: [],
      };
      await write(acc);
      setActiveKey(key);
      return toPublic(acc);
    },

    async login(username, password) {
      const key = normalizeUser(username);
      const acc = await read(key);
      if (!acc) throw new Error("Account not found.");
      const hash = await sha256Hex(`${acc.salt}:${password}`);
      if (hash !== acc.passwordHash) throw new Error("Incorrect password.");
      setActiveKey(key);
      return toPublic(acc);
    },

    logout() {
      setActiveKey(null);
    },

    async getActiveProfile() {
      const key = getActiveKey();
      if (!key) return null;
      const acc = await read(key);
      return acc ? toPublic(acc) : null;
    },

    async updateProfile(patch) {
      const acc = await requireActive();
      if (patch.displayName !== undefined) {
        const nextName = patch.displayName.trim();
        if (nextName) acc.displayName = nextName.slice(0, 32);
      }
      if (patch.bio !== undefined) acc.bio = patch.bio.trim().slice(0, 160);
      if (patch.avatarSpecies !== undefined) acc.avatarSpecies = patch.avatarSpecies;
      if (patch.bannerColor !== undefined) acc.bannerColor = patch.bannerColor;
      if (patch.favoriteType !== undefined) acc.favoriteType = patch.favoriteType;
      if (patch.equippedTitle !== undefined) acc.equippedTitle = patch.equippedTitle;
      await write(acc);
      return toPublic(acc);
    },

    async savePokemon(label, pokemon, side = "any") {
      const acc = await requireActive();
      const record: SavedPokemonRecord = {
        id: makeId("mon"),
        label: label.trim() || pokemon.name,
        side,
        pokemon: structuredClone(pokemon),
        savedAt: Date.now(),
      };
      acc.savedPokemon = [record, ...acc.savedPokemon].slice(0, 100);
      await write(acc);
      return toPublic(acc);
    },

    async deletePokemon(id) {
      const acc = await requireActive();
      acc.savedPokemon = acc.savedPokemon.filter((m) => m.id !== id);
      await write(acc);
      return toPublic(acc);
    },

    async saveTeam(name, entries, side) {
      const acc = await requireActive();
      const record: SavedTeamRecord = {
        id: makeId("team"),
        name: name.trim().slice(0, 48) || `${side} team (${entries.length})`,
        side,
        entries: entries.slice(0, 6).map((e) => ({ id: e.id, pokemon: structuredClone(e.pokemon) })),
        savedAt: Date.now(),
      };
      acc.savedTeams = [record, ...acc.savedTeams].slice(0, 50);
      await write(acc);
      return toPublic(acc);
    },

    async updateTeam(id, patch) {
      const acc = await requireActive();
      const exists = acc.savedTeams.some((t) => t.id === id);
      if (!exists) return toPublic(acc);
      acc.savedTeams = acc.savedTeams.map((t) => {
        if (t.id !== id) return t;
        const nextName =
          patch.name !== undefined && patch.name.trim()
            ? patch.name.trim().slice(0, 48)
            : t.name;
        const nextEntries =
          patch.entries !== undefined
            ? patch.entries.slice(0, 6).map((e) => ({ id: e.id, pokemon: structuredClone(e.pokemon) }))
            : t.entries;
        return {
          ...t,
          name: nextName,
          side: patch.side ?? t.side,
          entries: nextEntries,
          savedAt: Date.now(),
        };
      });
      await write(acc);
      return toPublic(acc);
    },

    async duplicateTeam(id) {
      const acc = await requireActive();
      const found = acc.savedTeams.find((t) => t.id === id);
      if (!found) return toPublic(acc);
      const copy: SavedTeamRecord = {
        id: makeId("team"),
        name: `${found.name} (Copy)`,
        side: found.side,
        entries: found.entries.map((e) => ({ id: makeId("entry"), pokemon: structuredClone(e.pokemon) })),
        savedAt: Date.now(),
      };
      acc.savedTeams = [copy, ...acc.savedTeams].slice(0, 50);
      await write(acc);
      return toPublic(acc);
    },

    async renameTeam(id, name) {
      const acc = await requireActive();
      const nextName = name.trim();
      if (!nextName) return toPublic(acc);
      acc.savedTeams = acc.savedTeams.map((t) => (t.id === id ? { ...t, name: nextName.slice(0, 48) } : t));
      await write(acc);
      return toPublic(acc);
    },

    async deleteTeam(id) {
      const acc = await requireActive();
      acc.savedTeams = acc.savedTeams.filter((t) => t.id !== id);
      await write(acc);
      return toPublic(acc);
    },

    async recordBattle(entry) {
      const key = getActiveKey();
      if (!key) return null;
      const acc = await read(key);
      if (!acc) return null;
      const rec: BattleHistoryRecord = {
        id: makeId("hist"),
        ...entry,
        summarySnapshot: compactSummarySnapshot(entry.summarySnapshot),
      };
      acc.battleHistory = [rec, ...acc.battleHistory].slice(0, 50);
      await write(acc);
      return toPublic(acc);
    },
  };
}

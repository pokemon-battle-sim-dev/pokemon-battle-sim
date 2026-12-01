// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { BuiltPokemon, TeamEntryInput } from "../types";
import { newId } from "../utils/format";

/**
 * App-level team-builder state.
 *
 * ``pool`` and ``team`` are lifted out of the page component so navigating
 * between the team page, Pokédex, detail and battle pages never drops a built
 * team. They are also persisted to ``sessionStorage`` (per-tab) so a browser
 * refresh recovers them.
 */

const STORAGE_KEY = "pokemon-battle:team-builder:v1";
const SCHEMA_VERSION = 1;

export interface EditTarget {
  entryId: string;
  source: "pool" | "team";
  pokemon: BuiltPokemon;
}

export interface BuilderState {
  open: boolean;
  // Pre-selected species name (from the Pokédex "去构筑" quick action).
  species: string | null;
  // Full existing build when editing a pool/team member (new build -> null).
  initial: BuiltPokemon | null;
  editTarget: EditTarget | null;
}

const EMPTY_BUILDER: BuilderState = {
  open: false,
  species: null,
  initial: null,
  editTarget: null,
};

interface PersistedState {
  schemaVersion: number;
  pool: TeamEntryInput[];
  team: TeamEntryInput[];
}

interface TeamBuilderStore extends PersistedState {
  hydrated: boolean;
  builder: BuilderState;
  addToPool: (pokemon: BuiltPokemon) => void;
  updatePoolEntry: (entryId: string, pokemon: BuiltPokemon) => void;
  removePoolEntry: (entryId: string) => void;
  addToTeam: (pokemon: BuiltPokemon) => void;
  updateTeamEntry: (entryId: string, pokemon: BuiltPokemon) => void;
  removeTeamEntry: (entryId: string) => void;
  reorderTeam: (from: number, to: number) => void;
  openNewBuilder: (species?: string | null) => void;
  openEditor: (target: EditTarget) => void;
  closeBuilder: () => void;
}

const TeamBuilderContext = createContext<TeamBuilderStore | null>(null);

function loadPersisted(): PersistedState {
  const empty: PersistedState = { schemaVersion: SCHEMA_VERSION, pool: [], team: [] };
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (parsed.schemaVersion !== SCHEMA_VERSION) return empty;
    const pool = Array.isArray(parsed.pool) ? parsed.pool : [];
    const team = Array.isArray(parsed.team) ? parsed.team : [];
    // Sanity: drop entries missing a usable pokemon object.
    const valid = (e: unknown): e is TeamEntryInput =>
      !!e && typeof e === "object" && !!(e as TeamEntryInput).pokemon;
    return { schemaVersion: SCHEMA_VERSION, pool: pool.filter(valid), team: team.filter(valid) };
  } catch {
    return empty;
  }
}

export function TeamBuilderProvider({ children }: { children: ReactNode }) {
  // Load synchronously so the initial render already reflects persisted data
  // (never render an empty state first and overwrite it on hydration).
  const [persisted, setPersisted] = useState<PersistedState>(loadPersisted);
  const [builder, setBuilder] = useState<BuilderState>(EMPTY_BUILDER);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      // Storage full / unavailable: keep in-memory state, do not crash.
    }
  }, [persisted]);

  const addToPool = useCallback((pokemon: BuiltPokemon) => {
    setPersisted((p) => ({ ...p, pool: [...p.pool, { id: newId(), pokemon }] }));
  }, []);

  const updatePoolEntry = useCallback((entryId: string, pokemon: BuiltPokemon) => {
    setPersisted((p) => ({
      ...p,
      pool: p.pool.map((e) => (e.id === entryId ? { ...e, pokemon } : e)),
    }));
  }, []);

  const removePoolEntry = useCallback((entryId: string) => {
    setPersisted((p) => ({ ...p, pool: p.pool.filter((e) => e.id !== entryId) }));
  }, []);

  const addToTeam = useCallback((pokemon: BuiltPokemon) => {
    setPersisted((p) => ({
      ...p,
      team: [...p.team, { id: newId(), pokemon: structuredClone(pokemon) }],
    }));
  }, []);

  const updateTeamEntry = useCallback((entryId: string, pokemon: BuiltPokemon) => {
    setPersisted((p) => ({
      ...p,
      team: p.team.map((e) => (e.id === entryId ? { ...e, pokemon } : e)),
    }));
  }, []);

  const removeTeamEntry = useCallback((entryId: string) => {
    setPersisted((p) => ({ ...p, team: p.team.filter((e) => e.id !== entryId) }));
  }, []);

  const reorderTeam = useCallback((from: number, to: number) => {
    setPersisted((p) => {
      if (from === to || from < 0 || to < 0 || from >= p.team.length || to >= p.team.length) {
        return p;
      }
      const team = [...p.team];
      const [moved] = team.splice(from, 1);
      team.splice(to, 0, moved);
      return { ...p, team };
    });
  }, []);

  const openNewBuilder = useCallback((species?: string | null) => {
    setBuilder({ open: true, species: species ?? null, initial: null, editTarget: null });
  }, []);

  const openEditor = useCallback((target: EditTarget) => {
    setBuilder({
      open: true,
      species: target.pokemon.name,
      initial: target.pokemon,
      editTarget: target,
    });
  }, []);

  const closeBuilder = useCallback(() => {
    setBuilder((b) => ({ ...b, open: false }));
  }, []);

  const value = useMemo<TeamBuilderStore>(
    () => ({
      ...persisted,
      hydrated,
      builder,
      addToPool,
      updatePoolEntry,
      removePoolEntry,
      addToTeam,
      updateTeamEntry,
      removeTeamEntry,
      reorderTeam,
      openNewBuilder,
      openEditor,
      closeBuilder,
    }),
    [
      persisted,
      hydrated,
      builder,
      addToPool,
      updatePoolEntry,
      removePoolEntry,
      addToTeam,
      updateTeamEntry,
      removeTeamEntry,
      reorderTeam,
      openNewBuilder,
      openEditor,
      closeBuilder,
    ]
  );

  return <TeamBuilderContext.Provider value={value}>{children}</TeamBuilderContext.Provider>;
}

export function useTeamBuilder(): TeamBuilderStore {
  const ctx = useContext(TeamBuilderContext);
  if (!ctx) throw new Error("useTeamBuilder must be used within TeamBuilderProvider");
  return ctx;
}

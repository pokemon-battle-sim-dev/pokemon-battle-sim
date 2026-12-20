import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { AiDifficulty } from "../battle/engine/ai";
import type { BuiltPokemon, TeamEntryInput } from "../types";
import { newId } from "../utils/format";

/**
 * App-level team-builder state.
 *
 * Holds both the player's ``team`` and customizable ``opponentTeam`` (capped at
 * 6 Pokémon each), plus the pre-battle ``aiDifficulty`` selection. The legacy
 * separate build pool was removed in favor of direct in-team editing,
 * duplication, and drag-and-drop reordering.
 */

export const MAX_TEAM_SIZE = 6;
const STORAGE_KEY = "pokemon-battle:team-builder:v1";
const SCHEMA_VERSION = 3;
const VALID_AI_TIERS: AiDifficulty[] = ["easy", "normal", "hard", "expert", "mcts"];

export type TeamSide = "player" | "opponent";

export interface EditTarget {
  entryId: string;
  side: TeamSide;
  pokemon: BuiltPokemon;
}

export interface BuilderState {
  open: boolean;
  side: TeamSide;
  // Pre-selected species name (from the Pokédex quick action).
  species: string | null;
  // Full existing build when editing a team member (new build -> null).
  initial: BuiltPokemon | null;
  editTarget: EditTarget | null;
}

const EMPTY_BUILDER: BuilderState = {
  open: false,
  side: "player",
  species: null,
  initial: null,
  editTarget: null,
};

interface PersistedState {
  schemaVersion: number;
  team: TeamEntryInput[];
  opponentTeam: TeamEntryInput[];
  teamName: string;
  opponentTeamName: string;
  linkedTeamId: string | null;
  linkedOpponentTeamId: string | null;
  aiDifficulty: AiDifficulty;
}

interface TeamBuilderStore extends PersistedState {
  hydrated: boolean;
  builder: BuilderState;
  setAiDifficulty: (difficulty: AiDifficulty) => void;
  setTeamName: (name: string, side?: TeamSide) => void;
  setLinkedTeam: (id: string | null, name?: string | null, side?: TeamSide) => void;
  addToTeam: (pokemon: BuiltPokemon, side?: TeamSide) => boolean;
  updateTeamEntry: (entryId: string, pokemon: BuiltPokemon, side?: TeamSide) => void;
  duplicateTeamEntry: (entryId: string, side?: TeamSide) => boolean;
  removeTeamEntry: (entryId: string, side?: TeamSide) => void;
  reorderTeam: (from: number, to: number, side?: TeamSide) => void;
  replaceTeam: (entries: TeamEntryInput[], side?: TeamSide) => void;
  clearTeam: (side?: TeamSide) => void;
  openNewBuilder: (species?: string | null, side?: TeamSide) => void;
  openEditor: (target: EditTarget) => void;
  closeBuilder: () => void;
}

const TeamBuilderContext = createContext<TeamBuilderStore | null>(null);

function validEntry(e: unknown): e is TeamEntryInput {
  return !!e && typeof e === "object" && !!(e as TeamEntryInput).pokemon;
}

function loadPersisted(): PersistedState {
  const empty: PersistedState = {
    schemaVersion: SCHEMA_VERSION,
    team: [],
    opponentTeam: [],
    teamName: "",
    opponentTeamName: "",
    linkedTeamId: null,
    linkedOpponentTeamId: null,
    aiDifficulty: "normal",
  };
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedState> & { pool?: TeamEntryInput[] };
    const team = Array.isArray(parsed.team) ? parsed.team.filter(validEntry).slice(0, MAX_TEAM_SIZE) : [];
    const opponentTeam = Array.isArray(parsed.opponentTeam)
      ? parsed.opponentTeam.filter(validEntry).slice(0, MAX_TEAM_SIZE)
      : [];
    const aiDifficulty: AiDifficulty =
      parsed.aiDifficulty && VALID_AI_TIERS.includes(parsed.aiDifficulty)
        ? parsed.aiDifficulty
        : "normal";
    if (![1, 2, SCHEMA_VERSION].includes(parsed.schemaVersion ?? -1)) return empty;
    return {
      schemaVersion: SCHEMA_VERSION,
      team,
      opponentTeam,
      teamName: typeof parsed.teamName === "string" ? parsed.teamName.slice(0, 48) : "",
      opponentTeamName:
        typeof parsed.opponentTeamName === "string" ? parsed.opponentTeamName.slice(0, 48) : "",
      linkedTeamId: typeof parsed.linkedTeamId === "string" ? parsed.linkedTeamId : null,
      linkedOpponentTeamId:
        typeof parsed.linkedOpponentTeamId === "string" ? parsed.linkedOpponentTeamId : null,
      aiDifficulty,
    };
  } catch {
    return empty;
  }
}

function keyFor(side: TeamSide): "team" | "opponentTeam" {
  return side === "opponent" ? "opponentTeam" : "team";
}

export function TeamBuilderProvider({ children }: { children: ReactNode }) {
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

  const setAiDifficulty = useCallback((difficulty: AiDifficulty) => {
    setPersisted((p) => ({ ...p, aiDifficulty: difficulty }));
  }, []);

  const setTeamName = useCallback((name: string, side: TeamSide = "player") => {
    const trimmed = name.slice(0, 48);
    setPersisted((p) =>
      side === "opponent" ? { ...p, opponentTeamName: trimmed } : { ...p, teamName: trimmed }
    );
  }, []);

  const setLinkedTeam = useCallback(
    (id: string | null, name?: string | null, side: TeamSide = "player") => {
      setPersisted((p) => {
        if (side === "opponent") {
          return {
            ...p,
            linkedOpponentTeamId: id,
            opponentTeamName:
              name !== undefined && name !== null ? name.slice(0, 48) : p.opponentTeamName,
          };
        }
        return {
          ...p,
          linkedTeamId: id,
          teamName: name !== undefined && name !== null ? name.slice(0, 48) : p.teamName,
        };
      });
    },
    []
  );

  const addToTeam = useCallback((pokemon: BuiltPokemon, side: TeamSide = "player"): boolean => {
    let added = false;
    setPersisted((p) => {
      const k = keyFor(side);
      if (p[k].length >= MAX_TEAM_SIZE) return p;
      added = true;
      return {
        ...p,
        [k]: [...p[k], { id: newId(), pokemon: structuredClone(pokemon) }],
      };
    });
    return added;
  }, []);

  const updateTeamEntry = useCallback(
    (entryId: string, pokemon: BuiltPokemon, side: TeamSide = "player") => {
      const k = keyFor(side);
      setPersisted((p) => ({
        ...p,
        [k]: p[k].map((e) => (e.id === entryId ? { ...e, pokemon: structuredClone(pokemon) } : e)),
      }));
    },
    []
  );

  const duplicateTeamEntry = useCallback((entryId: string, side: TeamSide = "player"): boolean => {
    let copied = false;
    setPersisted((p) => {
      const k = keyFor(side);
      const list = p[k];
      if (list.length >= MAX_TEAM_SIZE) return p;
      const idx = list.findIndex((e) => e.id === entryId);
      if (idx < 0) return p;
      const clone: TeamEntryInput = {
        id: newId(),
        pokemon: structuredClone(list[idx].pokemon),
      };
      const next = [...list];
      next.splice(idx + 1, 0, clone);
      copied = true;
      return { ...p, [k]: next };
    });
    return copied;
  }, []);

  const removeTeamEntry = useCallback((entryId: string, side: TeamSide = "player") => {
    const k = keyFor(side);
    setPersisted((p) => ({ ...p, [k]: p[k].filter((e) => e.id !== entryId) }));
  }, []);

  const reorderTeam = useCallback((from: number, to: number, side: TeamSide = "player") => {
    const k = keyFor(side);
    setPersisted((p) => {
      const list = p[k];
      if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
        return p;
      }
      const next = [...list];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return { ...p, [k]: next };
    });
  }, []);

  const replaceTeam = useCallback((entries: TeamEntryInput[], side: TeamSide = "player") => {
    const k = keyFor(side);
    setPersisted((p) => ({ ...p, [k]: entries.slice(0, MAX_TEAM_SIZE) }));
  }, []);

  const clearTeam = useCallback((side: TeamSide = "player") => {
    const k = keyFor(side);
    setPersisted((p) =>
      side === "opponent"
        ? { ...p, [k]: [], opponentTeamName: "", linkedOpponentTeamId: null }
        : { ...p, [k]: [], teamName: "", linkedTeamId: null }
    );
  }, []);

  const openNewBuilder = useCallback((species?: string | null, side: TeamSide = "player") => {
    setBuilder({ open: true, side, species: species ?? null, initial: null, editTarget: null });
  }, []);

  const openEditor = useCallback((target: EditTarget) => {
    setBuilder({
      open: true,
      side: target.side,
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
      setAiDifficulty,
      setTeamName,
      setLinkedTeam,
      addToTeam,
      updateTeamEntry,
      duplicateTeamEntry,
      removeTeamEntry,
      reorderTeam,
      replaceTeam,
      clearTeam,
      openNewBuilder,
      openEditor,
      closeBuilder,
    }),
    [
      persisted,
      hydrated,
      builder,
      setAiDifficulty,
      setTeamName,
      setLinkedTeam,
      addToTeam,
      updateTeamEntry,
      duplicateTeamEntry,
      removeTeamEntry,
      reorderTeam,
      replaceTeam,
      clearTeam,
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

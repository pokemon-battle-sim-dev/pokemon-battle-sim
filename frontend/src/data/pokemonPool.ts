// Local-first grouped Pokémon Pool store (backed by localStorage with in-memory fallback).
//
// Shared across:
//   - Dedicated `PokemonPoolPage` (sidebar entry `#/pool`)
//   - `TeamPoolGrid` inside Team Builder (build directly from your pool groups)
//   - `TierListPage` ("My Pool" tab alongside "Recommended Pool")

export interface PokemonPoolGroup {
  id: string;
  name: string;
  species: string[];
  createdAt: number;
}

const POOL_STORAGE_KEY = "pokemon-battle:pokemon-pool:v1";

const DEFAULT_GROUPS: PokemonPoolGroup[] = [
  {
    id: "pool-core",
    name: "Core Favorites",
    species: ["pikachu", "charizard", "blastoise", "venusaur", "gengar", "dragonite"],
    createdAt: 1,
  },
];

function cloneGroups(groups: PokemonPoolGroup[]): PokemonPoolGroup[] {
  return groups.map((g) => ({ ...g, species: [...g.species] }));
}

function makeGroupId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return `pool-${crypto.randomUUID()}`;
  return `pool-${Date.now()}-${Math.floor(Math.random() * 1e5)}`;
}

export function loadPoolGroups(
  storage?: Pick<Storage, "getItem"> | null
): PokemonPoolGroup[] {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    const raw = store?.getItem(POOL_STORAGE_KEY);
    if (!raw) return cloneGroups(DEFAULT_GROUPS);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return cloneGroups(DEFAULT_GROUPS);
    const valid = parsed.filter(
      (g): g is PokemonPoolGroup =>
        Boolean(g) &&
        typeof g.id === "string" &&
        typeof g.name === "string" &&
        Array.isArray(g.species)
    );
    return valid.length > 0 ? cloneGroups(valid) : cloneGroups(DEFAULT_GROUPS);
  } catch {
    return cloneGroups(DEFAULT_GROUPS);
  }
}

export function savePoolGroups(
  groups: PokemonPoolGroup[],
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    store?.setItem(POOL_STORAGE_KEY, JSON.stringify(groups));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function createPoolGroup(groups: PokemonPoolGroup[], name: string): PokemonPoolGroup[] {
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed) return groups;
  const next: PokemonPoolGroup = {
    id: makeGroupId(),
    name: trimmed,
    species: [],
    createdAt: Date.now(),
  };
  return [...groups, next];
}

export function renamePoolGroup(
  groups: PokemonPoolGroup[],
  groupId: string,
  name: string
): PokemonPoolGroup[] {
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed) return groups;
  return groups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g));
}

export function deletePoolGroup(groups: PokemonPoolGroup[], groupId: string): PokemonPoolGroup[] {
  const next = groups.filter((g) => g.id !== groupId);
  return next.length > 0 ? next : groups;
}

export function addSpeciesToGroup(
  groups: PokemonPoolGroup[],
  groupId: string,
  species: string
): PokemonPoolGroup[] {
  const norm = species.trim().toLowerCase();
  if (!norm) return groups;
  return groups.map((g) => {
    if (g.id !== groupId || g.species.includes(norm)) return g;
    return { ...g, species: [...g.species, norm] };
  });
}

export function removeSpeciesFromGroup(
  groups: PokemonPoolGroup[],
  groupId: string,
  species: string
): PokemonPoolGroup[] {
  const norm = species.trim().toLowerCase();
  return groups.map((g) =>
    g.id === groupId ? { ...g, species: g.species.filter((s) => s !== norm) } : g
  );
}

export function allPoolSpecies(groups: PokemonPoolGroup[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const g of groups) {
    for (const s of g.species) {
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
  }
  return out;
}

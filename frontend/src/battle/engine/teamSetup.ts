// Pure team-setup helpers for the browser-local battle runtime.
//
// Guarantees parity with online battles (`TeamBuilderPage.startOnlineBattle`):
// when no custom opponent team is configured, the default opponent lineup always
// matches the player's squad size (e.g. 1v1 stays 1v1, never 1v3).

import type { TeamEntryInput } from "../../types";

export interface PresetSpeciesLike {
  name: string;
}

export function buildDefaultOpponentTeam<T extends PresetSpeciesLike>(
  playerEntries: TeamEntryInput[],
  presets: T[],
  startIndex: number,
  customOpponentTeam: TeamEntryInput[],
  toEntry: (preset: T) => TeamEntryInput
): TeamEntryInput[] {
  if (customOpponentTeam.length > 0) {
    return customOpponentTeam;
  }
  const targetSize = Math.max(1, playerEntries.length);
  if (presets.length === 0) return [];

  const rotated: T[] = presets.map(
    (_, offset) => presets[((startIndex + offset) % presets.length + presets.length) % presets.length]
  );
  const playerSpecies = new Set(playerEntries.map((e) => e.pokemon.name.toLowerCase()));
  const distinctFirst = [
    ...rotated.filter((p) => !playerSpecies.has(p.name.toLowerCase())),
    ...rotated.filter((p) => playerSpecies.has(p.name.toLowerCase())),
  ];

  const selected: T[] = [];
  for (let i = 0; i < targetSize; i += 1) {
    selected.push(distinctFirst[i % distinctFirst.length]);
  }
  return selected.map(toEntry);
}

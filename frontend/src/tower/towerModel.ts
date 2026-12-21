import type { SavedTeamRecord } from "../data/accountStore";
import type { TeamEntryInput } from "../types";
import type { TowerBand, TowerConfig } from "./types";

export type TowerTeamSource = "builder" | "saved";

export interface TowerTeamOption {
  id: string;
  source: TowerTeamSource;
  label: string;
  entries: TeamEntryInput[];
}

/** Build the selectable squads for the tower setup screen (builder squad first). */
export function buildTowerTeamOptions(
  builderTeam: TeamEntryInput[],
  builderTeamName: string,
  savedTeams: SavedTeamRecord[],
  labels: { current: string; savedFallback: string }
): TowerTeamOption[] {
  const options: TowerTeamOption[] = [];
  const cloneEntries = (entries: TeamEntryInput[]) =>
    entries.map((entry) => ({ id: entry.id, pokemon: entry.pokemon }));

  if (builderTeam.length > 0) {
    options.push({
      id: "builder",
      source: "builder",
      label: builderTeamName.trim() || labels.current,
      entries: cloneEntries(builderTeam.slice(0, 6)),
    });
  }
  for (const team of savedTeams) {
    if (team.side !== "player" || team.entries.length === 0) continue;
    options.push({
      id: `saved:${team.id}`,
      source: "saved",
      label: team.name.trim() || labels.savedFallback,
      entries: cloneEntries(team.entries.slice(0, 6)),
    });
  }
  return options;
}

export function towerBandForFloor(config: TowerConfig | null, floor: number): TowerBand | null {
  if (!config) return null;
  return config.bands.find((band) => floor >= band.floorMin && floor <= band.floorMax) ?? null;
}

export function towerFloorList(config: TowerConfig | null): number[] {
  const max = Math.max(0, Math.floor(config?.maxFloors ?? 0));
  return Array.from({ length: max }, (_, index) => index + 1);
}

/**
 * Legacy configs (and older test fixtures) predate the per-band `rewardCp`
 * field. The server is the source of truth; the fallback only keeps the
 * preview usable when talking to an older backend.
 */
const LEGACY_BAND_REWARDS = [10, 15, 20, 30, 40] as const;

/** Base CP for winning `floor`, or `null` when the floor is outside the ladder. */
export function towerFloorReward(config: TowerConfig | null, floor: number): number | null {
  const band = towerBandForFloor(config, floor);
  if (!band || !config) return null;
  if (typeof band.rewardCp === "number") return band.rewardCp;
  const index = config.bands.indexOf(band);
  return LEGACY_BAND_REWARDS[index] ?? null;
}

export type TowerFloorResult = "won" | "lost";

/** Map the authoritative session winner onto the only two results the API accepts. */
export function towerFloorResult(winner: string | null | undefined): TowerFloorResult | null {
  if (winner === "player") return "won";
  if (winner === "opponent") return "lost";
  return null;
}

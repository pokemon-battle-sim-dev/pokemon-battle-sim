import { ApiError } from "../api/client";

export type TowerErrorCode = "AUTH_REQUIRED" | "NETWORK" | "UNKNOWN" | string;

/** Machine-readable error code for a failed tower request. */
export function towerErrorCode(error: unknown): TowerErrorCode {
  if (error instanceof ApiError) {
    if (error.status === 401) return "AUTH_REQUIRED";
    if (error.code && error.code !== "ERROR") return error.code;
    return error.status >= 500 ? "SERVER" : "UNKNOWN";
  }
  if (error instanceof TypeError) return "NETWORK";
  return "UNKNOWN";
}

export function isTowerAuthError(error: unknown): boolean {
  return towerErrorCode(error) === "AUTH_REQUIRED";
}

/** i18n key describing a failed tower request. */
export function towerErrorKey(error: unknown): string {
  switch (towerErrorCode(error)) {
    case "AUTH_REQUIRED":
      return "tower.errors.sessionExpired";
    case "RUN_NOT_FOUND":
      return "tower.errors.runMissing";
    case "RUN_NOT_ACTIVE":
      return "tower.errors.runNotActive";
    case "INVALID_FLOOR":
      return "tower.errors.invalidFloor";
    case "RESULT_MISMATCH":
      return "tower.errors.resultMismatch";
    case "TEAM_LOCK_VIOLATION":
      return "tower.errors.teamLock";
    case "INVALID_TEAM":
      return "tower.errors.invalidTeam";
    case "TOWER_ROSTER_UNAVAILABLE":
    case "POKEDEX_NOT_READY":
      return "tower.errors.rosterUnavailable";
    case "NETWORK":
      return "tower.errors.network";
    case "SERVER":
      return "tower.errors.server";
    default:
      return "tower.errors.generic";
  }
}

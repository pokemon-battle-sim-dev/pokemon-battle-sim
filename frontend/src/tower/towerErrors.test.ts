import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import { isTowerAuthError, towerErrorCode, towerErrorKey } from "./towerErrors";

describe("towerErrorCode", () => {
  it("treats every 401 as an auth error even with a generic code", () => {
    const error = new ApiError(401, "ERROR", "Not authenticated");
    expect(towerErrorCode(error)).toBe("AUTH_REQUIRED");
    expect(isTowerAuthError(error)).toBe(true);
  });

  it("keeps machine-readable API codes that the tower API can return", () => {
    expect(towerErrorCode(new ApiError(404, "RUN_NOT_FOUND", "missing"))).toBe("RUN_NOT_FOUND");
    expect(towerErrorCode(new ApiError(409, "RUN_NOT_ACTIVE", "inactive"))).toBe("RUN_NOT_ACTIVE");
    expect(towerErrorCode(new ApiError(409, "INVALID_FLOOR", "wrong floor"))).toBe("INVALID_FLOOR");
    expect(towerErrorCode(new ApiError(409, "RESULT_MISMATCH", "not finished"))).toBe(
      "RESULT_MISMATCH"
    );
    expect(towerErrorCode(new ApiError(409, "TEAM_LOCK_VIOLATION", "changed"))).toBe(
      "TEAM_LOCK_VIOLATION"
    );
    expect(towerErrorCode(new ApiError(503, "POKEDEX_NOT_READY", "warming"))).toBe(
      "POKEDEX_NOT_READY"
    );
  });

  it("classifies generic server, client, network and unknown failures", () => {
    expect(towerErrorCode(new ApiError(500, "ERROR", "boom"))).toBe("SERVER");
    expect(towerErrorCode(new ApiError(400, "ERROR", "bad"))).toBe("UNKNOWN");
    expect(towerErrorCode(new TypeError("Failed to fetch"))).toBe("NETWORK");
    expect(towerErrorCode(new Error("anything"))).toBe("UNKNOWN");
    expect(isTowerAuthError(new ApiError(403, "NOT_A_PARTICIPANT", "no"))).toBe(false);
  });
});

describe("towerErrorKey", () => {
  it.each([
    [new ApiError(401, "AUTH_REQUIRED", "auth"), "tower.errors.sessionExpired"],
    [new ApiError(404, "RUN_NOT_FOUND", "missing"), "tower.errors.runMissing"],
    [new ApiError(409, "RUN_NOT_ACTIVE", "inactive"), "tower.errors.runNotActive"],
    [new ApiError(409, "INVALID_FLOOR", "wrong floor"), "tower.errors.invalidFloor"],
    [new ApiError(409, "RESULT_MISMATCH", "not finished"), "tower.errors.resultMismatch"],
    [new ApiError(409, "TEAM_LOCK_VIOLATION", "changed"), "tower.errors.teamLock"],
    [new ApiError(422, "INVALID_TEAM", "bad team"), "tower.errors.invalidTeam"],
    [new ApiError(503, "TOWER_ROSTER_UNAVAILABLE", "no roster"), "tower.errors.rosterUnavailable"],
    [new ApiError(503, "POKEDEX_NOT_READY", "warming"), "tower.errors.rosterUnavailable"],
    [new TypeError("Failed to fetch"), "tower.errors.network"],
    [new ApiError(500, "ERROR", "boom"), "tower.errors.server"],
    [new Error("anything"), "tower.errors.generic"],
  ])("maps %s to %s", (error, key) => {
    expect(towerErrorKey(error)).toBe(key);
  });
});

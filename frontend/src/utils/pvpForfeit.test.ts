import { afterEach, describe, expect, it, vi } from "vitest";
import { api, setAuthToken } from "../api/client";
import { classifyForfeitFailure, settlePvpForfeit } from "./pvpForfeit";

function deps(overrides: Partial<Parameters<typeof settlePvpForfeit>[0]> = {}) {
  return {
    forfeit: vi.fn().mockResolvedValue({
      battle_id: "battle-1",
      status: "finished",
      winner: "opponent",
      forfeited_by: "player",
    }),
    clearSession: vi.fn(),
    onLeft: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  };
}

describe("settlePvpForfeit", () => {
  it("clears the local session and leaves only after the server confirms the forfeit", async () => {
    const calls: string[] = [];
    const options = deps({
      forfeit: vi.fn(async () => {
        calls.push("forfeit");
        return { status: "finished" };
      }),
      clearSession: vi.fn(() => calls.push("clear")),
      onLeft: vi.fn(() => calls.push("left")),
    });

    await expect(settlePvpForfeit(options)).resolves.toBe(true);

    expect(options.forfeit).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["forfeit", "clear", "left"]);
    expect(options.onError).not.toHaveBeenCalled();
  });

  it.each([
    ["a battle the opponent already finished", { status: 409, code: "BATTLE_FINISHED" }],
    ["a battle that no longer exists", { status: 404, code: "BATTLE_NOT_FOUND" }],
    ["a battle that belongs to other trainers", { status: 403, code: "NOT_A_PARTICIPANT" }],
  ])("still clears the local session when the server rejects %s", async (_label, rejection) => {
    const options = deps({
      forfeit: vi.fn().mockRejectedValue(rejection),
    });

    await expect(settlePvpForfeit(options)).resolves.toBe(true);

    expect(options.clearSession).toHaveBeenCalledTimes(1);
    expect(options.onLeft).toHaveBeenCalledTimes(1);
    expect(options.onError).not.toHaveBeenCalled();
  });

  it.each([
    ["an expired session", { status: 401, code: "AUTH_REQUIRED" }, "authRequired"],
    ["a server outage", { status: 503, code: "ERROR" }, "server"],
    ["a network failure", new TypeError("Failed to fetch"), "generic"],
  ])("keeps the battle and reports a retryable error for %s", async (_label, rejection, errorKey) => {
    const options = deps({
      forfeit: vi.fn().mockRejectedValue(rejection),
    });

    await expect(settlePvpForfeit(options)).resolves.toBe(false);

    expect(options.clearSession).not.toHaveBeenCalled();
    expect(options.onLeft).not.toHaveBeenCalled();
    expect(options.onError).toHaveBeenCalledWith(errorKey);
  });

  it("classifies terminal and retryable forfeit failures", () => {
    expect(classifyForfeitFailure({ status: 409, code: "BATTLE_FINISHED" })).toEqual({
      action: "exit",
      errorKey: "generic",
    });
    expect(classifyForfeitFailure({ status: 401, code: "INVALID_TOKEN" })).toEqual({
      action: "retry",
      errorKey: "authRequired",
    });
    expect(classifyForfeitFailure({ status: 500, code: "ERROR" })).toEqual({
      action: "retry",
      errorKey: "server",
    });
  });
});

describe("api.forfeitPvpBattle", () => {
  afterEach(() => {
    setAuthToken(null);
    vi.unstubAllGlobals();
  });

  it("POSTs to the authenticated PvP forfeit endpoint and returns the winner", async () => {
    const payload = {
      battle_id: "battle-1",
      status: "finished",
      winner: "opponent",
      forfeited_by: "player",
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    setAuthToken("jwt-token");

    await expect(api.forfeitPvpBattle("battle-1")).resolves.toEqual(payload);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/pvp/battles/battle-1/forfeit",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer jwt-token" }),
      })
    );
  });
});

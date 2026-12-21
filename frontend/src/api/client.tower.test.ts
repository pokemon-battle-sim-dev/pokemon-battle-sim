import { afterEach, describe, expect, it, vi } from "vitest";
import type { TeamEntryInput } from "../types";
import {
  ApiError,
  api,
  getAuthToken,
  normalizeApiErrorBody,
  setAuthToken,
} from "./client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(body, status)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function lastCall(fetchMock: ReturnType<typeof stubFetch>) {
  const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
  const [url, init] = calls[calls.length - 1];
  return { url, init, headers: init.headers as Record<string, string> };
}

const TEAM = [{ id: "one", pokemon: { name: "Pikachu" } }] as unknown as TeamEntryInput[];

const RUN = {
  run_id: "run-1",
  run_seed: "seed-1",
  current_floor: 1,
  best_floor: 0,
  status: "active",
  earned_cp: 0,
  started_at: 1000,
  updated_at: 1000,
};

afterEach(() => {
  vi.unstubAllGlobals();
  setAuthToken(null);
});

describe("tower API client", () => {
  it("reads public config and record from /api/v1/tower without an Authorization header", async () => {
    const fetchMock = stubFetch({ maxFloors: 10, bands: [], rewardCpPerFloor: 20, seedVersion: 1 });
    expect(await api.getTowerConfig()).toMatchObject({ maxFloors: 10 });
    let call = lastCall(fetchMock);
    expect(call.url).toBe("/api/v1/tower/config");
    expect(call.headers.Authorization).toBeUndefined();
    expect(call.init.body).toBeUndefined();

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(jsonResponse({ bestFloor: 4, totalWins: 9, totalRuns: 3, totalCp: 180 }))
    );
    expect((await api.getTowerRecord()).bestFloor).toBe(4);
    call = lastCall(fetchMock);
    expect(call.url).toBe("/api/v1/tower/record");
    expect(call.headers.Authorization).toBeUndefined();
  });

  it("starts a run with the selected team and bearer token", async () => {
    setAuthToken("jwt-token");
    expect(getAuthToken()).toBe("jwt-token");
    const fetchMock = stubFetch({
      run: RUN,
      battle_id: "battle-floor-1",
      floor: 1,
      opponent_preview: [],
    });
    await api.startTowerRun(TEAM);
    const call = lastCall(fetchMock);
    expect(call.url).toBe("/api/v1/tower/runs");
    expect(call.init.method).toBe("POST");
    expect(call.headers.Authorization).toBe("Bearer jwt-token");
    expect(call.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(String(call.init.body))).toEqual({ team: TEAM });
  });

  it("fetches the active run with credentials and distinguishes the inactive response", async () => {
    setAuthToken("jwt-token");
    const fetchMock = stubFetch({ active: false });
    expect(await api.getTowerActive()).toEqual({ active: false });
    const call = lastCall(fetchMock);
    expect(call.url).toBe("/api/v1/tower/runs/active");
    expect(call.headers.Authorization).toBe("Bearer jwt-token");

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(
        jsonResponse({
          active: true,
          run: RUN,
          battle_id: "battle-floor-1",
          floor: 1,
          opponent_preview: [{ name: "Pidgey", nickname: null, level: 50, types: ["normal"] }],
        })
      )
    );
    const active = await api.getTowerActive();
    expect(active).toMatchObject({ active: true, battle_id: "battle-floor-1", floor: 1 });
  });

  it("advances a run with the chosen result and optional floor guard", async () => {
    setAuthToken("jwt-token");
    const fetchMock = stubFetch({ run: RUN, finished: false, rewardCp: 20, next: null });
    await api.advanceTowerRun("run-1", "won");
    let call = lastCall(fetchMock);
    expect(call.url).toBe("/api/v1/tower/runs/run-1/next");
    expect(call.init.method).toBe("POST");
    expect(JSON.parse(String(call.init.body))).toEqual({ floorResult: "won" });
    expect(call.headers.Authorization).toBe("Bearer jwt-token");

    await api.advanceTowerRun("run 1/a", "lost", 7);
    call = lastCall(fetchMock);
    expect(call.url).toBe("/api/v1/tower/runs/run%201%2Fa/next");
    expect(JSON.parse(String(call.init.body))).toEqual({ floorResult: "lost", floor: 7 });
  });

  it("retires a run with an empty JSON body", async () => {
    setAuthToken("jwt-token");
    const fetchMock = stubFetch({ run: { ...RUN, status: "retired" }, bankedCp: 40 });
    expect(await api.retireTowerRun("run-1")).toMatchObject({ bankedCp: 40 });
    const call = lastCall(fetchMock);
    expect(call.url).toBe("/api/v1/tower/runs/run-1/retire");
    expect(call.init.method).toBe("POST");
    expect(JSON.parse(String(call.init.body))).toEqual({});
    expect(call.headers.Authorization).toBe("Bearer jwt-token");
  });

  it("throws ApiError with the backend code on a conflict response", async () => {
    stubFetch({ detail: { code: "RESULT_MISMATCH", message: "Battle has not finished." } }, 409);
    const error = await api.advanceTowerRun("run-1", "won").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: "RESULT_MISMATCH",
      message: "Battle has not finished.",
    });
  });
});

describe("normalizeApiErrorBody still supports other tower error shapes", () => {
  it("keeps FastAPI object details and flattens validation details", () => {
    expect(
      normalizeApiErrorBody(
        { detail: { code: "RUN_NOT_FOUND", message: "No such run." } },
        404,
        "Not Found"
      )
    ).toEqual({ code: "RUN_NOT_FOUND", message: "No such run." });
    expect(
      normalizeApiErrorBody(
        { detail: [{ loc: ["body", "team"], msg: "Field required" }] },
        422,
        "Unprocessable Entity"
      )
    ).toEqual({ code: "INVALID_REQUEST", message: "team: Field required" });
  });
});

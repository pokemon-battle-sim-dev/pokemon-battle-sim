import { describe, expect, it } from "vitest";
import {
  PVP_SESSION_KEY,
  clearPvpSession,
  loadPvpSession,
  savePvpSession,
  type StorageLike,
} from "./pvpSession";

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

describe("PvP session storage", () => {
  it("round-trips a valid host session under the versioned key", () => {
    const storage = memoryStorage();
    expect(savePvpSession({ code: "ABCDEF", battleId: "battle-1", yourSide: "player" }, storage)).toBe(
      true
    );
    expect(JSON.parse(storage.data[PVP_SESSION_KEY] ?? "{}")).toEqual({
      code: "ABCDEF",
      battleId: "battle-1",
      yourSide: "player",
    });
    expect(loadPvpSession(storage)).toEqual({
      code: "ABCDEF",
      battleId: "battle-1",
      yourSide: "player",
    });
  });

  it("clears the stored session", () => {
    const storage = memoryStorage();
    savePvpSession({ code: "ABCDEF", battleId: "battle-1", yourSide: "opponent" }, storage);
    clearPvpSession(storage);
    expect(storage.data[PVP_SESSION_KEY]).toBeUndefined();
    expect(loadPvpSession(storage)).toBeNull();
  });

  it("rejects missing, malformed and incomplete session values", () => {
    expect(loadPvpSession(memoryStorage())).toBeNull();
    expect(loadPvpSession(memoryStorage({ [PVP_SESSION_KEY]: "{oops" }))).toBeNull();
    expect(loadPvpSession(memoryStorage({ [PVP_SESSION_KEY]: "null" }))).toBeNull();
    expect(
      loadPvpSession(
        memoryStorage({ [PVP_SESSION_KEY]: JSON.stringify({ code: "ABCDEF", battleId: "", yourSide: "player" }) })
      )
    ).toBeNull();
    expect(
      loadPvpSession(
        memoryStorage({
          [PVP_SESSION_KEY]: JSON.stringify({ code: "ABCDEF", battleId: "b1", yourSide: "spectator" }),
        })
      )
    ).toBeNull();
  });

  it("fails soft when storage access throws", () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadPvpSession(broken)).toBeNull();
    expect(savePvpSession({ code: "ABCDEF", battleId: "battle-1", yourSide: "player" }, broken)).toBe(
      false
    );
    expect(() => clearPvpSession(broken)).not.toThrow();
  });
});

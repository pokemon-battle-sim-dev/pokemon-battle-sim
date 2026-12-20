import type { PvpSeat } from "../api/pvpAdapter";

export interface PvpSession {
  code: string;
  battleId: string;
  yourSide: PvpSeat;
}

export const PVP_SESSION_KEY = "pbs.pvp.session.v1";

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isSeat(value: unknown): value is PvpSeat {
  return value === "player" || value === "opponent";
}

export function loadPvpSession(storage: StorageLike | null = defaultStorage()): PvpSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PVP_SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { code, battleId, yourSide } = parsed as Record<string, unknown>;
    if (
      typeof code !== "string" ||
      !code ||
      typeof battleId !== "string" ||
      !battleId ||
      !isSeat(yourSide)
    ) {
      return null;
    }
    return { code, battleId, yourSide };
  } catch {
    return null;
  }
}

export function savePvpSession(
  session: PvpSession,
  storage: StorageLike | null = defaultStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PVP_SESSION_KEY, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

export function clearPvpSession(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(PVP_SESSION_KEY);
  } catch {
    // Session storage can be unavailable in hardened browser contexts.
  }
}

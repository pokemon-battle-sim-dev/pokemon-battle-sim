// Client-side policy for the PvP "leave and forfeit" flow.
//
// The server is the only authority that can end the battle for both players.
// We therefore clear the local PvP session and navigate away only after the
// forfeit request succeeds, or when the server tells us the battle is already
// over / no longer ours (finished, gone, or someone else's battle). Any other
// failure keeps the dialog open with a retryable message so the opponent is
// never left polling a battle we silently walked away from.

export type PvpForfeitErrorKey = "authRequired" | "server" | "generic";

export type PvpForfeitFailureAction = "exit" | "retry";

export interface PvpForfeitFailure {
  action: PvpForfeitFailureAction;
  errorKey: PvpForfeitErrorKey;
}

export interface PvpForfeitDeps {
  forfeit: () => Promise<unknown>;
  clearSession: () => void;
  onLeft: () => void;
  onError: (key: PvpForfeitErrorKey) => void;
}

function errorStatus(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : null;
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

/** Decide whether a failed forfeit request should still let the player leave. */
export function classifyForfeitFailure(error: unknown): PvpForfeitFailure {
  const status = errorStatus(error);
  const code = errorCode(error);

  // The battle is already over, gone, or not ours: there is nobody left to
  // protect from a stale waiting state, so the local session can be cleared.
  if (code === "BATTLE_FINISHED" || status === 404 || status === 403) {
    return { action: "exit", errorKey: "generic" };
  }
  // The session cannot be authenticated; keep the battle and ask to sign in.
  if (status === 401 || code === "AUTH_REQUIRED" || code === "INVALID_TOKEN") {
    return { action: "retry", errorKey: "authRequired" };
  }
  if (status !== null && status >= 500) {
    return { action: "retry", errorKey: "server" };
  }
  return { action: "retry", errorKey: "generic" };
}

/**
 * POST the forfeit and settle the local session.
 *
 * Resolves `true` when the caller has navigated away (via `onLeft`) and
 * `false` when the dialog should stay open for a retry.
 */
export async function settlePvpForfeit(deps: PvpForfeitDeps): Promise<boolean> {
  try {
    await deps.forfeit();
  } catch (error) {
    const { action, errorKey } = classifyForfeitFailure(error);
    if (action === "exit") {
      deps.clearSession();
      deps.onLeft();
      return true;
    }
    deps.onError(errorKey);
    return false;
  }
  deps.clearSession();
  deps.onLeft();
  return true;
}

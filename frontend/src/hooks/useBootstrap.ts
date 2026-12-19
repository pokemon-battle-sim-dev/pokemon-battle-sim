import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import { createLocalStore } from "../data/localStore";
import type { PokedexCatalog } from "../types";
import i18n from "../i18n";

export interface CacheStatus {
  status: "NOT_STARTED" | "INITIALIZING" | "READY" | "FAILED" | string;
  step: number;
  total_steps: number;
  progress: number;
  message: string;
  completed: boolean;
  error: string | null;
  error_code: string | null;
}

/** User-facing error classification, so the UI never blames PokéAPI for every failure. */
export interface BootstrapError {
  kind:
    | "backend_unreachable"
    | "pokedex_unreachable"
    | "cache_failed"
    | "internal_error"
    | "unknown";
  banner: string;
  detail: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Classify an exception thrown while talking to the backend.
 *
 * - A network ``TypeError`` (connection refused / DNS) or a non-JSON 5xx from the
 *   Vite proxy means the FastAPI backend is not reachable (this is the common
 *   "Internal Server Error" symptom when the proxy target port has no listener).
 * - ``ApiError`` with our own ``INTERNAL_ERROR`` code means the backend answered
 *   but raised internally.
 */
function classifyError(e: unknown): BootstrapError {
  const t = i18n.t.bind(i18n);
  if (e instanceof ApiError) {
    if (e.status === 502 || e.status === 504) {
      return {
        kind: "backend_unreachable",
        banner: t("bootstrap.backendUnreachableBanner"),
        detail: t("bootstrap.backendGatewayDetail", { status: e.status }),
      };
    }
    if (e.code === "INTERNAL_ERROR") {
      return {
        kind: "internal_error",
        banner: t("bootstrap.internalErrorBanner"),
        detail: e.message,
      };
    }
    // A non-JSON 5xx (e.g. the Vite proxy responding "Internal Server Error"
    // when its target port has no listener) reads as a bare status code.
    if (e.code === "ERROR" && e.status >= 500) {
      return {
        kind: "backend_unreachable",
        banner: t("bootstrap.backendUnreachableBanner"),
        detail: t("bootstrap.backendStatusDetail", { status: e.status, message: e.message }),
      };
    }
    return {
      kind: "unknown",
      banner: t("bootstrap.loadFailedBanner"),
      detail: `${e.code}: ${e.message}`,
    };
  }
  if (e instanceof TypeError) {
    return {
      kind: "backend_unreachable",
      banner: t("bootstrap.backendUnreachableBanner"),
      detail: e.message,
    };
  }
  return {
    kind: "unknown",
    banner: t("bootstrap.loadFailedBanner"),
    detail: e instanceof Error ? e.message : String(e),
  };
}

function classifyCacheFailure(st: CacheStatus): BootstrapError {
  const t = i18n.t.bind(i18n);
  if (st.error_code === "POKEDEX_UPSTREAM_FAILED") {
    return {
      kind: "pokedex_unreachable",
      banner: t("bootstrap.pokedexUnreachableBanner"),
      detail: st.error ?? t("bootstrap.pokedexUnreachableDetail"),
    };
  }
  if (st.error_code === "POKEDEX_BUILD_FAILED") {
    return {
      kind: "internal_error",
      banner: t("bootstrap.buildFailedBanner"),
      detail: st.error ?? t("bootstrap.buildFailedDetail"),
    };
  }
  return {
    kind: "cache_failed",
    banner: t("bootstrap.cacheFailedBanner"),
    detail: st.error ?? t("bootstrap.cacheFailedDetail"),
  };
}

/**
 * Single bootstrap flow for the whole app: initialize the Pokédex cache once,
 * poll its real backend-reported progress, then fetch the ready catalog.
 */
export function useBootstrap() {
  const store = useMemo(() => createLocalStore(), []);
  const [catalog, setCatalog] = useState<PokedexCatalog | null>(null);
  const [status, setStatus] = useState<CacheStatus>({
    status: "NOT_STARTED", step: 0, total_steps: 3, progress: 0,
    message: "", completed: false, error: null, error_code: null,
  });
  const [error, setError] = useState<BootstrapError | null>(null);
  const running = useRef(false);

  const initialize = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setError(null);
    // Hydrate cached Pokédex catalog immediately so offline-capable views
    // are available on first load before any backend round-trip completes.
    let hasCached = false;
    try {
      const cached = await store.loadCatalog();
      if (cached) {
        hasCached = true;
        setCatalog((prev) => prev ?? cached);
        setStatus((prev) => ({
          ...prev,
          status: "READY",
          progress: 100,
          completed: true,
        }));
      }
    } catch {
      // IndexedDB unavailable: continue with network bootstrap.
    }
    try {
      await api.initializeCache();
      // Poll the real status until READY / FAILED.
      for (;;) {
        const st = await api.cacheStatus();
        setStatus(st);
        if (st.status === "READY") {
          const cat = await api.getPokedex();
          setCatalog(cat);
          void store.saveCatalog(cat).catch(() => undefined);
          break;
        }
        if (st.status === "FAILED") {
          if (!hasCached) setError(classifyCacheFailure(st));
          break;
        }
        await sleep(500);
      }
    } catch (e) {
      if (!hasCached) setError(classifyError(e));
    } finally {
      running.current = false;
    }
  }, [store]);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  return { catalog, status, error, retry: initialize };
}

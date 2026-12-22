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

const STATIC_CATALOG_URL = "/data/catalog.json";
const MIN_FULL_DEX_SPECIES = 1025;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

async function fetchStaticCatalog(): Promise<PokedexCatalog | null> {
  try {
    const res = await fetch(STATIC_CATALOG_URL, { cache: "force-cache" });
    if (!res.ok) return null;
    const data = (await res.json()) as PokedexCatalog;
    return data?.names?.length ? data : null;
  } catch {
    return null;
  }
}

/**
 * Single offline-first bootstrap flow for the whole app:
 *   1. Hydrate from IndexedDB immediately (0ms repeat visits).
 *   2. Otherwise load the bundled static `/data/catalog.json` snapshot once and
 *      persist it to IndexedDB so Pokédex, artwork, builder, and local battle
 *      all work immediately without FastAPI or internet access.
 *   3. Silently probe the FastAPI backend in the background so online battles
 *      know live connectivity (`backendOnline`) without blocking offline UX.
 */
export function useBootstrap() {
  const store = useMemo(() => createLocalStore(), []);
  const [catalog, setCatalog] = useState<PokedexCatalog | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean>(false);
  const [status, setStatus] = useState<CacheStatus>({
    status: "NOT_STARTED",
    step: 0,
    total_steps: 3,
    progress: 0,
    message: "",
    completed: false,
    error: null,
    error_code: null,
  });
  const [error, setError] = useState<BootstrapError | null>(null);
  const running = useRef(false);

  const initialize = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setError(null);

    let hasCatalog = false;
    // Hydrate from IndexedDB first so repeat visits avoid fetching/parsing the
    // ~1.86 MB bundled catalog again. Ignore stale/partial caches (e.g. a
    // leftover 151-species cache from an older build).
    let cached: PokedexCatalog | null = null;
    try {
      cached = await store.loadCatalog();
      if (cached?.names?.length && cached.names.length >= MIN_FULL_DEX_SPECIES) {
        hasCatalog = true;
        setCatalog((prev) => prev ?? cached);
        setStatus({
          status: "READY",
          step: 3,
          total_steps: 3,
          progress: 100,
          message: "Loaded from local cache",
          completed: true,
          error: null,
          error_code: null,
        });
      }
    } catch {
      // IndexedDB unavailable: fall back to bundled static catalog.
    }

    if (!hasCatalog) {
      setStatus((prev) => ({
        ...prev,
        status: "INITIALIZING",
        step: 1,
        progress: 40,
        message: "Loading offline Pokédex bundle…",
      }));
      const staticCat = await fetchStaticCatalog();
      const cacheMatchesStatic =
        !!cached?.names?.length &&
        (!staticCat || cached.names.length >= staticCat.names.length);
      if (cacheMatchesStatic && cached) {
        hasCatalog = true;
        setCatalog((prev) => prev ?? cached);
        setStatus({
          status: "READY",
          step: 3,
          total_steps: 3,
          progress: 100,
          message: "Loaded from local cache",
          completed: true,
          error: null,
          error_code: null,
        });
      } else if (staticCat) {
        hasCatalog = true;
        setCatalog(staticCat);
        setStatus({
          status: "READY",
          step: 3,
          total_steps: 3,
          progress: 100,
          message: "Offline Pokédex ready",
          completed: true,
          error: null,
          error_code: null,
        });
        void store.saveCatalog(staticCat).catch(() => undefined);
      }
    }

    // Background connectivity probe with FastAPI: updates backendOnline flag
    // without blocking offline-capable pages. When the full catalog is already
    // hydrated locally, probe the lightweight cache-status endpoint instead of
    // re-downloading the full ~1.86 MB /api/v1/pokedex payload on every visit.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setBackendOnline(false);
      running.current = false;
      return;
    }

    try {
      if (hasCatalog) {
        const st = await api.cacheStatus();
        setBackendOnline(true);
        if (st.status !== "READY" && st.status !== "INITIALIZING") {
          void api.initializeCache().catch(() => undefined);
        }
      } else {
        await api.initializeCache();
        setBackendOnline(true);
        for (;;) {
          const st = await api.cacheStatus();
          setStatus(st);
          if (st.status === "READY") {
            const cat = await api.getPokedex();
            setCatalog(cat);
            setStatus(st);
            void store.saveCatalog(cat).catch(() => undefined);
            break;
          }
          if (st.status === "FAILED") {
            setError(classifyCacheFailure(st));
            break;
          }
          await sleep(500);
        }
      }
    } catch (e) {
      setBackendOnline(false);
      if (!hasCatalog) setError(classifyError(e));
    } finally {
      running.current = false;
    }
  }, [store]);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    const onOffline = () => setBackendOnline(false);
    const onOnline = () => void initialize();
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [initialize]);

  return { catalog, backendOnline, status, error, retry: initialize };
}

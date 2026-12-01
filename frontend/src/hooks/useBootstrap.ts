// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import type { PokedexCatalog } from "../types";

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
  if (e instanceof ApiError) {
    if (e.status === 502 || e.status === 504) {
      return {
        kind: "backend_unreachable",
        banner: "无法连接后端服务，请检查 FastAPI 是否已启动。",
        detail: `后端网关返回 ${e.status}，请确认 uvicorn 正在监听 8001 端口。`,
      };
    }
    if (e.code === "INTERNAL_ERROR") {
      return {
        kind: "internal_error",
        banner: "图鉴数据加载失败，请查看后端错误日志。",
        detail: e.message,
      };
    }
    // A non-JSON 5xx (e.g. the Vite proxy responding "Internal Server Error"
    // when its target port has no listener) reads as a bare status code.
    if (e.code === "ERROR" && e.status >= 500) {
      return {
        kind: "backend_unreachable",
        banner: "无法连接后端服务，请检查 FastAPI 是否已启动。",
        detail: `后端返回 ${e.status}（${e.message}），请确认 uvicorn 正在监听 8001 端口。`,
      };
    }
    return {
      kind: "unknown",
      banner: "图鉴数据加载失败。",
      detail: `${e.code}: ${e.message}`,
    };
  }
  if (e instanceof TypeError) {
    return {
      kind: "backend_unreachable",
      banner: "无法连接后端服务，请检查 FastAPI 是否已启动。",
      detail: e.message,
    };
  }
  return {
    kind: "unknown",
    banner: "图鉴数据加载失败。",
    detail: e instanceof Error ? e.message : String(e),
  };
}

function classifyCacheFailure(st: CacheStatus): BootstrapError {
  if (st.error_code === "POKEDEX_UPSTREAM_FAILED") {
    return {
      kind: "pokedex_unreachable",
      banner: "无法连接本地 PokéAPI，请检查数据服务。",
      detail: st.error ?? "本地 PokéAPI 未响应。",
    };
  }
  if (st.error_code === "POKEDEX_BUILD_FAILED") {
    return {
      kind: "internal_error",
      banner: "图鉴数据加载失败，请查看后端错误日志。",
      detail: st.error ?? "后端建立图鉴缓存时出错。",
    };
  }
  return {
    kind: "cache_failed",
    banner: "本地图鉴缓存初始化失败。",
    detail: st.error ?? "图鉴缓存初始化失败",
  };
}

/**
 * Single bootstrap flow for the whole app: initialize the Pokédex cache once,
 * poll its real backend-reported progress, then fetch the ready catalog.
 */
export function useBootstrap() {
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
    try {
      await api.initializeCache();
      // Poll the real status until READY / FAILED.
      for (;;) {
        const st = await api.cacheStatus();
        setStatus(st);
        if (st.status === "READY") {
          const cat = await api.getPokedex();
          setCatalog(cat);
          break;
        }
        if (st.status === "FAILED") {
          setError(classifyCacheFailure(st));
          break;
        }
        await sleep(500);
      }
    } catch (e) {
      setError(classifyError(e));
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  return { catalog, status, error, retry: initialize };
}

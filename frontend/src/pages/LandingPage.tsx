// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import type { PokedexCatalog } from "../types";
import type { BootstrapError, CacheStatus } from "../hooks/useBootstrap";
import type { ImagePreloadState } from "../hooks/useImagePreload";

export function LandingPage({
  catalog,
  status,
  error,
  imagePreload,
  onRetry,
  onStart,
}: {
  catalog: PokedexCatalog | null;
  status: CacheStatus;
  error: BootstrapError | null;
  imagePreload: ImagePreloadState;
  onRetry: () => void;
  onStart: () => void;
}) {
  const loading = status.status === "NOT_STARTED" || status.status === "INITIALIZING";

  return (
    <div className="app">
      <section className="hero">
        <div>
          <div className="hero-kicker">Single-player battle simulator</div>
          <div className="hero-title">
            Pokémon
            <br />
            Battle Simulator
          </div>
          <div className="hero-subtitle">
            组建你的宝可梦，搭配特性与招式，在本地图鉴数据的支持下开始一场对战。
          </div>
          <span className="hero-feature">本地资料缓存</span>
          <span className="hero-feature">自定义队伍</span>
          <span className="hero-feature">宝可梦图鉴</span>
        </div>
        <div className="hero-orbit">
          <div className="pokeball">
            <div className="pokeball-center" />
          </div>
        </div>
      </section>

      {loading && (
        <div className="card" style={{ marginTop: 18 }}>
          <div style={{ fontWeight: 800, marginBottom: 6 }}>
            首次加载并建立本地图鉴缓存 · 第 {status.step}/{status.total_steps} 步
          </div>
          <div className="muted" style={{ marginBottom: 10 }}>{status.message || "正在初始化…"}</div>
          <div className="hp-bar-track" style={{ height: 10 }}>
            <div className="hp-bar-fill" style={{ width: `${status.progress}%`, background: "var(--accent-2)" }} />
          </div>
          <div className="muted" style={{ marginTop: 6 }}>数据加载进度 · {status.progress}%</div>
        </div>
      )}

      {error && (
        <div className="card" style={{ marginTop: 18 }}>
          <div className="error-banner">{error.banner}</div>
          <div className="muted" style={{ marginBottom: 10 }}>{error.detail}</div>
          <button className="primary" onClick={onRetry}>重新加载数据</button>
        </div>
      )}

      {catalog && !loading && !error && (
        <div className="card" style={{ marginTop: 18 }}>
          <div style={{ fontWeight: 700, color: "var(--success)" }}>
            ✓ 数据加载与缓存已完成：{catalog.names.length} 只宝可梦 ·{" "}
            {Object.keys(catalog.moves).length} 种招式。
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            {imagePreload.done
              ? `✓ 图片缓存已完成：${imagePreload.total} 张本地精灵图。`
              : `图片缓存中：${imagePreload.loaded}/${imagePreload.total} 张（后台进行，可先开始游戏）。`}
          </div>
          <button className="primary" style={{ marginTop: 12, width: "100%" }} onClick={onStart}>
            开始游戏 →
          </button>
        </div>
      )}
    </div>
  );
}

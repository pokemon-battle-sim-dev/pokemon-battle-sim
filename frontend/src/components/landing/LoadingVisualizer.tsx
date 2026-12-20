import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../../types";
import type { BootstrapError, CacheStatus } from "../../hooks/useBootstrap";
import type { ImagePreloadState } from "../../hooks/useImagePreload";
import { CheckIcon } from "../Icons";
import "../../styles/wizard.css";

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function LoadingVisualizer({
  catalog,
  backendOnline,
  status,
  error,
  imagePreload,
}: {
  catalog: PokedexCatalog | null;
  backendOnline: boolean;
  status: CacheStatus;
  error: BootstrapError | null;
  imagePreload: ImagePreloadState;
}) {
  const { t, i18n } = useTranslation();

  const speciesCount = catalog?.names.length ?? 0;
  const moveCount = catalog ? Object.keys(catalog.moves).length : 0;
  const catalogReady = Boolean(catalog && speciesCount > 0);
  const catalogPct = catalogReady ? 100 : clamp(status.progress || 0, 0, 95);

  const totalAssets = imagePreload.total > 0 ? imagePreload.total : 4100;
  const loadedAssets = imagePreload.total > 0 ? imagePreload.loaded : 0;
  const assetPct = totalAssets > 0 ? Math.round(clamp((loadedAssets / totalAssets) * 100, 0, 100)) : 0;

  // useImagePreload warms batches sequentially: thumbs -> front -> back -> fulls.
  const perBucket = Math.max(1, Math.round(totalAssets / 4));
  const thumbsDone = clamp(loadedAssets, 0, perBucket);
  const frontDone = clamp(loadedAssets - perBucket, 0, perBucket);
  const backDone = clamp(loadedAssets - perBucket * 2, 0, perBucket);
  const fullDone = clamp(loadedAssets - perBucket * 3, 0, totalAssets - perBucket * 3);
  const fullTotal = Math.max(1, totalAssets - perBucket * 3);

  const swActive =
    typeof navigator !== "undefined" && Boolean(navigator.serviceWorker?.controller);
  const allReady = catalogReady && (imagePreload.done || loadedAssets >= totalAssets);

  const overallPct = Math.round(catalogPct * 0.3 + assetPct * 0.7);
  const r = 24;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamp(overallPct, 0, 100) / 100);

  const stages = [
    {
      key: "catalog",
      label: t("loadingViz.stageCatalog"),
      val: catalogReady ? "100%" : `${catalogPct}%`,
      pct: catalogPct,
      done: catalogReady,
    },
    {
      key: "species",
      label: t("loadingViz.stageSpecies"),
      val: catalogReady ? `${speciesCount} / ${speciesCount}` : "—",
      pct: catalogReady ? 100 : 0,
      done: catalogReady,
    },
    {
      key: "moves",
      label: t("loadingViz.stageMoves"),
      val: catalogReady ? `${moveCount} + 18` : "—",
      pct: catalogReady ? 100 : 0,
      done: catalogReady,
    },
    {
      key: "assets",
      label: t("loadingViz.stageAssets"),
      val: `${loadedAssets} / ${totalAssets}`,
      pct: assetPct,
      done: imagePreload.done || loadedAssets >= totalAssets,
    },
    {
      key: "sw",
      label: t("loadingViz.stageOffline"),
      val: allReady ? (swActive ? "SW Ready" : "Cached") : t("loadingViz.warming"),
      pct: allReady ? 100 : swActive ? 60 : 25,
      done: allReady && swActive,
    },
  ];

  const buckets = [
    { key: "thumbs", label: t("loadingViz.bucketThumbs"), done: thumbsDone, total: perBucket },
    { key: "front", label: t("loadingViz.bucketFront"), done: frontDone, total: perBucket },
    { key: "back", label: t("loadingViz.bucketBack"), done: backDone, total: perBucket },
    { key: "full", label: t("loadingViz.bucketFull"), done: fullDone, total: fullTotal },
  ];

  return (
    <section
      className={`loadviz-card${allReady ? " is-ready" : ""}`}
      aria-label={t("loadingViz.title")}
    >
      <div className="loadviz-head">
        <div className="loadviz-ring">
          <svg width="58" height="58" viewBox="0 0 58 58" aria-hidden="true">
            <circle cx="29" cy="29" r={r} fill="none" stroke="var(--border-strong)" strokeWidth="5" />
            <circle
              cx="29"
              cy="29"
              r={r}
              fill="none"
              stroke={allReady ? "var(--color-success)" : "var(--color-info)"}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={offset}
              transform="rotate(-90 29 29)"
              style={{ transition: "stroke-dashoffset 0.35s ease" }}
            />
          </svg>
          <span className="loadviz-ring-num">{overallPct}%</span>
        </div>

        <div className="loadviz-head-copy">
          <div className="loadviz-title-row">
            <strong>{t("loadingViz.title")}</strong>
            <span className={`loadviz-pill${allReady ? " ready" : error ? " offline" : ""}`}>
              {allReady
                ? t("loadingViz.badgeReady")
                : error
                  ? t("loadingViz.badgeOffline")
                  : t("loadingViz.badgeSyncing")}
            </span>
            <span className={`loadviz-pill${backendOnline ? " ready" : " offline"}`}>
              {backendOnline ? t("loadingViz.apiOnline") : t("loadingViz.apiOffline")}
            </span>
          </div>
          <p>
            {allReady
              ? t("loadingViz.descReady", { count: totalAssets })
              : i18n.language.startsWith("zh") && status.message
                ? status.message
                : t("loadingViz.descSyncing")}
          </p>
        </div>
      </div>

      <div className="loadviz-stages">
        {stages.map((s) => (
          <div
            key={s.key}
            className={`loadviz-stage${s.done ? " done" : s.pct > 0 ? " active" : ""}`}
          >
            <div className="loadviz-stage-top">
              <span className="loadviz-stage-label">{s.label}</span>
              <span className="loadviz-stage-check" aria-hidden="true">
                {s.done ? <CheckIcon size={10} /> : null}
              </span>
            </div>
            <div className="loadviz-stage-val">{s.val}</div>
            <div className="loadviz-bar-track">
              <div className="loadviz-bar-fill" style={{ width: `${s.pct}%` }} />
            </div>
          </div>
        ))}
      </div>

      {catalogReady && (
        <div className="loadviz-buckets" aria-label={t("loadingViz.stageAssets")}>
          {buckets.map((b) => (
            <div key={b.key} className="loadviz-bucket">
              <div className="loadviz-bucket-head">
                <span>{b.label}</span>
                <span>{b.done}/{b.total}</span>
              </div>
              <div className="loadviz-bar-track">
                <div
                  className="loadviz-bar-fill"
                  style={{ width: `${Math.round((b.done / b.total) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

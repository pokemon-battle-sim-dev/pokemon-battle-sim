import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import type { BootstrapError, CacheStatus } from "../hooks/useBootstrap";
import type { ImagePreloadState } from "../hooks/useImagePreload";
import { getPokemonSprite } from "../utils/pokemonAssets";
import { titleCase, typeColor, typeName } from "../utils/format";
import { TypeIcon } from "../components/TypeIcon";
import { Mascot, MascotTip } from "../components/Mascot";
import { JourneysCard } from "../components/JourneysCard";
import { LoadingVisualizer } from "../components/landing/LoadingVisualizer";
import {
  AlertIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  BarChartIcon,
  CheckIcon,
  CpuIcon,
  LayersIcon,
  PokeballIcon,
  RefreshIcon,
  ShuffleIcon,
  SparklesIcon,
  SwordsIcon,
} from "../components/Icons";

interface MatchupPreview {
  player: string;
  playerTypes: string[];
  opponent: string;
  opponentTypes: string[];
}

const FEATURED_MATCHUPS: MatchupPreview[] = [
  { player: "charizard", playerTypes: ["fire", "flying"], opponent: "blastoise", opponentTypes: ["water"] },
  { player: "pikachu", playerTypes: ["electric"], opponent: "gengar", opponentTypes: ["ghost", "poison"] },
  { player: "dragonite", playerTypes: ["dragon", "flying"], opponent: "lapras", opponentTypes: ["water", "ice"] },
  { player: "alakazam", playerTypes: ["psychic"], opponent: "machamp", opponentTypes: ["fighting"] },
  { player: "venusaur", playerTypes: ["grass", "poison"], opponent: "arcanine", opponentTypes: ["fire"] },
  { player: "kabutops", playerTypes: ["rock", "water"], opponent: "scyther", opponentTypes: ["bug", "flying"] },
];

/**
 * Portfolio-grade landing screen: hero with interactive type-tinted arena
 * showcase, live telemetry strip, graceful offline/loading status banner, and
 * three-step interactive workflow overview.
 */
export function LandingPage({
  catalog,
  backendOnline = true,
  status,
  error,
  imagePreload,
  onRetry,
  onStart,
  onOpenPokedex,
  onLocalBattle,
}: {
  catalog: PokedexCatalog | null;
  backendOnline?: boolean;
  status: CacheStatus;
  error: BootstrapError | null;
  imagePreload: ImagePreloadState;
  onRetry: () => void;
  onStart: () => void;
  onOpenPokedex?: () => void;
  onLocalBattle?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const loading = !error && !catalog && (status.status === "NOT_STARTED" || status.status === "INITIALIZING");

  const pokemonCount = catalog ? catalog.names.length : 1025;
  const moveCount = catalog ? Object.keys(catalog.moves).length : 937;
  const spriteCount = imagePreload.total > 0
    ? (imagePreload.done ? imagePreload.total : imagePreload.loaded)
    : 4100;

  const [previewIdx, setPreviewIdx] = useState(0);
  const [preview, setPreview] = useState<MatchupPreview>(FEATURED_MATCHUPS[0]);

  useEffect(() => {
    if (!catalog || catalog.names.length < 2) return;
    const pool = [...catalog.names];
    const opp = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    const ply = pool[Math.floor(Math.random() * pool.length)];
    setPreview({
      player: ply,
      playerTypes: catalog.pokemon[ply]?.types ?? ["normal"],
      opponent: opp,
      opponentTypes: catalog.pokemon[opp]?.types ?? ["normal"],
    });
  }, [catalog]);

  const shufflePreview = () => {
    if (catalog && catalog.names.length >= 2) {
      const pool = [...catalog.names];
      const opp = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      const ply = pool[Math.floor(Math.random() * pool.length)];
      setPreview({
        player: ply,
        playerTypes: catalog.pokemon[ply]?.types ?? ["normal"],
        opponent: opp,
        opponentTypes: catalog.pokemon[opp]?.types ?? ["normal"],
      });
      return;
    }
    const next = (previewIdx + 1) % FEATURED_MATCHUPS.length;
    setPreviewIdx(next);
    setPreview(FEATURED_MATCHUPS[next]);
  };

  const playerColor = typeColor(preview.playerTypes[0] ?? "normal");
  const enemyColor = typeColor(preview.opponentTypes[0] ?? "normal");

  return (
    <div className="app home-v3">
      {/* ---- Hero ---- */}
      <section className="home-hero-v3">
        <div className="home-copy-v3">
          <div className="home-kicker-v3">
            <span className="live-dot-v3" aria-hidden="true" />
            <span>{t("landing.kicker")}</span>
          </div>
          <h1 className="home-title-v3">
            {t("landing.titleLine1")}
            <br />
            <span className="title-grad">{t("landing.titleLine2")}</span>
          </h1>
          <p className="home-lead-v3">{t("landing.subtitle")}</p>

          <div className="home-actions-v3">
            {catalog && !loading ? (
              <button
                type="button"
                className="nav-btn nav-btn-primary home-primary-v3"
                onClick={onStart}
              >
                <SparklesIcon size={16} />
                <span>{t("landing.start")}</span>
                <ArrowRightIcon size={16} />
              </button>
            ) : (
              onLocalBattle && (
                <button
                  type="button"
                  className="nav-btn nav-btn-primary home-primary-v3"
                  onClick={onLocalBattle}
                >
                  <SwordsIcon size={16} />
                  <span>{t("landing.localBattleCta")}</span>
                  <ArrowRightIcon size={16} />
                </button>
              )
            )}

            {catalog && onOpenPokedex && (
              <button
                type="button"
                className="nav-btn nav-btn-secondary"
                onClick={onOpenPokedex}
              >
                <span>{t("landing.openPokedexCta")}</span>
              </button>
            )}

            {catalog && onLocalBattle && (
              <button
                type="button"
                className="nav-btn nav-btn-secondary"
                onClick={onLocalBattle}
              >
                <SwordsIcon size={15} />
                <span>{t("landing.localBattleCta")}</span>
              </button>
            )}

            {error && (
              <button type="button" className="nav-btn nav-btn-secondary" onClick={onRetry}>
                <RefreshIcon size={15} />
                <span>{t("landing.retry")}</span>
              </button>
            )}
          </div>

          <div className="home-proof-v3">
            <span>
              <span className="home-proof-check"><CheckIcon size={11} /></span>
              {t("landing.featureCache")}
            </span>
            <span>
              <span className="home-proof-check"><CheckIcon size={11} /></span>
              {t("landing.featureTeam")}
            </span>
            <span>
              <span className="home-proof-check"><CheckIcon size={11} /></span>
              {t("landing.featurePokedex")}
            </span>
          </div>

          <MascotTip mood="happy">{t("landing.mascotTip")}</MascotTip>
        </div>

        {/* Right-side interactive battle showcase */}
        <div className="home-visual-v3">
          <div className="visual-topline-v3">
            <span className="visual-topline-left">
              <i aria-hidden="true" />
              <span>{t("landing.previewLabel")}</span>
            </span>
            <button type="button" className="visual-shuffle-btn" onClick={shufflePreview}>
              <ShuffleIcon size={13} />
              <span>{t("landing.previewShuffle")}</span>
            </button>
          </div>

          <div className="visual-stage-v3">
            <div
              className="visual-glow-v3 glow-player-v3"
              style={{ background: playerColor }}
              aria-hidden="true"
            />
            <div
              className="visual-glow-v3 glow-enemy-v3"
              style={{ background: enemyColor }}
              aria-hidden="true"
            />
            <div className="visual-ring-v3 ring-one-v3" aria-hidden="true" />
            <div className="visual-ring-v3 ring-two-v3" aria-hidden="true" />
            <div className="visual-ring-v3 ring-three-v3" aria-hidden="true" />
            <div className="visual-floor-v3 floor-enemy-v3" aria-hidden="true" />
            <div className="visual-floor-v3 floor-player-v3" aria-hidden="true" />

            <div className="visual-pokemon-v3 pokemon-enemy-v3">
              <img src={getPokemonSprite(preview.opponent, "front")} alt={preview.opponent} />
            </div>
            <div className="visual-pokemon-v3 pokemon-player-v3">
              <img src={getPokemonSprite(preview.player, "back")} alt={preview.player} />
            </div>

            <div className="visual-vs-v3" aria-hidden="true">
              <span>VS</span>
            </div>

            <div className="visual-mon-tag-v3 enemy-tag-v3">
              <span className="tag-mark-v3 enemy-mark-v3">NPC</span>
              <div>
                <small>{t("landing.opponentTag")}</small>
                <b>
                  {titleCase(preview.opponent)} <i>Lv. 50</i>
                </b>
              </div>
              <div style={{ flexDirection: "row", gap: 4 }}>
                {preview.opponentTypes.map((tp) => (
                  <TypeIcon key={tp} type={tp} size={17} />
                ))}
              </div>
            </div>

            <div className="visual-mon-tag-v3 player-tag-v3">
              <span className="tag-mark-v3 player-mark-v3">YOU</span>
              <div>
                <small>{t("landing.playerTag")}</small>
                <b>
                  {titleCase(preview.player)} <i>Lv. 50</i>
                </b>
              </div>
              <div style={{ flexDirection: "row", gap: 4 }}>
                {preview.playerTypes.map((tp) => (
                  <TypeIcon key={tp} type={tp} size={17} />
                ))}
              </div>
            </div>
          </div>

          <div className="visual-bottomline-v3">
            <span className="visual-bottomline-left">
              <i className="arena-ready-v3" aria-hidden="true" />
              <span>{t("landing.previewMatchReady")}</span>
            </span>
            <span>{t("landing.previewMode")}</span>
          </div>
        </div>
      </section>

      {/* ---- Metrics strip ---- */}
      <section className="home-metrics-v3">
        <div className="metrics-intro-v3">
          <span className="metrics-icon-v3">
            <CpuIcon size={18} />
          </span>
          <div>
            <b>{t("landing.metricsTitle")}</b>
            <small>
              {loading
                ? t("landing.initializing")
                : error
                  ? t("landing.metricsOffline")
                  : t("landing.metricsReady")}
            </small>
          </div>
        </div>

        <div className="metric-v3">
          <strong>{pokemonCount}</strong>
          <span>{t("landing.statsPokemon")}</span>
        </div>
        <div className="metric-v3">
          <strong>{moveCount}</strong>
          <span>{t("landing.statsMoves")}</span>
        </div>
        <div className="metric-v3">
          <strong>{spriteCount}</strong>
          <span>{t("landing.statsImages")}</span>
        </div>

        <div className={`metrics-status-v3${error || !backendOnline ? " offline" : ""}`}>
          <i aria-hidden="true" />
          <span>
            {loading
              ? t("landing.progress", { progress: status.progress })
              : error || !backendOnline
                ? t("landing.systemsOffline")
                : t("landing.systemsReady")}
          </span>
        </div>
      </section>

      {/* ---- Offline-first Data Pipeline Visualizer ---- */}
      <LoadingVisualizer
        catalog={catalog}
        backendOnline={backendOnline}
        status={status}
        error={error}
        imagePreload={imagePreload}
      />

      {/* ---- v1.0.1 Engineering Highlights ---- */}
      <section className="v101-highlights" aria-label={isZh ? "核心特性亮点" : "Core Highlights"}>
        <div className="v101-chip">
          <b>{isZh ? "PUCT MCTS 双推荐" : "PUCT MCTS Coach"}</b>
          <small>
            {isZh
              ? "Sigmoid 高灵敏胜率差值，同步推荐最优招式与换人目标。"
              : "Calibrated sigmoid win-rate deltas ranking both moves and reserve switches."}
          </small>
        </div>
        <div className="v101-chip">
          <b>{isZh ? "可视化队伍仓库" : "Squad Vault & Hover"}</b>
          <small>
            {isZh
              ? "独立仓库展示 6 槽位图标，悬停即可查看能力值、评级与配招。"
              : "Dedicated 6-slot vault with instant hover stat, rating, and moveset cards."}
          </small>
        </div>
        <div className="v101-chip">
          <b>{isZh ? "训练家全页主页" : "Trainer Profile Hub"}</b>
          <small>
            {isZh
              ? "GitHub 风格下拉栏、自定义头像横幅、积分段位与可解锁头衔。"
              : "GitHub-style dropdown, customizable banners, rank points & unlockable titles."}
          </small>
        </div>
        <div className="v101-chip">
          <b>{isZh ? "双引擎一致与全离线" : "Cross-Engine Parity"}</b>
          <small>
            {isZh
              ? "Python 与 TypeScript 共享测试向量，604 张资源与图鉴全本地缓存。"
              : "Shared JSON parity vectors lock Python & TS engines; 604 assets cached offline."}
          </small>
        </div>
      </section>

      {/* ---- Loading / Offline notice ---- */}
      {loading && (
        <div className="status-banner-card">
          <div className="status-banner-copy" style={{ alignItems: "center" }}>
            <Mascot size={44} mood="think" />
            <div style={{ flex: 1 }}>
              <strong>{t("landing.loadingTitle", { step: status.step, total: status.total_steps })}</strong>
              <p>{status.message || t("landing.initializing")}</p>
              <div className="hp-bar-track" style={{ marginTop: 10 }}>
                <div
                  className="hp-bar-fill"
                  style={{ width: `${status.progress}%`, background: "var(--accent-2)" }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="status-banner-card">
          <div className="status-banner-copy">
            <div className="status-banner-icon">
              <AlertIcon size={18} />
            </div>
            <div>
              <strong>{t("landing.offlineNoticeTitle")}</strong>
              <p>{t("landing.offlineNoticeDesc")}</p>
            </div>
          </div>
          <div className="status-banner-actions">
            <button type="button" className="nav-btn nav-btn-secondary" onClick={onRetry}>
              <RefreshIcon size={15} />
              <span>{t("landing.retry")}</span>
            </button>
            {onLocalBattle && (
              <button type="button" className="nav-btn nav-btn-primary" onClick={onLocalBattle}>
                <SwordsIcon size={15} />
                <span>{t("landing.localBattleCta")}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ---- Three-step journey ---- */}
      <section className="home-journey-v3">
        <div className="journey-heading-v3">
          <div>
            <div className="section-kicker-v3">{t("landing.journeyKicker")}</div>
            <h2>
              {t("landing.journeyTitle1")} <span>{t("landing.journeyTitle2")}</span>
            </h2>
            <p>{t("landing.journeySubtitle")}</p>
          </div>
          <div className="journey-step-count">
            {t("landing.journeyStepsLabel")} <b>01 — 03</b>
          </div>
        </div>

        <div className="journey-grid-v3">
          <article className="journey-card-v3">
            <div className="journey-card-top-v3">
              <span className="journey-number-v3">01</span>
              <span className="journey-icon-v3">
                <LayersIcon size={17} />
              </span>
            </div>
            <h3>{t("landing.step1Title")}</h3>
            <p>{t("landing.step1Desc")}</p>
            <button
              type="button"
              className="journey-link-v3"
              onClick={catalog ? onStart : onLocalBattle ?? onStart}
            >
              <span>{t("landing.step1Action")}</span>
              <ArrowUpRightIcon size={15} />
            </button>
          </article>

          <article className="journey-card-v3">
            <div className="journey-card-top-v3">
              <span className="journey-number-v3">02</span>
              <span className="journey-icon-v3">
                <BarChartIcon size={17} />
              </span>
            </div>
            <div className="journey-mini-preview">
              <div className="mini-score-v3">
                <strong>88</strong>
                <small>/ 100</small>
              </div>
              <div className="mini-score-bars-v3" aria-hidden="true">
                <i /><i /><i /><i /><i />
              </div>
              <div className="mini-type-row-v3">
                {(["water", "fire", "grass", "electric"] as const).map((tp) => (
                  <TypeIcon key={tp} type={tp} size={20} title={typeName(tp)} />
                ))}
              </div>
            </div>
            <h3>{t("landing.step2Title")}</h3>
            <p>{t("landing.step2Desc")}</p>
            <button
              type="button"
              className="journey-link-v3"
              onClick={catalog ? onStart : onOpenPokedex ?? onStart}
            >
              <span>{t("landing.step2Action")}</span>
              <ArrowUpRightIcon size={15} />
            </button>
          </article>

          <article className="journey-card-v3">
            <div className="journey-card-top-v3">
              <span className="journey-number-v3">03</span>
              <span className="journey-icon-v3">
                <SwordsIcon size={17} />
              </span>
            </div>
            <div className="journey-mini-preview">
              <div className="mini-fighter-v3">
                <span>YOU · {titleCase(preview.player)}</span>
                <i><em /></i>
              </div>
              <strong className="journey-mini-vs">VS</strong>
              <div className="mini-fighter-v3 enemy-mini-v3">
                <span>NPC · {titleCase(preview.opponent)}</span>
                <i><em /></i>
              </div>
            </div>
            <h3>{t("landing.step3Title")}</h3>
            <p>{t("landing.step3Desc")}</p>
            <button
              type="button"
              className="journey-link-v3"
              onClick={onLocalBattle ?? onStart}
            >
              <span>{t("landing.step3Action")}</span>
              <ArrowUpRightIcon size={15} />
            </button>
          </article>
        </div>
      </section>

      {/* ---- Trainer journey badges ---- */}
      <JourneysCard />

      {/* ---- Bottom CTA ---- */}
      <section className="home-bottom-v3">
        <div className="bottom-emblem-v3">
          <PokeballIcon size={22} />
        </div>
        <div>
          <small>{t("landing.bottomKicker")}</small>
          <h2>{t("landing.bottomTitle")}</h2>
          <p>{t("landing.bottomDesc")}</p>
        </div>
        <button
          type="button"
          className="nav-btn nav-btn-primary"
          onClick={catalog ? onStart : onLocalBattle ?? onStart}
        >
          <span>{t("landing.bottomCta")}</span>
          <ArrowRightIcon size={15} />
        </button>
      </section>

      <footer className="home-footer-v3">{t("landing.footer")}</footer>
    </div>
  );
}

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import type { BootstrapError, CacheStatus } from "../hooks/useBootstrap";
import type { ImagePreloadState } from "../hooks/useImagePreload";
import { getPokemonSprite } from "../utils/pokemonAssets";
import { titleCase } from "../utils/format";

/**
 * Landing (home) page — v3 redesign following the unified-preview.html design
 * language: a hero with a glass battle preview, a live-data metrics strip, a
 * three-step journey, and a bottom CTA. All live data (Pokédex size, move
 * count, sprite cache) is wired to the existing bootstrap hooks.
 */
export function LandingPage({
  catalog,
  status,
  error,
  imagePreload,
  onRetry,
  onStart,
  onLocalBattle,
}: {
  catalog: PokedexCatalog | null;
  status: CacheStatus;
  error: BootstrapError | null;
  imagePreload: ImagePreloadState;
  onRetry: () => void;
  onStart: () => void;
  onLocalBattle?: () => void;
}) {
  const { t } = useTranslation();
  const loading = status.status === "NOT_STARTED" || status.status === "INITIALIZING";

  const pokemonCount = catalog ? catalog.names.length : 0;
  const moveCount = catalog ? Object.keys(catalog.moves).length : 0;
  const spriteCount = imagePreload.done ? imagePreload.total : imagePreload.loaded;

  // Randomly pick one opponent and one player Pokémon each time the catalog is
  // ready, so the landing's live arena preview varies on every visit.
  const [preview, setPreview] = useState<{ opponent: string; player: string }>({
    opponent: "pidgey",
    player: "kabutops",
  });
  useEffect(() => {
    if (!catalog || catalog.names.length < 2) return;
    const pool = [...catalog.names];
    const opponent = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    const player = pool[Math.floor(Math.random() * pool.length)];
    setPreview({ opponent, player });
  }, [catalog]);

  return (
    <div className="app home-v3">
      {/* ---- Hero ---- */}
      <section className="home-hero-v3">
        <div className="home-copy-v3">
          <div className="home-kicker-v3">
            <span className="live-dot-v3"></span>
            {t("landing.kicker")}
          </div>
          <h1 className="home-title-v3">
            {t("landing.titleLine1")}
            <br />
            <span className="title-grad">{t("landing.titleLine2")}</span>
          </h1>
          <p className="home-lead-v3">{t("landing.subtitle")}</p>

          <div className="home-actions-v3">
            <button className="nav-btn nav-btn-primary home-primary-v3" onClick={onStart} disabled={!catalog || loading}>
              ✦ {t("landing.featureTeam")}
              <b>→</b>
            </button>
            {onLocalBattle && (
              <button className="nav-btn nav-btn-secondary" onClick={onLocalBattle}>
                Local battle demo
              </button>
            )}
            {error && (
              <button className="nav-btn nav-btn-secondary" onClick={onRetry}>
                {t("landing.retry")}
              </button>
            )}
          </div>

          <div className="home-proof-v3">
            <span><i>✓</i> {t("landing.featureCache")}</span>
            <span><i>✓</i> {t("landing.featureTeam")}</span>
            <span><i>✓</i> {t("landing.featurePokedex")}</span>
          </div>
        </div>

        {/* right-side glass battle preview */}
        <div className="home-visual-v3" aria-hidden>
          <div className="visual-topline-v3">
            <span><i></i> LIVE ARENA PREVIEW</span>
            <b>01 <small>/ 151</small></b>
          </div>
          <div className="visual-stage-v3">
            <div className="visual-glow-v3 glow-blue-v3"></div>
            <div className="visual-glow-v3 glow-red-v3"></div>
            <div className="visual-ring-v3 ring-one-v3"></div>
            <div className="visual-ring-v3 ring-two-v3"></div>
            <div className="visual-ring-v3 ring-three-v3"></div>
            <div className="visual-floor-v3 floor-enemy-v3"></div>
            <div className="visual-floor-v3 floor-player-v3"></div>
            <div className="visual-pokemon-v3 pokemon-enemy-v3">
              <img src={getPokemonSprite(preview.opponent, "front")} alt={preview.opponent} />
            </div>
            <div className="visual-pokemon-v3 pokemon-player-v3">
              <img src={getPokemonSprite(preview.player, "back")} alt={preview.player} />
            </div>
            <div className="visual-vs-v3"><span>VS</span></div>
            <div className="visual-mon-tag-v3 enemy-tag-v3">
              <span className="tag-mark-v3 enemy-mark-v3">NPC</span>
              <div><small>OPPONENT</small><b>{titleCase(preview.opponent)} <i>Lv. 50</i></b></div>
            </div>
            <div className="visual-mon-tag-v3 player-tag-v3">
              <span className="tag-mark-v3 player-mark-v3">YOU</span>
              <div><small>YOUR ACTIVE</small><b>{titleCase(preview.player)} <i>Lv. 50</i></b></div>
            </div>
            <div className="visual-bottomline-v3">
              <span><i className="arena-ready-v3"></i> MATCH READY</span>
              <span>TRAINER BATTLE <b>·</b> TURN 01</span>
            </div>
          </div>
        </div>
      </section>

      {/* ---- Metrics strip (live data) ---- */}
      <section className="home-metrics-v3">
        <div className="metrics-intro-v3">
          <span className="metrics-icon-v3">◈</span>
          <div>
            <b>LOCAL DATA CACHE</b>
            <small>{loading ? t("landing.initializing") : "Ready for your next match"}</small>
          </div>
        </div>
        <div className="metric-v3"><strong>{pokemonCount || "—"}</strong><span>{t("landing.statsPokemon")}</span></div>
        <div className="metric-v3"><strong>{moveCount || "—"}</strong><span>{t("landing.statsMoves")}</span></div>
        <div className="metric-v3"><strong>{spriteCount || "—"}</strong><span>{t("landing.statsImages")}</span></div>
        <div className="metrics-status-v3">
          {loading ? (
            <><i></i>{t("landing.progress", { progress: status.progress })}</>
          ) : error ? (
            <>{t("landing.retry")}</>
          ) : (
            <><i></i> ALL SYSTEMS READY</>
          )}
        </div>
      </section>

      {/* ---- Loading / error banner ---- */}
      {loading && (
        <div className="nav-panel" style={{ marginTop: 18, padding: 18 }}>
          <div className="spinner pokeball-spinner" aria-hidden />
          <div style={{ fontWeight: 800, marginBottom: 6 }}>
            {t("landing.loadingTitle", { step: status.step, total: status.total_steps })}
          </div>
          <div className="muted" style={{ marginBottom: 10 }}>
            {status.message || t("landing.initializing")}
          </div>
          <div className="hp-bar-track" style={{ height: 10, background: "#26303f" }}>
            <div className="hp-bar-fill" style={{ width: `${status.progress}%`, background: "var(--accent-2)" }} />
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            {t("landing.progress", { progress: status.progress })}
          </div>
        </div>
      )}

      {error && (
        <div className="nav-panel" style={{ marginTop: 18, padding: 18 }}>
          <div className="error-banner">{error.banner}</div>
          <div className="muted" style={{ marginBottom: 10 }}>{error.detail}</div>
          <button className="nav-btn nav-btn-primary" onClick={onRetry}>{t("landing.retry")}</button>
        </div>
      )}

      {/* ---- Three-step journey ---- */}
      <section className="home-journey-v3">
        <div className="journey-heading-v3">
          <div>
            <div className="section-kicker-v3">YOUR PATH TO THE ARENA</div>
            <h2>Prepare. Analyze. <span>Battle.</span></h2>
            <p>Everything you need between picking your Pokémon and making the winning move.</p>
          </div>
          <div className="journey-number-v3" style={{ color: "#7792a8", fontSize: "0.5rem", letterSpacing: "1px", fontWeight: 1000, paddingBottom: "5px" }}>
            THREE STEPS <b style={{ color: "#c7d6e1", marginLeft: 9 }}>01 — 03</b>
          </div>
        </div>

        <div className="journey-grid-v3">
          <article className="journey-card-v3">
            <div className="journey-card-top-v3">
              <span className="journey-number-v3">01</span>
              <span className="journey-icon-v3">✦</span>
            </div>
            <h3 style={{ marginTop: 14 }}>Build your lineup</h3>
            <p>Choose up to six Pokémon, customize their abilities and moves, and arrange your lead.</p>
            <button className="journey-link-v3" onClick={onStart}>
              Open Team Builder <b>↗</b>
            </button>
          </article>

          <article className="journey-card-v3">
            <div className="journey-card-top-v3">
              <span className="journey-number-v3">02</span>
              <span className="journey-icon-v3">⌁</span>
            </div>
            <div className="journey-mini-analysis-v3">
              <div className="mini-score-v3"><strong>86</strong><small>/ 100</small></div>
              <div className="mini-score-bars-v3"><i></i><i></i><i></i><i></i><i></i></div>
              <div className="mini-type-row-v3"><span>WATER</span><span>ROCK</span><span>GRASS</span><span>FIRE</span></div>
            </div>
            <h3>Read your team</h3>
            <p>Check type coverage, shared weaknesses, resistances, and opportunities to balance your squad.</p>
            <button className="journey-link-v3" onClick={onStart}>
              Explore team analysis <b>↗</b>
            </button>
          </article>

          <article className="journey-card-v3">
            <div className="journey-card-top-v3">
              <span className="journey-number-v3">03</span>
              <span className="journey-icon-v3">⚔</span>
            </div>
            <div className="journey-mini-battle-v3">
              <div className="mini-fighter-v3"><span>YOU</span><b>KABUTOPS</b><i><em></em></i></div>
              <strong>VS</strong>
              <div className="mini-fighter-v3 enemy-mini-v3"><span>NPC</span><b>PIDGEY</b><i><em></em></i></div>
            </div>
            <h3>Enter the arena</h3>
            <p>Make tactical choices in turn-based battles and follow every event in the battle log.</p>
            <button className="journey-link-v3" onClick={onStart}>
              Enter Battle <b>↗</b>
            </button>
          </article>
        </div>
      </section>

      {/* ---- Bottom CTA ---- */}
      <section className="home-bottom-v3">
        <div className="bottom-emblem-v3">◉</div>
        <div>
          <small>YOUR TEAM IS WAITING</small>
          <h2>Ready to make your first move?</h2>
          <p>Start with a lineup. The arena is just one click away.</p>
        </div>
        <button className="nav-btn nav-btn-primary" onClick={onStart} disabled={!catalog || loading}>
          Build your team <b>→</b>
        </button>
      </section>

      <footer className="home-footer-v3">
        Local PokéAPI <span>·</span> FastAPI <span>·</span> React <span>—</span> {t("landing.footer")}
      </footer>
    </div>
  );
}

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon, PokedexCatalog, PokemonProfile } from "../../types";
import { ALL_TYPES, titleCase, typeName } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { computeTeamCoverage, type Grade } from "../../utils/typeCoverage";
import { rateSquadWithDistribution, recommendStandardAdditions } from "../../utils/teamRating";
import { TypeIcon } from "../TypeIcon";
import { SparklesIcon } from "../Icons";

type Chart = Record<string, Record<string, number>>;

const GRADE_BG: Record<Grade, string> = {
  excellent: "linear-gradient(145deg, var(--color-success), color-mix(in srgb, var(--color-success) 62%, var(--color-bg)))",
  solid: "linear-gradient(145deg, var(--color-info), color-mix(in srgb, var(--color-info) 62%, var(--color-bg)))",
  fair: "linear-gradient(145deg, var(--color-accent), color-mix(in srgb, var(--color-accent) 62%, var(--color-bg)))",
  weak: "linear-gradient(145deg, var(--color-danger), color-mix(in srgb, var(--color-danger) 62%, var(--color-bg)))",
  building: "linear-gradient(145deg, var(--color-muted), color-mix(in srgb, var(--color-muted) 55%, var(--color-bg)))",
};

const GRADE_RING_COLOR: Record<Grade, string> = {
  excellent: "var(--color-success)",
  solid: "var(--color-info)",
  fair: "var(--color-accent)",
  weak: "var(--color-danger)",
  building: "var(--color-muted)",
};

function ScoreRing({ score, grade }: { score: number; grade: Grade }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score));
  const offset = c * (1 - pct / 100);
  return (
    <div className="score-ring-wrap">
      <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="5"
        />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke={GRADE_RING_COLOR[grade]}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform="rotate(-90 32 32)"
          style={{ transition: "stroke-dashoffset 0.55s cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <span className="score-ring-num">{score}</span>
    </div>
  );
}

export function TeamCoveragePanel({
  team,
  chart,
  pokemonIndex,
  catalog,
  canQuickAdd = true,
  onPickSpecies,
}: {
  team: { pokemon: BuiltPokemon }[];
  chart: Chart;
  pokemonIndex?: Record<string, PokemonProfile>;
  catalog?: PokedexCatalog;
  canQuickAdd?: boolean;
  onPickSpecies?: (name: string) => void;
}) {
  const { t } = useTranslation();
  const coverage = useMemo(
    () => computeTeamCoverage(team, chart, pokemonIndex),
    [team, chart, pokemonIndex]
  );
  const distribution = useMemo(
    () => rateSquadWithDistribution(team, chart),
    [team, chart]
  );
  const standardRecs = useMemo(() => {
    if (!pokemonIndex) return [];
    return recommendStandardAdditions(team, chart, pokemonIndex, catalog, 5);
  }, [team, chart, pokemonIndex, catalog]);

  if (team.length === 0) {
    return (
      <aside className="nav-panel analysis-panel">
        <div className="score-wrap">
          <div className="score-gauge-row">
            <ScoreRing score={0} grade="building" />
            <div>
              <div className="score-label">{t("coverage.scoreLabel")}</div>
              <div className="score">
                <strong>—</strong>
                <span>/ 100</span>
              </div>
            </div>
          </div>
          <div className="grade" style={{ background: GRADE_BG.building }}>·</div>
        </div>
        <div className="analysis-block">
          <div className="muted">{t("coverage.empty")}</div>
        </div>
      </aside>
    );
  }

  const weakTypes = Object.keys(coverage.analysis.weaknesses);
  const resistTypes = Object.keys(coverage.analysis.defensiveCoverage).filter(
    (tp) => !coverage.analysis.weaknesses[tp]
  );

  const counts = ALL_TYPES.reduce(
    (acc, tp) => {
      const seg = coverage.grid[tp] ?? "neutral";
      acc[seg] = (acc[seg] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );

  const gradeLetter =
    distribution.grade === "excellent" ? "A"
      : distribution.grade === "solid" ? "B"
      : distribution.grade === "fair" ? "C"
      : distribution.grade === "weak" ? "D"
      : "·";

  const archetypeLabel =
    distribution.archetype === "ace-carry"
      ? t("coverage.archAceCarry")
      : distribution.archetype === "skewed"
        ? t("coverage.archSkewed")
        : t("coverage.archBalanced");

  return (
    <aside className="nav-panel analysis-panel">
      <div className="score-wrap">
        <div className="score-gauge-row">
          <ScoreRing score={distribution.overallScore} grade={distribution.grade} />
          <div>
            <div className="score-label">{t("coverage.scoreLabel")}</div>
            <div className="score">
              <strong>{distribution.overallScore}</strong>
              <span>/ 100</span>
            </div>
          </div>
        </div>
        <div className="grade" style={{ background: GRADE_BG[distribution.grade] }}>
          {gradeLetter}
        </div>
      </div>

      <div className="rating-breakdown-grid">
        <div className="rating-kpi">
          <small>{t("coverage.kpiCoverage")}</small>
          <b>{distribution.coverageScore}</b>
        </div>
        <div className="rating-kpi">
          <small>{t("coverage.kpiAvgMon")}</small>
          <b>{distribution.meanIndividual}</b>
        </div>
        <div className="rating-kpi">
          <small>{t("coverage.kpiSpread")}</small>
          <b>σ {distribution.stdDev}</b>
        </div>
        <div className="rating-kpi">
          <small>{t("coverage.kpiArchetype")}</small>
          <b className={`arch-tag arch-${distribution.archetype}`}>{archetypeLabel}</b>
        </div>
      </div>

      <div className="risk-row">
        <b>{t("coverage.title")}</b>
        <span className="risk-tag">
          {weakTypes.length === 0
            ? t("coverage.wellBalanced")
            : t("coverage.sharedWeakCount", { count: weakTypes.length })}
        </span>
      </div>

      <div className="coverage-bar-wrap">
        <div className="coverage-bar" aria-label={t("coverage.title")}>
          {counts.resisted > 0 && (
            <div className="coverage-seg seg-resisted" style={{ flex: counts.resisted }} title={t("coverage.segResisted")} />
          )}
          {counts.neutral > 0 && (
            <div className="coverage-seg seg-neutral" style={{ flex: counts.neutral }} title={t("coverage.segNeutral")} />
          )}
          {counts.unresisted > 0 && (
            <div className="coverage-seg seg-unresisted" style={{ flex: counts.unresisted }} title={t("coverage.segUnresisted")} />
          )}
          {counts.critical > 0 && (
            <div className="coverage-seg seg-critical" style={{ flex: counts.critical }} title={t("coverage.segCritical")} />
          )}
        </div>
      </div>

      <div className="cover-grid">
        {ALL_TYPES.map((tp) => {
          const seg = coverage.grid[tp] ?? "neutral";
          const cls =
            seg === "resisted" ? "good"
              : seg === "critical" ? "bad"
              : seg === "unresisted" ? "warn"
              : "";
          return (
            <div key={tp} className={`type-cell ${cls}`} title={typeName(tp)}>
              <TypeIcon type={tp} size={20} />
              {seg === "critical" || seg === "unresisted" ? (
                <em>{seg === "critical" ? "2×" : "–"}</em>
              ) : null}
            </div>
          );
        })}
      </div>

      {weakTypes.length > 0 && (
        <div className="analysis-block">
          <h3>{t("coverage.sharedWeaknesses")}</h3>
          <div className="chip-list">
            {weakTypes.map((tp) => (
              <span key={tp} className="nav-chip">
                <TypeIcon type={tp} size={15} />
                <span>{typeName(tp)}</span>
                <b>×{coverage.analysis.weaknesses[tp]}</b>
              </span>
            ))}
          </div>
        </div>
      )}

      {resistTypes.length > 0 && (
        <div className="analysis-block">
          <h3>{t("coverage.segResisted")}</h3>
          <div className="chip-list">
            {resistTypes.map((tp) => (
              <span key={tp} className="nav-chip">
                <TypeIcon type={tp} size={15} />
                <span>{typeName(tp)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {standardRecs.length > 0 && (
        <div className="analysis-block">
          <h3>{t("coverage.recommendTitle")}</h3>
          <div className="chip-list">
            {standardRecs.map((s) => (
              <button
                key={s.name}
                type="button"
                className="recommend-card"
                disabled={!canQuickAdd}
                onClick={() => onPickSpecies?.(s.name)}
                title={`Std score ${s.standardScore} · ${t("coverage.recommendPatches", { types: s.patches.map(typeName).join("/") || "—" })}`}
              >
                <img src={getPokemonImage(s.name, "thumb")} alt={s.name} />
                <span className="recommend-name">{titleCase(s.name)}</span>
                <span className="recommend-gain">
                  Std {s.standardScore} · {s.gain >= 0 ? `+${s.gain}` : s.gain}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="suggest">
        <SparklesIcon size={15} style={{ color: "var(--gold-text)", flexShrink: 0 }} />
        <span>
          {weakTypes.length === 0
            ? t("coverage.insightBalanced")
            : coverage.suggestedType
              ? t("coverage.insightSuggest", { type: typeName(coverage.suggestedType) })
              : t("coverage.insightGeneral")}
        </span>
      </div>
    </aside>
  );
}

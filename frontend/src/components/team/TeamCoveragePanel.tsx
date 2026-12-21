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

const GRADE_RING_COLOR: Record<Grade, string> = {
  excellent: "var(--color-success)",
  solid: "var(--color-info)",
  fair: "var(--color-accent)",
  weak: "var(--color-danger)",
  building: "var(--color-muted)",
};

const GRADE_WORD_KEY: Record<Grade, string> = {
  excellent: "coverage.gradeExcellent",
  solid: "coverage.gradeSolid",
  fair: "coverage.gradeFair",
  weak: "coverage.gradeWeak",
  building: "coverage.gradeBuilding",
};

function ScoreRing({ score, grade }: { score: number; grade: Grade }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score));
  const offset = c * (1 - pct / 100);
  return (
    <div className="tb-score-ring" role="img" aria-label={`${score} / 100`}>
      <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="var(--color-border-strong)"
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
      <span className="tb-score-ring__num">{score}</span>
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
      <aside className="tb-analysis tb-analysis--empty">
        <div className="tb-analysis__empty" role="status">
          <span className="tb-analysis__empty-icon" aria-hidden="true">
            <SparklesIcon size={20} />
          </span>
          <p>{t("coverage.empty")}</p>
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

  const gradeWord = t(GRADE_WORD_KEY[distribution.grade]);

  const archetypeLabel =
    distribution.archetype === "ace-carry"
      ? t("coverage.archAceCarry")
      : distribution.archetype === "skewed"
        ? t("coverage.archSkewed")
        : t("coverage.archBalanced");

  const insightText =
    weakTypes.length === 0
      ? t("coverage.insightBalanced")
      : coverage.suggestedType
        ? t("coverage.insightSuggest", { type: typeName(coverage.suggestedType) })
        : t("coverage.insightGeneral");

  // Strongest shared weakness: reuse the same weakness map the chip list below shows.
  const strongestWeak = weakTypes
    .map((tp) => ({ type: tp, count: coverage.analysis.weaknesses[tp] }))
    .sort((a, b) => b.count - a.count)[0];

  return (
    <aside className="tb-analysis">
      <div className="tb-insight">
        <p className="tb-insight__headline">
          <SparklesIcon size={15} aria-hidden="true" />
          <span>{insightText}</span>
        </p>
        <ul className="tb-insight__rows" aria-label={t("coverage.identityAria")}>
          {strongestWeak && (
            <li className="tb-insight__row">
              <span className="tb-dot tb-dot--danger" aria-hidden="true" />
              <span>{t("coverage.stripWeakness")}</span>
              <strong>
                {typeName(strongestWeak.type)} ×{strongestWeak.count}
              </strong>
            </li>
          )}
          {!strongestWeak && (
            <li className="tb-insight__row">
              <span className="tb-dot tb-dot--success" aria-hidden="true" />
              <span>{t("coverage.sharedWeaknesses")}</span>
              <strong>{t("coverage.wellBalanced")}</strong>
            </li>
          )}
          <li className="tb-insight__row">
            <span className="tb-dot tb-dot--success" aria-hidden="true" />
            <span>{t("coverage.stripResistance")}</span>
            <strong>
              {counts.resisted ?? 0} / {counts.neutral ?? 0}
            </strong>
          </li>
          <li className="tb-insight__row">
            <span className="tb-dot tb-dot--primary" aria-hidden="true" />
            <span>{t("coverage.stripRating")}</span>
            <strong>
              {gradeWord} · {distribution.overallScore}/100
            </strong>
          </li>
        </ul>
      </div>

      <div className="tb-score">
        <div className="tb-score__main">
          <ScoreRing score={distribution.overallScore} grade={distribution.grade} />
          <div>
            <div className="tb-score__label">{t("coverage.scoreLabel")}</div>
            <div className="tb-score__value">
              <strong>{distribution.overallScore}</strong>
              <span>/ 100</span>
            </div>
          </div>
        </div>
        <div className="tb-grade" data-grade={distribution.grade} aria-label={gradeWord}>
          {gradeLetter}
        </div>
      </div>

      <div className="rating-breakdown-grid" role="group" aria-label={t("coverage.identityAria")}>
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

      <div className="tb-matrix">
        <div className="tb-matrix__head">
          <h3>
            <span className="tb-dot tb-dot--danger" aria-hidden="true" />
            {t("coverage.title")}
          </h3>
          <span className="tb-risk-tag">
            {weakTypes.length === 0
              ? t("coverage.wellBalanced")
              : t("coverage.sharedWeakCount", { count: weakTypes.length })}
          </span>
        </div>
        <div className="tb-bar" role="img" aria-label={t("coverage.title")}>
          {counts.resisted > 0 && (
            <span
              className="tb-bar__seg tb-bar__seg--resisted"
              style={{ flex: counts.resisted }}
              title={t("coverage.segResisted")}
            />
          )}
          {counts.neutral > 0 && (
            <span
              className="tb-bar__seg tb-bar__seg--neutral"
              style={{ flex: counts.neutral }}
              title={t("coverage.segNeutral")}
            />
          )}
          {counts.unresisted > 0 && (
            <span
              className="tb-bar__seg tb-bar__seg--unresisted"
              style={{ flex: counts.unresisted }}
              title={t("coverage.segUnresisted")}
            />
          )}
          {counts.critical > 0 && (
            <span
              className="tb-bar__seg tb-bar__seg--critical"
              style={{ flex: counts.critical }}
              title={t("coverage.segCritical")}
            />
          )}
        </div>
        <div className="tb-cover-grid">
          {ALL_TYPES.map((tp) => {
            const seg = coverage.grid[tp] ?? "neutral";
            return (
              <div key={tp} className={`tb-type-cell tb-type-cell--${seg}`} title={typeName(tp)}>
                <TypeIcon type={tp} size={18} />
                {seg === "critical" || seg === "unresisted" ? (
                  <em>{seg === "critical" ? "2×" : "–"}</em>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {weakTypes.length > 0 && (
        <section className="tb-group">
          <h3 className="tb-group__title">
            <span className="tb-dot tb-dot--danger" aria-hidden="true" />
            {t("coverage.sharedWeaknesses")}
          </h3>
          <div className="tb-chip-list">
            {weakTypes.map((tp) => (
              <span key={tp} className="tb-chip tb-chip--danger">
                <TypeIcon type={tp} size={14} />
                <span>{typeName(tp)}</span>
                <b>×{coverage.analysis.weaknesses[tp]}</b>
              </span>
            ))}
          </div>
        </section>
      )}

      {resistTypes.length > 0 && (
        <section className="tb-group">
          <h3 className="tb-group__title">
            <span className="tb-dot tb-dot--success" aria-hidden="true" />
            {t("coverage.segResisted")}
          </h3>
          <div className="tb-chip-list">
            {resistTypes.map((tp) => (
              <span key={tp} className="tb-chip tb-chip--success">
                <TypeIcon type={tp} size={14} />
                <span>{typeName(tp)}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {standardRecs.length > 0 && (
        <section className="tb-group">
          <h3 className="tb-group__title">
            <span className="tb-dot tb-dot--primary" aria-hidden="true" />
            {t("coverage.recommendTitle")}
          </h3>
          <div className="tb-rec-list">
            {standardRecs.map((s) => (
              <button
                key={s.name}
                type="button"
                className="tb-rec"
                disabled={!canQuickAdd}
                onClick={() => onPickSpecies?.(s.name)}
                title={`Std score ${s.standardScore} · ${t("coverage.recommendPatches", { types: s.patches.map(typeName).join("/") || "—" })}`}
              >
                <img src={getPokemonImage(s.name, "thumb")} alt="" />
                <span className="tb-rec__name">{titleCase(s.name)}</span>
                <span className="tb-rec__gain">
                  Std {s.standardScore} · {s.gain >= 0 ? `+${s.gain}` : s.gain}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}

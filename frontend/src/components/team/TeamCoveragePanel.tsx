import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon, PokemonProfile } from "../../types";
import { ALL_TYPES, titleCase, typeName } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { computeTeamCoverage, type Grade } from "../../utils/typeCoverage";

type Chart = Record<string, Record<string, number>>;

// Emoji glyphs for the compact type-coverage grid (matches the reference design).
const TYPE_EMOJI: Record<string, string> = {
  normal: "⚪", fire: "🔥", water: "💧", electric: "⚡", grass: "🌿", ice: "❄",
  fighting: "🥊", poison: "☠", ground: "🌍", flying: "🪽", psychic: "🔮", bug: "🐛",
  rock: "🪨", ghost: "👻", dragon: "🐉", dark: "🌑", steel: "⚙️", fairy: "🧚",
};

const GRADE_BG: Record<Grade, string> = {
  excellent: "linear-gradient(145deg,#3e9c6d,#1f7148)",
  solid: "linear-gradient(145deg,#3b8cc9,#23598a)",
  fair: "linear-gradient(145deg,#d9a63f,#a9771f)",
  weak: "linear-gradient(145deg,#e16b62,#bc424e)",
  building: "linear-gradient(145deg,#5a6470,#3a424e)",
};

export function TeamCoveragePanel({
  team,
  chart,
  pokemonIndex,
  onPickSpecies,
}: {
  team: { pokemon: BuiltPokemon }[];
  chart: Chart;
  pokemonIndex?: Record<string, PokemonProfile>;
  onPickSpecies?: (name: string) => void;
}) {
  const { t } = useTranslation();
  const coverage = useMemo(
    () => computeTeamCoverage(team, chart, pokemonIndex),
    [team, chart, pokemonIndex]
  );

  if (team.length === 0) {
    return (
      <aside className="nav-panel analysis-panel">
        <div className="score-wrap">
          <div>
            <div className="score-label">{t("coverage.scoreLabel")}</div>
            <div className="score"><strong>—</strong><span>/ 100</span></div>
          </div>
          <div className="grade" style={{ background: GRADE_BG.building }}>·</div>
        </div>
        <div className="analysis-block">
          <div className="muted" style={{ fontSize: "0.68rem" }}>{t("coverage.empty")}</div>
        </div>
      </aside>
    );
  }

  const weakTypes = Object.keys(coverage.analysis.weaknesses);
  const resistTypes = Object.keys(coverage.analysis.defensiveCoverage).filter(
    (tp) => !coverage.analysis.weaknesses[tp]
  );

  return (
    <aside className="nav-panel analysis-panel">
      <div className="score-wrap">
        <div>
          <div className="score-label">{t("coverage.scoreLabel")}</div>
          <div className="score">
            <strong>{coverage.score}</strong>
            <span>/ 100</span>
          </div>
        </div>
        <div className="grade" style={{ background: GRADE_BG[coverage.grade] }}>
          {coverage.grade === "excellent" ? "A"
            : coverage.grade === "solid" ? "B"
            : coverage.grade === "fair" ? "C"
            : coverage.grade === "weak" ? "D"
            : "·"}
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

      <div className="cover-grid">
        {ALL_TYPES.map((tp) => {
          const seg = coverage.grid[tp] ?? "neutral";
          return (
            <div
              key={tp}
              className={`type-cell ${seg === "resisted" ? "good" : seg === "critical" ? "bad" : ""}`}
              title={typeName(tp)}
            >
              {TYPE_EMOJI[tp] ?? "·"}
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
                {TYPE_EMOJI[tp]} {typeName(tp)} <b>×{coverage.analysis.weaknesses[tp]}</b>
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
              <span key={tp} className="nav-chip">{TYPE_EMOJI[tp]} {typeName(tp)}</span>
            ))}
          </div>
        </div>
      )}

      {coverage.suggestions.length > 0 && (
        <div className="analysis-block">
          <h3>{t("coverage.recommendTitle")}</h3>
          <div className="chip-list">
            {coverage.suggestions.map((s) => (
              <button
                key={s.name}
                className="recommend-card"
                style={{ border: "none", cursor: "pointer", display: "inline-flex" }}
                onClick={() => onPickSpecies?.(s.name)}
                title={t("coverage.recommendPatches", { types: s.patches.map(typeName).join("/") || "—" })}
              >
                <img src={getPokemonImage(s.name, "thumb")} alt={s.name} />
                <span className="recommend-name">{titleCase(s.name)}</span>
                <span className="recommend-gain">{t("coverage.recommendGain", { gain: s.gain })}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="suggest">
        ✦ {weakTypes.length === 0
          ? "Your team has strong defensive coverage."
          : (coverage.suggestedType
            ? t("coverage.insightSuggest", { type: typeName(coverage.suggestedType) })
            : "Consider balancing your shared weaknesses.")}
      </div>
    </aside>
  );
}

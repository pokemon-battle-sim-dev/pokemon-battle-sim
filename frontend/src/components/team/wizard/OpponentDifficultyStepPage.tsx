import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog, TeamEntryInput } from "../../../types";
import { titleCase } from "../../../utils/format";
import { getPokemonImage } from "../../../utils/pokemonAssets";
import {
  ratePokemon,
  rateSquadWithDistribution,
  type OpponentTeamTier,
} from "../../../utils/teamRating";
import { LayersIcon, ShuffleIcon, SparklesIcon } from "../../Icons";

const TIERS: { id: OpponentTeamTier; labelKey: string; descKey: string }[] = [
  { id: "underdog", labelKey: "mode.oppUnderdog", descKey: "mode.oppUnderdogDesc" },
  { id: "balanced-match", labelKey: "mode.oppBalanced", descKey: "mode.oppBalancedDesc" },
  { id: "ace-carry", labelKey: "mode.oppAce", descKey: "mode.oppAceDesc" },
  { id: "elite", labelKey: "mode.oppElite", descKey: "mode.oppEliteDesc" },
  { id: "custom", labelKey: "mode.oppCustom", descKey: "mode.oppCustomDesc" },
];

export function OpponentDifficultyStepPage({
  catalog,
  playerTeam,
  opponentTeam,
  opponentTier,
  generating,
  showCustomBuilder,
  onToggleCustomBuilder,
  onSelectTier,
  onRegenerate,
  customBuilderNode,
}: {
  catalog: PokedexCatalog;
  playerTeam: TeamEntryInput[];
  opponentTeam: TeamEntryInput[];
  opponentTier: OpponentTeamTier;
  generating: boolean;
  showCustomBuilder: boolean;
  onToggleCustomBuilder: (next: boolean) => void;
  onSelectTier: (tier: OpponentTeamTier) => void;
  onRegenerate: () => void;
  customBuilderNode: React.ReactNode;
}) {
  const { t } = useTranslation();

  const playerDist = useMemo(
    () => rateSquadWithDistribution(playerTeam, catalog.type_chart),
    [playerTeam, catalog.type_chart]
  );
  const opponentDist = useMemo(
    () => rateSquadWithDistribution(opponentTeam, catalog.type_chart),
    [opponentTeam, catalog.type_chart]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="wizard-panel" aria-label={t("wizard.oppTitle")}>
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div className="wizard-panel-head">
            <h2>{t("wizard.oppTitle")}</h2>
            <p>{t("wizard.oppSubtitle")}</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="nav-btn nav-btn-secondary"
              disabled={generating}
              onClick={onRegenerate}
            >
              <ShuffleIcon size={14} />
              <span>{generating ? t("team.randomizingOpponent") : t("team.randomizeOpponent")}</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${showCustomBuilder ? "nav-btn-primary" : "nav-btn-secondary"}`}
              onClick={() => onToggleCustomBuilder(!showCustomBuilder)}
            >
              <LayersIcon size={14} />
              <span>{showCustomBuilder ? t("wizard.hideCustomOpp") : t("wizard.customizeOpp")}</span>
            </button>
          </div>
        </div>

        <div className="wizard-option-grid wizard-option-grid--five">
          {TIERS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`wizard-choice-card${opponentTier === opt.id ? " active" : ""}`}
              onClick={() => onSelectTier(opt.id)}
            >
              <span className="wizard-choice-icon">
                {opt.id === "custom" ? <LayersIcon size={18} /> : <SparklesIcon size={18} />}
              </span>
              <strong>{t(opt.labelKey)}</strong>
              <p>{t(opt.descKey)}</p>
            </button>
          ))}
        </div>

        <div className="opp-compare-grid">
          <div className="opp-compare-card">
            <div className="opp-compare-head">
              <strong>{t("wizard.comparePlayer")}</strong>
              <span className="opp-compare-score">{playerTeam.length ? playerDist.overallScore : "—"}</span>
            </div>
            <small className="muted">
              {playerTeam.length
                ? `Avg ${playerDist.meanIndividual} · σ ${playerDist.stdDev} · ${playerDist.archetype}`
                : t("coverage.empty")}
            </small>
            <div className="opp-compare-sprites">
              {playerTeam.map((e) => {
                const ind = ratePokemon(e.pokemon, catalog.type_chart);
                return (
                  <div key={e.id} className="opp-mini-mon">
                    <img src={getPokemonImage(e.pokemon.name, "thumb")} alt={e.pokemon.name} />
                    <span>{titleCase(e.pokemon.name)}</span>
                    <b>{ind.score}</b>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="opp-compare-card">
            <div className="opp-compare-head">
              <strong>{t("wizard.compareOpponent")}</strong>
              <span className="opp-compare-score">{opponentTeam.length ? opponentDist.overallScore : "—"}</span>
            </div>
            <small className="muted">
              {opponentTeam.length
                ? `Avg ${opponentDist.meanIndividual} · σ ${opponentDist.stdDev} · ${opponentDist.archetype}`
                : t("wizard.noOppYet")}
            </small>
            <div className="opp-compare-sprites">
              {opponentTeam.map((e) => {
                const ind = ratePokemon(e.pokemon, catalog.type_chart);
                return (
                  <div key={e.id} className="opp-mini-mon">
                    <img src={getPokemonImage(e.pokemon.name, "thumb")} alt={e.pokemon.name} />
                    <span>{titleCase(e.pokemon.name)}</span>
                    <b>{ind.score}</b>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {showCustomBuilder && customBuilderNode}
    </div>
  );
}

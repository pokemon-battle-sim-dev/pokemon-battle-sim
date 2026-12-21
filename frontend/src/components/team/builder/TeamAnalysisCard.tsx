import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon, PokedexCatalog, PokemonProfile } from "../../../types";
import { computeTeamCoverage } from "../../../utils/typeCoverage";
import { TeamCoveragePanel } from "../TeamCoveragePanel";
import { ShieldIcon } from "../../Icons";

/**
 * Token-styled shell around the existing TeamCoveragePanel. The panel keeps
 * its own score ring, grade and recommendation logic; only the card chrome is
 * new so the desktop rail and the mobile expandable section share one owner.
 */
export function TeamAnalysisCard({
  team,
  chart,
  pokemonIndex,
  catalog,
  canQuickAdd,
  onPickSpecies,
}: {
  team: { pokemon: BuiltPokemon }[];
  chart: Record<string, Record<string, number>>;
  pokemonIndex?: Record<string, PokemonProfile>;
  catalog?: PokedexCatalog;
  canQuickAdd: boolean;
  onPickSpecies: (name: string) => void;
}) {
  const { t } = useTranslation();
  const sharedWeakCount = useMemo(
    () => Object.keys(computeTeamCoverage(team, chart, pokemonIndex).analysis.weaknesses).length,
    [team, chart, pokemonIndex],
  );

  return (
    <section
      id="tb-team-analysis"
      className="tb-analysis-card overflow-hidden rounded-3xl border border-border bg-surface-raised shadow-lg"
      aria-label={t("builderUi.analysis.tabCoverage")}
    >
      <header className="tb-analysis-head">
        <h3 className="tb-analysis-tab">
          <ShieldIcon size={14} aria-hidden="true" />
          <span>{t("builderUi.analysis.tabCoverage")}</span>
          <span
            className="tb-analysis-tab__count"
            aria-label={t("coverage.sharedWeakCount", { count: sharedWeakCount })}
          >
            {sharedWeakCount}
          </span>
        </h3>
      </header>
      <TeamCoveragePanel
        team={team}
        chart={chart}
        pokemonIndex={pokemonIndex}
        catalog={catalog}
        canQuickAdd={canQuickAdd}
        onPickSpecies={onPickSpecies}
      />
    </section>
  );
}

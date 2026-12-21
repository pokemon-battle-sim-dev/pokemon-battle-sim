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
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
          <ShieldIcon size={15} className="text-primary-text" />
          {t("builderUi.analysis.tabCoverage")}
        </h3>
        <span className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-fg-secondary">
          {t("coverage.sharedWeakCount", { count: sharedWeakCount })}
        </span>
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

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon, PokedexCatalog } from "../types";
import { titleCase } from "../utils/format";
import { generateScoredRandomAdditions } from "../utils/randomTeam";
import { offlineBuildRandomPokemon } from "../utils/offlineBuilder";
import {
  averageTeamLevel,
  ratePokemon,
  rateSquadWithDistribution,
} from "../utils/teamRating";
import { computeTeamCoverage, type Grade } from "../utils/typeCoverage";
import { PokemonBuilder } from "../components/team/PokemonBuilder";
import { SquadVaultModal } from "../components/team/SquadVaultModal";
import { BuilderHeaderBar } from "../components/team/builder/BuilderHeaderBar";
import { SquadCard } from "../components/team/builder/SquadCard";
import { TeamAnalysisCard } from "../components/team/builder/TeamAnalysisCard";
import { TeamPoolGrid } from "../components/team/builder/TeamPoolGrid";
import { MAX_TEAM_SIZE, useTeamBuilder, type TeamSide } from "../store/teamBuilder";
import { useAccount } from "../store/account";
import { AlertIcon, RefreshIcon, SwordsIcon } from "../components/Icons";
import "../styles/wizard.css";
import "../styles/team-builder-v2.css";
import "../styles/team-builder-art.css";

const GRADE_LETTER: Record<Grade, string> = {
  excellent: "A",
  solid: "B",
  fair: "C",
  weak: "D",
  building: "\u00b7",
};

/**
 * Single-screen team editor: a compact command bar replaces the 4-step wizard,
 * the left rail owns the squad + analysis, and the species pool is always
 * visible beside it. All battle/AI/opponent behavior is delegated to the same
 * store handlers the wizard used.
 */
export function TeamBuilderPage({
  catalog,
  catalogError,
  onRetryCatalog,
  onOpenPokedex,
  onOpenBattle,
  onLocalBattle,
}: {
  catalog: PokedexCatalog | null;
  backendOnline?: boolean;
  catalogError: string | null;
  onRetryCatalog?: () => void;
  onOpenPokedex: () => void;
  onOpenBattle?: () => void;
  onStartBattle?: (battleId: string) => void;
  onLocalBattle?: () => void;
  onOpenPvp?: () => void;
}) {
  const { t } = useTranslation();
  const {
    team,
    opponentTeam,
    teamName,
    linkedTeamId,
    setTeamName,
    setLinkedTeam,
    builder,
    addToTeam,
    updateTeamEntry,
    duplicateTeamEntry,
    removeTeamEntry,
    reorderTeam,
    replaceTeam,
    clearTeam,
    openNewBuilder,
    openEditor,
    closeBuilder,
  } = useTeamBuilder();
  const { account, updateTeam } = useAccount();

  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultTab, setVaultTab] = useState<"save" | "teams">("save");
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [starterBusy, setStarterBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const linkedSaved = linkedTeamId
    ? (account?.savedTeams.find((saved) => saved.id === linkedTeamId) ?? null)
    : null;

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(id);
  }, [notice]);

  const coverage = useMemo(
    () => (catalog ? computeTeamCoverage(team, catalog.type_chart, catalog.pokemon) : null),
    [catalog, team],
  );
  const distribution = useMemo(
    () => (catalog ? rateSquadWithDistribution(team, catalog.type_chart) : null),
    [catalog, team],
  );

  if (!catalog) {
    return (
      <div className="app team-builder-page tb-page flex flex-col gap-4">
        <div className="tb-card mx-auto mt-6 flex w-full max-w-3xl flex-col gap-4 rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-8">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary-text">
              <AlertIcon size={20} />
            </span>
            <div className="min-w-0">
              <h2 className="font-heading text-xl font-bold tracking-tight text-fg sm:text-2xl">
                {catalogError ? t("landing.offlineNoticeTitle") : t("team.loading")}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-fg-secondary">
                {catalogError ?? t("landing.initializing")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onRetryCatalog && (
              <button
                type="button"
                onClick={onRetryCatalog}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 text-xs font-semibold text-fg transition-colors hover:bg-surface-hover"
              >
                <RefreshIcon size={15} />
                <span>{t("landing.retry")}</span>
              </button>
            )}
            {onLocalBattle && (
              <button
                type="button"
                onClick={onLocalBattle}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border-0 bg-primary px-4 text-xs font-bold text-on-primary transition-[filter] hover:brightness-110"
              >
                <SwordsIcon size={15} />
                <span>{t("landing.localBattleCta")}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Random additions and generated opponents follow the squad's current
    // average level (default 50 for an empty squad); every built Pokemon can
  // still be edited to its own level in the builder.
  const generatedLevel = averageTeamLevel(team);

  const buildOneSafe = async (species: string): Promise<BuiltPokemon> =>
    offlineBuildRandomPokemon(catalog, species, undefined, { level: generatedLevel });

  const quickAddRecommended = (species: string, side: TeamSide) => {
    const list = side === "opponent" ? opponentTeam : team;
    if (list.length >= MAX_TEAM_SIZE) {
      setNotice(t("team.teamFull", { max: MAX_TEAM_SIZE }));
      return;
    }
    const randomized = offlineBuildRandomPokemon(catalog, species, undefined, {
      level: generatedLevel,
    });
    const added = addToTeam(randomized, side);
    if (added) {
      const ind = ratePokemon(randomized, catalog.type_chart);
      setNotice(
      `${titleCase(species)} (${ind.tier} \u00b7 ${ind.score}) added with randomized IVs, ability, nature & moves.`,
      );
    }
  };

  const onBuilt = (pokemon: BuiltPokemon) => {
    if (builder.editTarget) {
      updateTeamEntry(builder.editTarget.entryId, pokemon, builder.editTarget.side);
      setNotice(t("team.savedEdit"));
    } else {
      const added = addToTeam(pokemon, builder.side);
      setNotice(added ? t("team.addedToTeam") : t("team.teamFull", { max: MAX_TEAM_SIZE }));
    }
    closeBuilder();
  };

  const handleCopy = (entryId: string, side: TeamSide) => {
    const ok = duplicateTeamEntry(entryId, side);
    setNotice(ok ? t("team.copied") : t("team.teamFull", { max: MAX_TEAM_SIZE }));
  };

  const generateStarterSquad = async (side: TeamSide) => {
    const list = side === "opponent" ? opponentTeam : team;
    if (list.length >= MAX_TEAM_SIZE) {
      setNotice(t("team.teamFull", { max: MAX_TEAM_SIZE }));
      return;
    }
    setStarterBusy(true);
    setError(null);
    try {
      const result = await generateScoredRandomAdditions({
        count: 3,
        existing: list,
        catalog,
        buildOne: buildOneSafe,
        level: generatedLevel,
      });
      if (result.added.length > 0) {
        replaceTeam([...list, ...result.added].slice(0, MAX_TEAM_SIZE), side);
        setNotice(
          t("team.starterBuiltScored", {
            added: result.added.length,
            score: result.score,
          }),
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarterBusy(false);
    }
  };

  const commitName = async (nextName: string) => {
    const trimmed = nextName.trim().slice(0, 48);
    if (!trimmed || trimmed === teamName) return;
    setTeamName(trimmed, "player");
    if (linkedSaved && trimmed !== linkedSaved.name) {
      try {
        await updateTeam(linkedSaved.id, { name: trimmed, entries: team, side: "player" });
        setNotice(t("wizard.savedTeamMsg", { name: trimmed }));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    } else {
      setNotice(t("builderUi.squad.named", { name: trimmed }));
    }
  };

  return (
    <div className="app team-builder-page tb-page flex flex-col gap-4 pb-24 lg:pb-0">
      <BuilderHeaderBar
        teamCount={team.length}
        teamEmpty={team.length === 0}
        starterBusy={starterBusy}
        onOpenPokedex={onOpenPokedex}
        onSaveSquad={() => {
          setVaultTab("save");
          setVaultOpen(true);
        }}
        onOpenVault={() => {
          setVaultTab("teams");
          setVaultOpen(true);
        }}
        onQuickStarter={() => void generateStarterSquad("player")}
        onClearSquad={() => clearTeam("player")}
        onOpenBattle={onOpenBattle}
      />

      {team.length === 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/25 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <strong className="block text-sm font-semibold text-fg">
              {t("team.emptyTeam")}
            </strong>
            <span className="mt-0.5 block text-xs text-fg-secondary">
              {t("team.emptyTeamSub")}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={starterBusy}
              onClick={() => void generateStarterSquad("player")}
              className="tb-btn tb-btn--save"
            >
              <span>{starterBusy ? t("team.buildingStarter") : t("team.quickStarter")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setVaultTab("teams");
                setVaultOpen(true);
              }}
              className="tb-btn tb-btn--ghost"
            >
              <span>{t("builderUi.actions.vault")}</span>
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-2xl border border-primary/30 bg-primary-soft px-4 py-2.5 text-sm font-medium text-primary-text"
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-2.5 text-sm font-medium text-danger"
        >
          {error}
        </div>
      )}

      <div className="tb-layout">
        <aside
          className="tb-side"
          aria-label={t("team.title")}
        >
          <SquadCard
            name={teamName}
            linkedTeamName={linkedSaved?.name ?? null}
            team={team}
            grade={
              team.length === 0 ? "\u2014" : distribution ? GRADE_LETTER[distribution.grade] : "\u00b7"
            }
            score={distribution?.overallScore ?? 0}
            covered={coverage?.covered ?? 0}
            total={coverage?.total ?? 0}
            sharedWeakCount={coverage ? Object.keys(coverage.analysis.weaknesses).length : 0}
            analysisOpen={analysisOpen}
            onToggleAnalysis={() => setAnalysisOpen((value) => !value)}
            onRename={commitName}
            onEdit={(entryId, pokemon) => openEditor({ entryId, side: "player", pokemon })}
            onDuplicate={(entryId) => handleCopy(entryId, "player")}
            onRemove={(entryId) => removeTeamEntry(entryId, "player")}
            onEmptySlot={() => openNewBuilder(null, "player")}
            onAddSlot={() => openNewBuilder(null, "player")}
            onReorder={(from, to) => reorderTeam(from, to, "player")}
          />
          <div className={`tb-analysis-wrap ${analysisOpen ? "block" : "hidden"} lg:block`}>
            <TeamAnalysisCard
              team={team}
              chart={catalog.type_chart}
              pokemonIndex={catalog.pokemon}
              catalog={catalog}
              canQuickAdd={team.length < MAX_TEAM_SIZE}
              onPickSpecies={(species) => quickAddRecommended(species, "player")}
            />
          </div>
        </aside>

        <div className="tb-main-col">
          <TeamPoolGrid
            catalog={catalog}
            teamLength={team.length}
            onAddRecommended={(species) => quickAddRecommended(species, "player")}
            onOpenBuilder={(species) => openNewBuilder(species, "player")}
          />
        </div>
      </div>

      <SquadVaultModal
        open={vaultOpen}
        initialTab={vaultTab}
        side="player"
        catalog={catalog}
        currentTeam={team}
        currentTeamName={teamName || linkedSaved?.name || ""}
        linkedTeamId={linkedTeamId}
        onClose={() => setVaultOpen(false)}
        onReplaceTeam={(entries, name, savedId) => {
          replaceTeam(entries, "player");
          if (savedId !== undefined) setLinkedTeam(savedId, name ?? null, "player");
          else if (name !== undefined) setTeamName(name, "player");
        }}
        onTeamNameChange={(name) => setTeamName(name, "player")}
        onLinkedTeamChange={(id, name) => setLinkedTeam(id, name, "player")}
        onNotice={setNotice}
      />

      {builder.open && (
        <PokemonBuilder
          catalog={catalog}
          initial={builder.initial}
          initialSpecies={builder.species}
          initialLevel={generatedLevel}
          onBuilt={onBuilt}
          onCancel={closeBuilder}
        />
      )}
    </div>
  );
}

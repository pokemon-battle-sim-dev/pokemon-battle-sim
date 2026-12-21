import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../types";
import { titleCase } from "../utils/format";
import { generateScoredRandomAdditions } from "../utils/randomTeam";
import { offlineBuildRandomPokemon } from "../utils/offlineBuilder";
import {
  averageTeamLevel,
  generateOpponentByTier,
  ratePokemon,
  type OpponentTeamTier,
} from "../utils/teamRating";
import type { PlayMode } from "../components/team/ModeEntryPanel";
import { ModeStepPage } from "../components/team/wizard/ModeStepPage";
import { AiDifficultyStepPage } from "../components/team/wizard/AiDifficultyStepPage";
import { SquadBuilderStepPage } from "../components/team/wizard/SquadBuilderStepPage";
import { OpponentDifficultyStepPage } from "../components/team/wizard/OpponentDifficultyStepPage";
import { PokemonBuilder } from "../components/team/PokemonBuilder";
import { MAX_TEAM_SIZE, useTeamBuilder, type TeamSide } from "../store/teamBuilder";
import {
  AlertIcon,
  ArrowRightIcon,
  BookIcon,
  CheckIcon,
  RefreshIcon,
  SwordsIcon,
} from "../components/Icons";
import "../styles/wizard.css";

type WizardStep = "mode" | "ai" | "team" | "opponent";

const STEPS: { id: WizardStep; titleKey: string; subKey: string }[] = [
  { id: "mode", titleKey: "wizard.stepMode", subKey: "wizard.stepModeSub" },
  { id: "ai", titleKey: "wizard.stepAi", subKey: "wizard.stepAiSub" },
  { id: "team", titleKey: "wizard.stepTeam", subKey: "wizard.stepTeamSub" },
  { id: "opponent", titleKey: "wizard.stepOpp", subKey: "wizard.stepOppSub" },
];

export function TeamBuilderPage({
  catalog,
  backendOnline = true,
  catalogError,
  onRetryCatalog,
  onOpenPokedex,
  onStartBattle,
  onLocalBattle,
  onOpenPvp,
}: {
  catalog: PokedexCatalog | null;
  backendOnline?: boolean;
  catalogError: string | null;
  onRetryCatalog?: () => void;
  onOpenPokedex: () => void;
  onStartBattle: (battleId: string) => void;
  onLocalBattle?: () => void;
  onOpenPvp?: () => void;
}) {
  const { t } = useTranslation();
  const {
    team,
    opponentTeam,
    teamName,
    opponentTeamName,
    linkedTeamId,
    linkedOpponentTeamId,
    aiDifficulty,
    setAiDifficulty,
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

  const [step, setStep] = useState<WizardStep>(() => (builder.open ? "team" : "mode"));
  const [playMode, setPlayMode] = useState<PlayMode>("pve-local");
  const [opponentTier, setOpponentTier] = useState<OpponentTeamTier>("balanced-match");
  const [showCustomOpp, setShowCustomOpp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [starterBusy, setStarterBusy] = useState(false);
  const [oppBusy, setOppBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // When navigating directly from Pokédex "Select & Build", jump to the target squad step.
  useEffect(() => {
    if (builder.open) {
      setStep(builder.side === "opponent" ? "opponent" : "team");
      if (builder.side === "opponent") setShowCustomOpp(true);
    }
  }, [builder.open, builder.side]);

  if (!catalog) {
    return (
      <div className="app">
        <div className="page-heading">
          <div>
            <div className="nav-kicker">{t("team.kicker")}</div>
            <h1>{t("team.title")}</h1>
            <p>{t("team.subtitle")}</p>
          </div>
        </div>

        <div className="status-banner-card">
          <div className="status-banner-copy">
            <div className="status-banner-icon">
              <AlertIcon size={18} />
            </div>
            <div>
              <strong>{catalogError ? t("landing.offlineNoticeTitle") : t("team.loading")}</strong>
              <p>{catalogError ?? t("landing.initializing")}</p>
            </div>
          </div>
          <div className="status-banner-actions">
            {onRetryCatalog && (
              <button type="button" className="nav-btn nav-btn-secondary" onClick={onRetryCatalog}>
                <RefreshIcon size={15} />
                <span>{t("landing.retry")}</span>
              </button>
            )}
            {onLocalBattle && (
              <button type="button" className="nav-btn nav-btn-primary" onClick={onLocalBattle}>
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
  // average level (default 50 for an empty squad); every built Pokémon can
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
      setNotice(`${titleCase(species)} (${ind.tier} · ${ind.score}) added with randomized IVs, ability, nature & moves.`);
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
          })
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarterBusy(false);
    }
  };

  const generateTieredOpponent = (tier: Exclude<OpponentTeamTier, "custom">) => {
    setOppBusy(true);
    setError(null);
    try {
      const res = generateOpponentByTier(tier, team, catalog);
      replaceTeam(res.entries, "opponent");
      setOpponentTier(tier);
      setNotice(
        t("mode.opponentGenerated", {
          tier: t(
            tier === "underdog"
              ? "mode.oppUnderdog"
              : tier === "ace-carry"
                ? "mode.oppAce"
                : tier === "elite"
                  ? "mode.oppElite"
                  : "mode.oppBalanced"
          ),
          score: res.rating.overallScore,
          avg: res.rating.meanIndividual,
          std: res.rating.stdDev,
        })
      );
    } finally {
      setOppBusy(false);
    }
  };

  const startOnlineBattle = async () => {
    if (!team.length) return;
    setBusy(true);
    setError(null);
    try {
      let opp: TeamEntryInput[] = opponentTeam;
      if (opp.length === 0) {
        const result = await generateScoredRandomAdditions({
          count: Math.min(MAX_TEAM_SIZE, Math.max(1, team.length)),
          existing: [],
          catalog,
          buildOne: buildOneSafe,
          level: generatedLevel,
        });
        opp = result.added;
      }
      const res = await api.createBattle({
        player_team: team,
        opponent_team: opp,
        mode: "normal",
      });
      onStartBattle(res.battle_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const launchSelectedMode = () => {
    if (playMode === "pve-online") {
      if (!team.length) {
        setNotice(t("team.needOne"));
        setStep("team");
        return;
      }
      void startOnlineBattle();
      return;
    }
    if (opponentTeam.length === 0 && opponentTier !== "custom" && team.length > 0) {
      const res = generateOpponentByTier(opponentTier, team, catalog);
      replaceTeam(res.entries, "opponent");
    }
    onLocalBattle?.();
  };

  const stepIdx = STEPS.findIndex((s) => s.id === step);

  const renderSquadEditor = (side: TeamSide) => {
    const list = side === "opponent" ? opponentTeam : team;
    const currentName = side === "opponent" ? opponentTeamName : teamName;
    const currentLinkedId = side === "opponent" ? linkedOpponentTeamId : linkedTeamId;
    return (
      <SquadBuilderStepPage
        side={side}
        catalog={catalog}
        team={list}
        teamName={currentName}
        linkedTeamId={currentLinkedId}
        starterBusy={starterBusy}
        onBuildNew={() => openNewBuilder(null, side)}
        onEdit={(entry) => openEditor({ entryId: entry.id, side, pokemon: entry.pokemon })}
        onCopy={(entryId) => handleCopy(entryId, side)}
        onRemove={(entryId) => removeTeamEntry(entryId, side)}
        onReorder={(from, to) => reorderTeam(from, to, side)}
        onReplace={(entries, nextName, savedId) => {
          replaceTeam(entries, side);
          if (savedId !== undefined) setLinkedTeam(savedId, nextName ?? null, side);
          else if (nextName !== undefined) setTeamName(nextName, side);
        }}
        onTeamNameChange={(name) => setTeamName(name, side)}
        onLinkedTeamChange={(id, name) => setLinkedTeam(id, name, side)}
        onClear={() => clearTeam(side)}
        onQuickStarter={() => void generateStarterSquad(side)}
        onQuickAddRecommended={(species) => quickAddRecommended(species, side)}
        onNotice={setNotice}
      />
    );
  };

  return (
    <div className="app team-builder-page">
      <div className="page-heading">
        <div>
          <div className="nav-kicker">{t("team.kicker")}</div>
          <h1>{t("team.title")}</h1>
          <p>{t("team.subtitle")}</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="nav-btn nav-btn-secondary" onClick={onOpenPokedex}>
            <BookIcon size={15} />
            <span>{t("team.openPokedex")}</span>
          </button>
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            disabled={playMode === "pve-online" && (!team.length || busy || !backendOnline)}
            onClick={launchSelectedMode}
          >
            <SwordsIcon size={16} />
            <span>
              {busy
                ? t("team.generating")
                : playMode === "pve-online"
                  ? t("mode.startOnline")
                  : t("mode.startLocal")}
            </span>
            <ArrowRightIcon size={15} />
          </button>
        </div>
      </div>

      {/* 4-Step Progress Stepper */}
      <nav className="wizard-stepper" aria-label="Setup steps">
        {STEPS.map((s, idx) => {
          const active = s.id === step;
          const done = idx < stepIdx;
          return (
            <button
              key={s.id}
              type="button"
              className={`wizard-step-btn${active ? " active" : ""}${done ? " done" : ""}`}
              aria-current={active ? "step" : undefined}
              onClick={() => setStep(s.id)}
            >
              <span className="wizard-step-num">{done ? <CheckIcon size={13} /> : idx + 1}</span>
              <span className="wizard-step-copy">
                <strong>{t(s.titleKey)}</strong>
                <small>{t(s.subKey)}</small>
              </span>
            </button>
          );
        })}
      </nav>

      {notice && (
        <div className="nav-chip" style={{ marginBottom: 14 }}>
          {notice}
        </div>
      )}
      {error && <div className="error-banner">{error}</div>}

      {step === "mode" && (
        <ModeStepPage
          playMode={playMode}
          backendOnline={backendOnline}
          onChangeMode={setPlayMode}
          onOpenPvp={onOpenPvp}
        />
      )}

      {step === "ai" && (
        <AiDifficultyStepPage
          aiDifficulty={aiDifficulty}
          onChangeAiDifficulty={setAiDifficulty}
        />
      )}

      {step === "team" && renderSquadEditor("player")}

      {step === "opponent" && (
        <OpponentDifficultyStepPage
          catalog={catalog}
          playerTeam={team}
          opponentTeam={opponentTeam}
          opponentTier={opponentTier}
          generating={oppBusy}
          showCustomBuilder={showCustomOpp}
          onToggleCustomBuilder={setShowCustomOpp}
          onSelectTier={(tier) => {
            setOpponentTier(tier);
            if (tier === "custom") setShowCustomOpp(true);
            else generateTieredOpponent(tier);
          }}
          onRegenerate={() =>
            generateTieredOpponent(opponentTier === "custom" ? "balanced-match" : opponentTier)
          }
          customBuilderNode={renderSquadEditor("opponent")}
        />
      )}

      <footer className="wizard-footer">
        <button
          type="button"
          className="nav-btn nav-btn-secondary"
          disabled={stepIdx === 0}
          onClick={() => setStep(STEPS[Math.max(0, stepIdx - 1)].id)}
        >
          <span>{t("wizard.back")}</span>
        </button>

        <div className="wizard-footer-right">
          {stepIdx < STEPS.length - 1 ? (
            <button
              type="button"
              className="nav-btn nav-btn-primary"
              onClick={() => setStep(STEPS[Math.min(STEPS.length - 1, stepIdx + 1)].id)}
            >
              <span>{t("wizard.next")}: {t(STEPS[stepIdx + 1].titleKey)}</span>
              <ArrowRightIcon size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="nav-btn nav-btn-primary"
              disabled={playMode === "pve-online" && (!team.length || busy || !backendOnline)}
              onClick={launchSelectedMode}
            >
              <SwordsIcon size={16} />
              <span>
                {busy
                  ? t("team.generating")
                  : playMode === "pve-online"
                    ? t("mode.startOnline")
                    : t("mode.startLocal")}
              </span>
              <ArrowRightIcon size={15} />
            </button>
          )}
        </div>
      </footer>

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

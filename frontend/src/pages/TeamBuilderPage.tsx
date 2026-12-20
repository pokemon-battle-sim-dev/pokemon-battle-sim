import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DndContext, DragOverlay, pointerWithin } from "@dnd-kit/core";
import type { DragStartEvent, DragOverEvent, DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import { api } from "../api/client";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../types";
import { titleCase } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { generateScoredRandomAdditions } from "../utils/randomTeam";
import { offlineBuildRandomPokemon } from "../utils/offlineBuilder";
import {
  generateOpponentByTier,
  ratePokemon,
  type OpponentTeamTier,
} from "../utils/teamRating";
import { ModeEntryPanel, type PlayMode } from "../components/team/ModeEntryPanel";
import { PokemonBuilder } from "../components/team/PokemonBuilder";
import { SortableTeamCard } from "../components/team/SortableTeamCard";
import { TeamDropZone } from "../components/team/TeamDropZone";
import { TeamCoveragePanel } from "../components/team/TeamCoveragePanel";
import { MAX_TEAM_SIZE, useTeamBuilder, type TeamSide } from "../store/teamBuilder";
import { useTeamDragSensors } from "../hooks/useTeamDrag";
import {
  AlertIcon,
  ArrowRightIcon,
  BookIcon,
  PlusIcon,
  RefreshIcon,
  ShuffleIcon,
  SparklesIcon,
  SwordsIcon,
  TrashIcon,
} from "../components/Icons";

interface ActiveDrag {
  id: string;
  pokemon: BuiltPokemon;
}

export function TeamBuilderPage({
  catalog,
  backendOnline = true,
  catalogError,
  onRetryCatalog,
  onOpenPokedex,
  onStartBattle,
  onLocalBattle,
}: {
  catalog: PokedexCatalog | null;
  backendOnline?: boolean;
  catalogError: string | null;
  onRetryCatalog?: () => void;
  onOpenPokedex: () => void;
  onStartBattle: (battleId: string) => void;
  onLocalBattle?: () => void;
}) {
  const { t } = useTranslation();
  const {
    team,
    opponentTeam,
    aiDifficulty,
    setAiDifficulty,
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

  const [activeSide, setActiveSide] = useState<TeamSide>("player");
  const [playMode, setPlayMode] = useState<PlayMode>("pve-local");
  const [opponentTier, setOpponentTier] = useState<OpponentTeamTier>("balanced-match");
  const [busy, setBusy] = useState(false);
  const [starterBusy, setStarterBusy] = useState(false);
  const [oppBusy, setOppBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [hoverTeam, setHoverTeam] = useState(false);
  const sensors = useTeamDragSensors();

  const activeTeam = activeSide === "opponent" ? opponentTeam : team;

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

  const buildOneSafe = async (species: string): Promise<BuiltPokemon> => {
    // Always randomize IV spread (±10%), ability, nature, and moves for new generations.
    return offlineBuildRandomPokemon(catalog, species);
  };

  const quickAddRecommended = (species: string) => {
    if (activeTeam.length >= MAX_TEAM_SIZE) {
      setNotice(t("team.teamFull", { max: MAX_TEAM_SIZE }));
      return;
    }
    const randomized = offlineBuildRandomPokemon(catalog, species);
    const added = addToTeam(randomized, activeSide);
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

  const handleCopy = (entryId: string) => {
    const ok = duplicateTeamEntry(entryId, activeSide);
    setNotice(ok ? t("team.copied") : t("team.teamFull", { max: MAX_TEAM_SIZE }));
  };

  // Fixed Quick Starter: strictly capped at MAX_TEAM_SIZE (e.g. 4 + up to 3 -> adds at most 2, never 7).
  // Uses randomized builds and keeps candidates that pass progressive type-coverage scoring.
  const generateStarterSquad = async () => {
    if (activeTeam.length >= MAX_TEAM_SIZE) {
      setNotice(t("team.teamFull", { max: MAX_TEAM_SIZE }));
      return;
    }
    setStarterBusy(true);
    setError(null);
    try {
      const result = await generateScoredRandomAdditions({
        count: 3,
        existing: activeTeam,
        catalog,
        buildOne: buildOneSafe,
      });
      if (result.added.length > 0) {
        replaceTeam([...activeTeam, ...result.added].slice(0, MAX_TEAM_SIZE), activeSide);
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

  const launchSelectedMode = () => {
    if (playMode === "pve-online") {
      if (!team.length) {
        setNotice(t("team.needOne"));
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

  const randomizeOpponentTeam = async () => {
    generateTieredOpponent(opponentTier === "custom" ? "balanced-match" : opponentTier);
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

  const onDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    if (id.startsWith("team:")) {
      const entry = activeTeam.find((e) => `team:${e.id}` === id);
      if (entry) setActiveDrag({ id, pokemon: entry.pokemon });
    }
  };

  const onDragOver = (event: DragOverEvent) => {
    const over = event.over ? String(event.over.id) : null;
    setHoverTeam(!!over && (over === "team-drop" || over.startsWith("team:")));
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDrag(null);
    setHoverTeam(false);
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    if (activeId.startsWith("team:")) {
      const from = activeTeam.findIndex((e) => `team:${e.id}` === activeId);
      const to = overId.startsWith("team:")
        ? activeTeam.findIndex((e) => `team:${e.id}` === overId)
        : -1;
      if (from >= 0 && to >= 0 && from !== to) reorderTeam(from, to, activeSide);
    }
  };

  const onDragCancel = () => {
    setActiveDrag(null);
    setHoverTeam(false);
  };

  const teamIds = activeTeam.map((e) => `team:${e.id}`);
  const emptySlotsCount = activeTeam.length > 0 ? Math.max(0, MAX_TEAM_SIZE - activeTeam.length) : 0;

  return (
    <div className="app">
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
            disabled={oppBusy}
            onClick={randomizeOpponentTeam}
          >
            <ShuffleIcon size={15} />
            <span>{oppBusy ? t("team.randomizingOpponent") : t("team.randomizeOpponent")}</span>
          </button>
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
        </div>
      </div>

      <ModeEntryPanel
        playMode={playMode}
        backendOnline={backendOnline}
        aiDifficulty={aiDifficulty}
        opponentTier={opponentTier}
        onChangeMode={setPlayMode}
        onChangeAiDifficulty={setAiDifficulty}
        onChangeOpponentTier={setOpponentTier}
        onGenerateOpponent={generateTieredOpponent}
        generatingOpponent={oppBusy}
      />

      {notice && (
        <div className="nav-chip" style={{ marginBottom: 14 }}>
          {notice}
        </div>
      )}
      {error && <div className="error-banner">{error}</div>}

      <div className="builder-layout">
        <div>
          <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`nav-btn ${activeSide === "player" ? "nav-btn-primary" : "nav-btn-secondary"}`}
              onClick={() => setActiveSide("player")}
            >
              <span>{t("team.myTeamTab", { count: team.length, max: MAX_TEAM_SIZE })}</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${activeSide === "opponent" ? "nav-btn-primary" : "nav-btn-secondary"}`}
              onClick={() => setActiveSide("opponent")}
            >
              <span>{t("team.opponentTeamTab", { count: opponentTeam.length, max: MAX_TEAM_SIZE })}</span>
            </button>
          </div>

          <DndContext
            sensors={sensors}
            collisionDetection={pointerWithin}
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDragEnd={onDragEnd}
            onDragCancel={onDragCancel}
          >
            <section className="nav-panel">
              <div className="panel-head">
                <div>
                  <h2>
                    <SwordsIcon size={18} style={{ color: "var(--gold-text)" }} />
                    <span>
                      {activeSide === "player"
                        ? t("team.teamTitle", { count: team.length, max: MAX_TEAM_SIZE })
                        : t("team.opponentTeamTitle", { count: opponentTeam.length, max: MAX_TEAM_SIZE })}
                    </span>
                  </h2>
                  <p>{activeSide === "player" ? t("team.teamHint") : t("team.opponentTeamHint")}</p>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="nav-btn nav-btn-secondary"
                    style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                    disabled={activeTeam.length >= MAX_TEAM_SIZE}
                    onClick={() => openNewBuilder(null, activeSide)}
                  >
                    <PlusIcon size={14} />
                    <span>{t("team.buildPokemon")}</span>
                  </button>
                  <button
                    type="button"
                    className="nav-btn nav-btn-secondary"
                    style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                    disabled={starterBusy || activeTeam.length >= MAX_TEAM_SIZE}
                    onClick={generateStarterSquad}
                  >
                    <SparklesIcon size={14} />
                    <span>{starterBusy ? t("team.buildingStarter") : t("team.quickStarter")}</span>
                  </button>
                  {activeTeam.length > 0 && (
                    <button
                      type="button"
                      className="nav-btn nav-btn-secondary"
                      style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                      onClick={() => clearTeam(activeSide)}
                    >
                      <TrashIcon size={14} />
                      <span>{t("team.clearTeam")}</span>
                    </button>
                  )}
                  <span className="count">{activeTeam.length} / {MAX_TEAM_SIZE}</span>
                </div>
              </div>

              <TeamDropZone active={hoverTeam}>
                <div className="team-grid">
                  {activeTeam.length === 0 && (
                    <div className="slot-empty-banner">
                      <span className="plus">
                        <PlusIcon size={18} />
                      </span>
                      <strong style={{ color: "var(--text)", fontSize: "0.95rem" }}>
                        {t("team.emptyTeam")}
                      </strong>
                      <span style={{ fontSize: "0.82rem", maxWidth: 420 }}>
                        {t("team.emptyTeamSub")}
                      </span>
                      <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="nav-btn nav-btn-secondary"
                          style={{ padding: "8px 14px", fontSize: "0.82rem" }}
                          onClick={() => openNewBuilder(null, activeSide)}
                        >
                          <PlusIcon size={14} />
                          <span>{t("team.buildPokemon")}</span>
                        </button>
                        <button
                          type="button"
                          className="nav-btn nav-btn-primary"
                          style={{ padding: "8px 14px", fontSize: "0.82rem" }}
                          disabled={starterBusy}
                          onClick={generateStarterSquad}
                        >
                          <SparklesIcon size={14} />
                          <span>{starterBusy ? t("team.buildingStarter") : t("team.quickStarter")}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <SortableContext items={teamIds} strategy={rectSortingStrategy}>
                    {activeTeam.map((entry, idx) => (
                      <SortableTeamCard
                        key={entry.id}
                        entryId={entry.id}
                        pokemon={entry.pokemon}
                        index={idx}
                        individualRating={ratePokemon(entry.pokemon, catalog.type_chart)}
                        canCopy={activeTeam.length < MAX_TEAM_SIZE}
                        onCopy={() => handleCopy(entry.id)}
                        onEdit={() =>
                          openEditor({ entryId: entry.id, side: activeSide, pokemon: entry.pokemon })
                        }
                        onRemove={() => removeTeamEntry(entry.id, activeSide)}
                      />
                    ))}
                  </SortableContext>

                  {Array.from({ length: emptySlotsCount }).map((_, idx) => (
                    <button
                      key={`empty-${idx}`}
                      type="button"
                      className="slot-empty-slot"
                      onClick={() => openNewBuilder(null, activeSide)}
                    >
                      <span className="plus">
                        <PlusIcon size={16} />
                      </span>
                      <span>{t("team.emptySlotLabel", { num: activeTeam.length + idx + 1 })}</span>
                    </button>
                  ))}
                </div>
              </TeamDropZone>

              {activeTeam.length > 0 && (
                <div className="muted" style={{ padding: "4px 20px 16px", fontSize: "0.8rem" }}>
                  {t("team.order", {
                    order: activeTeam.map((e, i) => `${i + 1}. ${titleCase(e.pokemon.name)}`).join(" → "),
                  })}
                </div>
              )}
            </section>

            <DragOverlay>
              {activeDrag ? (
                <div className="drag-overlay-card">
                  <img src={getPokemonImage(activeDrag.pokemon.name, "thumb")} alt="" />
                  <span>{titleCase(activeDrag.pokemon.name)}</span>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        </div>

        <TeamCoveragePanel
          team={activeTeam}
          chart={catalog.type_chart}
          pokemonIndex={catalog.pokemon}
          catalog={catalog}
          canQuickAdd={activeTeam.length < MAX_TEAM_SIZE}
          onPickSpecies={quickAddRecommended}
        />
      </div>

      {builder.open && (
        <PokemonBuilder
          catalog={catalog}
          initial={builder.initial}
          initialSpecies={builder.species}
          onBuilt={onBuilt}
          onCancel={closeBuilder}
        />
      )}
    </div>
  );
}

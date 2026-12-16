import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DndContext, DragOverlay, pointerWithin } from "@dnd-kit/core";
import type { DragStartEvent, DragOverEvent, DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import { api } from "../api/client";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../types";
import { titleCase } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { PokemonBuilder } from "../components/team/PokemonBuilder";
import { DraggablePoolCard } from "../components/team/DraggablePoolCard";
import { SortableTeamCard } from "../components/team/SortableTeamCard";
import { TeamDropZone } from "../components/team/TeamDropZone";
import { TeamCoveragePanel } from "../components/team/TeamCoveragePanel";
import { useTeamBuilder } from "../store/teamBuilder";
import { useTeamDragSensors } from "../hooks/useTeamDrag";
import {
  AlertIcon,
  ArrowRightIcon,
  BookIcon,
  LayersIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  SwordsIcon,
} from "../components/Icons";

const MAX_TEAM = 6;

const STARTER_PRESETS = [
  { species: "charizard", moves: ["flamethrower", "air-slash", "dragon-pulse", "roost"] },
  { species: "lapras", moves: ["surf", "ice-beam", "thunderbolt", "psychic"] },
  { species: "jolteon", moves: ["thunderbolt", "shadow-ball", "signal-beam", "quick-attack"] },
];

interface ActiveDrag {
  id: string;
  type: "pool" | "team";
  pokemon: BuiltPokemon;
}

export function TeamBuilderPage({
  catalog,
  catalogError,
  onRetryCatalog,
  onOpenPokedex,
  onStartBattle,
  onLocalBattle,
}: {
  catalog: PokedexCatalog | null;
  catalogError: string | null;
  onRetryCatalog?: () => void;
  onOpenPokedex: () => void;
  onStartBattle: (battleId: string) => void;
  onLocalBattle?: () => void;
}) {
  const { t } = useTranslation();
  const {
    pool,
    team,
    builder,
    addToPool,
    updatePoolEntry,
    removePoolEntry,
    addToTeam,
    updateTeamEntry,
    removeTeamEntry,
    reorderTeam,
    openNewBuilder,
    openEditor,
    closeBuilder,
  } = useTeamBuilder();

  const [busy, setBusy] = useState(false);
  const [starterBusy, setStarterBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [hoverTeam, setHoverTeam] = useState(false);
  const sensors = useTeamDragSensors();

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

  const onBuilt = (pokemon: BuiltPokemon) => {
    if (builder.editTarget) {
      if (builder.editTarget.source === "pool") {
        updatePoolEntry(builder.editTarget.entryId, pokemon);
      } else {
        updateTeamEntry(builder.editTarget.entryId, pokemon);
      }
      setNotice(t("team.savedEdit"));
    } else {
      addToPool(pokemon);
      setNotice(t("team.savedToPool"));
    }
    closeBuilder();
  };

  const addToTeamWithLimit = (pokemon: BuiltPokemon) => {
    if (team.length >= MAX_TEAM) {
      setNotice(t("team.teamFull", { max: MAX_TEAM }));
      return;
    }
    addToTeam(pokemon);
    setNotice(t("team.addedToTeam"));
  };

  const generateStarterSquad = async () => {
    setStarterBusy(true);
    setError(null);
    try {
      const available = new Set(catalog.names);
      const picks = STARTER_PRESETS.filter((p) => available.has(p.species));
      const targets = picks.length
        ? picks
        : catalog.names.slice(0, 3).map((sp) => ({ species: sp, moves: undefined as string[] | undefined }));

      for (const item of targets) {
        if (team.length >= MAX_TEAM) break;
        const validMoves = item.moves?.filter((m) => Boolean(catalog.moves[m]));
        const built = await api.buildPokemon({
          name: item.species,
          moves: validMoves && validMoves.length ? validMoves : undefined,
        });
        addToPool(built);
        addToTeam(built);
      }
      setNotice(t("team.starterBuilt"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarterBusy(false);
    }
  };

  const startBattle = async () => {
    if (!team.length) return;
    setBusy(true);
    setError(null);
    try {
      const playerSpecies = new Set(team.map((tm) => tm.pokemon.name));
      const opponentPool = catalog.names.filter((n) => !playerSpecies.has(n)) as string[];
      const opponentTeam: TeamEntryInput[] = [];
      const used = new Set<string>();
      for (let i = 0; i < team.length; i++) {
        const candidates = opponentPool.filter((n) => !used.has(n));
        const species = candidates.length
          ? candidates[Math.floor(Math.random() * candidates.length)]
          : opponentPool[0];
        used.add(species);
        const pokemon = await api.buildPokemon({ name: species, randomize_ivs: true });
        opponentTeam.push({ id: crypto.randomUUID(), pokemon });
      }
      const res = await api.createBattle({
        player_team: team,
        opponent_team: opponentTeam,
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
    if (id.startsWith("pool:")) {
      const entry = pool.find((e) => `pool:${e.id}` === id);
      if (entry) setActiveDrag({ id, type: "pool", pokemon: entry.pokemon });
    } else if (id.startsWith("team:")) {
      const entry = team.find((e) => `team:${e.id}` === id);
      if (entry) setActiveDrag({ id, type: "team", pokemon: entry.pokemon });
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
      const from = team.findIndex((e) => `team:${e.id}` === activeId);
      const to = overId.startsWith("team:")
        ? team.findIndex((e) => `team:${e.id}` === overId)
        : -1;
      if (from >= 0 && to >= 0 && from !== to) reorderTeam(from, to);
      return;
    }

    if (activeId.startsWith("pool:")) {
      const entry = pool.find((e) => `pool:${e.id}` === activeId);
      if (!entry) return;
      if (overId === "team-drop" || overId.startsWith("team:")) {
        addToTeamWithLimit(entry.pokemon);
      }
    }
  };

  const onDragCancel = () => {
    setActiveDrag(null);
    setHoverTeam(false);
  };

  const teamIds = team.map((e) => `team:${e.id}`);
  const emptySlotsCount = team.length > 0 ? Math.max(0, MAX_TEAM - team.length) : 0;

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
          {team.length < MAX_TEAM && (
            <button
              type="button"
              className="nav-btn nav-btn-secondary"
              disabled={starterBusy}
              onClick={generateStarterSquad}
            >
              <SparklesIcon size={15} />
              <span>{starterBusy ? t("team.buildingStarter") : t("team.quickStarter")}</span>
            </button>
          )}
          <button
            type="button"
            className="nav-btn nav-btn-primary"
            disabled={!team.length || busy}
            onClick={startBattle}
          >
            <SwordsIcon size={16} />
            <span>{busy ? t("team.generating") : t("team.startBattle")}</span>
            <ArrowRightIcon size={15} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="nav-chip" style={{ marginBottom: 14 }}>
          {notice}
        </div>
      )}
      {error && <div className="error-banner">{error}</div>}

      <div className="builder-layout">
        <div>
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
                    <span>{t("team.teamTitle", { count: team.length, max: MAX_TEAM })}</span>
                  </h2>
                  <p>{t("team.teamHint")}</p>
                </div>
                <span className="count">{team.length} / {MAX_TEAM}</span>
              </div>

              <TeamDropZone active={hoverTeam}>
                <div className="team-grid">
                  {team.length === 0 && (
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
                          onClick={() => openNewBuilder()}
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
                    {team.map((entry, idx) => (
                      <SortableTeamCard
                        key={entry.id}
                        entryId={entry.id}
                        pokemon={entry.pokemon}
                        index={idx}
                        onEdit={() =>
                          openEditor({ entryId: entry.id, source: "team", pokemon: entry.pokemon })
                        }
                        onRemove={() => removeTeamEntry(entry.id)}
                      />
                    ))}
                  </SortableContext>

                  {Array.from({ length: emptySlotsCount }).map((_, idx) => (
                    <div key={`empty-${idx}`} className="slot-empty-slot">
                      <span className="plus">
                        <PlusIcon size={16} />
                      </span>
                      <span>{t("team.emptySlotLabel", { num: team.length + idx + 1 })}</span>
                    </div>
                  ))}
                </div>
              </TeamDropZone>

              {team.length > 0 && (
                <div className="muted" style={{ padding: "4px 20px 16px", fontSize: "0.8rem" }}>
                  {t("team.order", {
                    order: team.map((e, i) => `${i + 1}. ${titleCase(e.pokemon.name)}`).join(" → "),
                  })}
                </div>
              )}
            </section>

            <section className="nav-panel" style={{ marginTop: 18 }}>
              <div className="panel-head">
                <div>
                  <h2>
                    <LayersIcon size={18} style={{ color: "var(--accent-2)" }} />
                    <span>{t("team.poolTitle", { count: pool.length })}</span>
                  </h2>
                  <p>{t("team.dragHint")}</p>
                </div>
                <button
                  type="button"
                  className="nav-btn nav-btn-secondary"
                  onClick={() => openNewBuilder()}
                >
                  <PlusIcon size={15} />
                  <span>{t("team.buildPokemon")}</span>
                </button>
              </div>

              <div className="pool-grid">
                {pool.map((entry) => (
                  <DraggablePoolCard
                    key={entry.id}
                    entryId={entry.id}
                    pokemon={entry.pokemon}
                    onAdd={() => addToTeamWithLimit(entry.pokemon)}
                    onEdit={() =>
                      openEditor({ entryId: entry.id, source: "pool", pokemon: entry.pokemon })
                    }
                    onRemove={() => removePoolEntry(entry.id)}
                  />
                ))}
                {!pool.length && (
                  <div className="muted" style={{ gridColumn: "1 / -1", padding: "12px 4px" }}>
                    {t("team.noSaved")}
                  </div>
                )}
              </div>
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
          team={team}
          chart={catalog.type_chart}
          pokemonIndex={catalog.pokemon}
          onPickSpecies={openNewBuilder}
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

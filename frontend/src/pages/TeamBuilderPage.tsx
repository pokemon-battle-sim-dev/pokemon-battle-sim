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

const MAX_TEAM = 6;

interface ActiveDrag {
  id: string;
  type: "pool" | "team";
  pokemon: BuiltPokemon;
}

export function TeamBuilderPage({
  catalog,
  catalogError,
  onOpenPokedex,
  onStartBattle,
}: {
  catalog: PokedexCatalog | null;
  catalogError: string | null;
  onOpenPokedex: () => void;
  onStartBattle: (battleId: string) => void;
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
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Drag state.
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [hoverTeam, setHoverTeam] = useState(false);
  const sensors = useTeamDragSensors();

  if (!catalog) {
    return (
      <div className="app">
        <h1>{t("team.title")}</h1>
        {catalogError ? (
          <div className="error-banner">{t("team.loadFailed", { error: catalogError })}</div>
        ) : (
          <div className="loading">{t("team.loading")}</div>
        )}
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

  // Shared add-to-team path (enforces the team size limit). Used by the
  // cross-container drag; the old "加入队伍" button is gone.
  const addToTeamWithLimit = (pokemon: BuiltPokemon) => {
    if (team.length >= MAX_TEAM) {
      setNotice(t("team.teamFull", { max: MAX_TEAM }));
      return;
    }
    addToTeam(pokemon);
    setNotice(t("team.addedToTeam"));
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

  // --- Drag handlers -------------------------------------------------------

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
      // Reorder within the team. Reordering is applied once, on drop, so we
      // don't thrash sessionStorage during the drag.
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

  return (
    <div className="app">
      <div className="page-heading">
        <div>
          <div className="nav-kicker">Plan your lineup</div>
          <h1>{t("team.title")}</h1>
          <p>{t("team.subtitle")}</p>
        </div>
        <div className="heading-actions">
          <button className="nav-btn nav-btn-quiet" onClick={onOpenPokedex}>
            {t("team.openPokedex")}
          </button>
          <button
            className="nav-btn nav-btn-primary"
            disabled={!team.length || busy}
            onClick={startBattle}
          >
            {busy ? t("team.generating") : t("team.startBattle")}
          </button>
        </div>
      </div>

      {notice && <div className="muted" style={{ marginBottom: 8 }}>{notice}</div>}
      {error && <div className="error-banner">{error}</div>}

      <div className="builder-layout">
        {/* left column: team + build pool, both inside the drag context */}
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
                  <h2>{t("team.teamTitle", { count: team.length, max: MAX_TEAM })}</h2>
                  <p>{t("team.teamHint")}</p>
                </div>
                <span className="count">{team.length} / {MAX_TEAM}</span>
              </div>

              <TeamDropZone active={hoverTeam}>
                <div className="team-grid">
                  {team.length === 0 && (
                    <div className="slot-empty">
                      <span className="plus">+</span>
                      <strong>{t("team.emptyTeam")}</strong>
                      <span>{t("team.dragHint")}</span>
                    </div>
                  )}
                  <SortableContext items={teamIds} strategy={rectSortingStrategy}>
                    {team.map((entry, idx) => (
                      <SortableTeamCard
                        key={entry.id}
                        entryId={entry.id}
                        pokemon={entry.pokemon}
                        index={idx}
                        onEdit={() => openEditor({ entryId: entry.id, source: "team", pokemon: entry.pokemon })}
                        onRemove={() => removeTeamEntry(entry.id)}
                      />
                    ))}
                  </SortableContext>
                </div>
              </TeamDropZone>

              {team.length > 0 && (
                <div className="muted" style={{ padding: "0 16px 14px", fontSize: "0.72rem" }}>
                  {t("team.order", {
                    order: team.map((e, i) => `${i + 1}.${titleCase(e.pokemon.name)}`).join(" → "),
                  })}
                </div>
              )}
            </section>

            <section className="nav-panel pool">
              <div className="panel-head">
                <div>
                  <h2>{t("team.poolTitle", { count: pool.length })}</h2>
                  <p>{t("team.dragHint")}</p>
                </div>
                <button className="nav-btn nav-btn-secondary" onClick={() => openNewBuilder()}>
                  {t("team.buildPokemon")}
                </button>
              </div>

              <div className="pool-grid">
                {pool.map((entry) => (
                  <DraggablePoolCard
                    key={entry.id}
                    entryId={entry.id}
                    pokemon={entry.pokemon}
                    onEdit={() => openEditor({ entryId: entry.id, source: "pool", pokemon: entry.pokemon })}
                    onRemove={() => removePoolEntry(entry.id)}
                  />
                ))}
                {!pool.length && (
                  <div className="muted" style={{ padding: "12px 16px", fontSize: "0.72rem" }}>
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

        {/* right column: coverage analysis */}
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

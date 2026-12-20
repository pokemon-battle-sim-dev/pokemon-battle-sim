import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DndContext, DragOverlay, pointerWithin } from "@dnd-kit/core";
import type { DragEndEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../../../types";
import { newId, titleCase } from "../../../utils/format";
import { getPokemonImage } from "../../../utils/pokemonAssets";
import { ratePokemon } from "../../../utils/teamRating";
import { useTeamDragSensors } from "../../../hooks/useTeamDrag";
import { useAccount } from "../../../store/account";
import { MAX_TEAM_SIZE, type TeamSide } from "../../../store/teamBuilder";
import { SortableTeamCard } from "../SortableTeamCard";
import { TeamDropZone } from "../TeamDropZone";
import { TeamCoveragePanel } from "../TeamCoveragePanel";
import { PlusIcon, SparklesIcon, SwordsIcon, TrashIcon } from "../../Icons";

interface ActiveDrag {
  id: string;
  pokemon: BuiltPokemon;
}

export function SquadBuilderStepPage({
  side,
  catalog,
  team,
  starterBusy,
  onBuildNew,
  onEdit,
  onCopy,
  onRemove,
  onReorder,
  onReplace,
  onClear,
  onQuickStarter,
  onQuickAddRecommended,
  onNotice,
}: {
  side: TeamSide;
  catalog: PokedexCatalog;
  team: TeamEntryInput[];
  starterBusy: boolean;
  onBuildNew: () => void;
  onEdit: (entry: TeamEntryInput) => void;
  onCopy: (entryId: string) => void;
  onRemove: (entryId: string) => void;
  onReorder: (from: number, to: number) => void;
  onReplace: (entries: TeamEntryInput[]) => void;
  onClear: () => void;
  onQuickStarter: () => void;
  onQuickAddRecommended: (species: string) => void;
  onNotice: (msg: string) => void;
}) {
  const { t } = useTranslation();
  const { account, openModal, savePokemon, saveTeam } = useAccount();
  const [teamNameDraft, setTeamNameDraft] = useState("");
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [selectedMonId, setSelectedMonId] = useState("");
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [hoverTeam, setHoverTeam] = useState(false);
  const sensors = useTeamDragSensors();

  const teamIds = team.map((e) => `team:${e.id}`);
  const emptySlotsCount = team.length > 0 ? Math.max(0, MAX_TEAM_SIZE - team.length) : 0;

  const savedTeamsForSide = account
    ? [...account.savedTeams.filter((x) => x.side === side), ...account.savedTeams.filter((x) => x.side !== side)]
    : [];
  const savedMons = account?.savedPokemon ?? [];

  const handleSaveTeam = async () => {
    if (!account) {
      openModal();
      return;
    }
    if (!team.length) return;
    const label =
      teamNameDraft.trim() ||
      `${side === "opponent" ? "AI" : "My"} Team · ${team.map((e) => titleCase(e.pokemon.name)).slice(0, 2).join("/")}`;
    try {
      await saveTeam(label, team, side);
      setTeamNameDraft("");
      onNotice(t("wizard.savedTeamMsg", { name: label }));
    } catch (e) {
      onNotice(e instanceof Error ? e.message : String(e));
    }
  };

  const handleLoadTeam = () => {
    if (!account) {
      openModal();
      return;
    }
    const found = savedTeamsForSide.find((x) => x.id === selectedTeamId);
    if (!found) return;
    const freshEntries = found.entries.slice(0, MAX_TEAM_SIZE).map((e) => ({
      id: newId(),
      pokemon: structuredClone(e.pokemon),
    }));
    onReplace(freshEntries);
    onNotice(t("wizard.loadedTeamMsg", { name: found.name }));
  };

  const handleSaveSingle = async (entry: TeamEntryInput) => {
    if (!account) {
      openModal();
      return;
    }
    const ind = ratePokemon(entry.pokemon, catalog.type_chart);
    const label = `${titleCase(entry.pokemon.name)} (${ind.tier} ${ind.score})`;
    try {
      await savePokemon(label, entry.pokemon, side);
      onNotice(t("wizard.savedMonMsg", { name: label }));
    } catch (e) {
      onNotice(e instanceof Error ? e.message : String(e));
    }
  };

  const handleLoadSingle = () => {
    if (!account) {
      openModal();
      return;
    }
    if (team.length >= MAX_TEAM_SIZE) {
      onNotice(t("team.teamFull", { max: MAX_TEAM_SIZE }));
      return;
    }
    const found = savedMons.find((x) => x.id === selectedMonId);
    if (!found) return;
    onReplace([...team, { id: newId(), pokemon: structuredClone(found.pokemon) }]);
    onNotice(t("wizard.loadedMonMsg", { name: found.label }));
  };

  const onDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    if (id.startsWith("team:")) {
      const entry = team.find((e) => `team:${e.id}` === id);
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
      const from = team.findIndex((e) => `team:${e.id}` === activeId);
      const to = overId.startsWith("team:")
        ? team.findIndex((e) => `team:${e.id}` === overId)
        : -1;
      if (from >= 0 && to >= 0 && from !== to) onReorder(from, to);
    }
  };

  return (
    <div className="builder-layout">
      <div>
        <div className="acct-squad-bar" aria-label={t("wizard.accountBarLabel")}>
          <span className="acct-squad-label">
            {account ? `@${account.username}` : t("wizard.guestLabel")}
          </span>

          <input
            value={teamNameDraft}
            onChange={(e) => setTeamNameDraft(e.target.value)}
            placeholder={t("wizard.teamNamePlaceholder")}
            aria-label={t("wizard.teamNamePlaceholder")}
          />
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            style={{ padding: "5px 10px", fontSize: "0.75rem" }}
            disabled={!team.length && Boolean(account)}
            onClick={() => void handleSaveTeam()}
          >
            {account ? t("wizard.saveTeam") : t("wizard.signInToSave")}
          </button>

          {account && savedTeamsForSide.length > 0 && (
            <>
              <select
                value={selectedTeamId}
                onChange={(e) => setSelectedTeamId(e.target.value)}
                aria-label={t("wizard.loadTeam")}
              >
                <option value="">{t("wizard.selectSavedTeam")}</option>
                {savedTeamsForSide.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.side === "opponent" ? "AI" : "P"}] {s.name} ({s.entries.length})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="nav-btn nav-btn-secondary"
                style={{ padding: "5px 10px", fontSize: "0.75rem" }}
                disabled={!selectedTeamId}
                onClick={handleLoadTeam}
              >
                {t("wizard.loadTeam")}
              </button>
            </>
          )}

          {account && savedMons.length > 0 && (
            <>
              <select
                value={selectedMonId}
                onChange={(e) => setSelectedMonId(e.target.value)}
                aria-label={t("wizard.loadMon")}
              >
                <option value="">{t("wizard.selectSavedMon")}</option>
                {savedMons.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="nav-btn nav-btn-secondary"
                style={{ padding: "5px 10px", fontSize: "0.75rem" }}
                disabled={!selectedMonId || team.length >= MAX_TEAM_SIZE}
                onClick={handleLoadSingle}
              >
                {t("wizard.loadMon")}
              </button>
            </>
          )}
        </div>

        <DndContext
          sensors={sensors}
          collisionDetection={pointerWithin}
          onDragStart={onDragStart}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            setActiveDrag(null);
            setHoverTeam(false);
          }}
        >
          <section className="nav-panel">
            <div className="panel-head">
              <div>
                <h2>
                  <SwordsIcon size={18} style={{ color: "var(--gold-text)" }} />
                  <span>
                    {side === "player"
                      ? t("team.teamTitle", { count: team.length, max: MAX_TEAM_SIZE })
                      : t("team.opponentTeamTitle", { count: team.length, max: MAX_TEAM_SIZE })}
                  </span>
                </h2>
                <p>{side === "player" ? t("team.teamHint") : t("team.opponentTeamHint")}</p>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="nav-btn nav-btn-secondary"
                  style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                  disabled={team.length >= MAX_TEAM_SIZE}
                  onClick={onBuildNew}
                >
                  <PlusIcon size={14} />
                  <span>{t("team.buildPokemon")}</span>
                </button>
                <button
                  type="button"
                  className="nav-btn nav-btn-secondary"
                  style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                  disabled={starterBusy || team.length >= MAX_TEAM_SIZE}
                  onClick={onQuickStarter}
                >
                  <SparklesIcon size={14} />
                  <span>{starterBusy ? t("team.buildingStarter") : t("team.quickStarter")}</span>
                </button>
                {team.length > 0 && (
                  <button
                    type="button"
                    className="nav-btn nav-btn-secondary"
                    style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                    onClick={onClear}
                  >
                    <TrashIcon size={14} />
                    <span>{t("team.clearTeam")}</span>
                  </button>
                )}
                <span className="count">{team.length} / {MAX_TEAM_SIZE}</span>
              </div>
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
                        onClick={onBuildNew}
                      >
                        <PlusIcon size={14} />
                        <span>{t("team.buildPokemon")}</span>
                      </button>
                      <button
                        type="button"
                        className="nav-btn nav-btn-primary"
                        style={{ padding: "8px 14px", fontSize: "0.82rem" }}
                        disabled={starterBusy}
                        onClick={onQuickStarter}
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
                      individualRating={ratePokemon(entry.pokemon, catalog.type_chart)}
                      canCopy={team.length < MAX_TEAM_SIZE}
                      onSave={() => void handleSaveSingle(entry)}
                      onCopy={() => onCopy(entry.id)}
                      onEdit={() => onEdit(entry)}
                      onRemove={() => onRemove(entry.id)}
                    />
                  ))}
                </SortableContext>

                {Array.from({ length: emptySlotsCount }).map((_, idx) => (
                  <button
                    key={`empty-${idx}`}
                    type="button"
                    className="slot-empty-slot"
                    onClick={onBuildNew}
                  >
                    <span className="plus">
                      <PlusIcon size={16} />
                    </span>
                    <span>{t("team.emptySlotLabel", { num: team.length + idx + 1 })}</span>
                  </button>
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
        catalog={catalog}
        canQuickAdd={team.length < MAX_TEAM_SIZE}
        onPickSpecies={onQuickAddRecommended}
      />
    </div>
  );
}

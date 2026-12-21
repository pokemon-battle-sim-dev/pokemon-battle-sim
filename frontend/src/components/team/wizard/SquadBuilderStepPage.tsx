import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DndContext, DragOverlay, pointerWithin } from "@dnd-kit/core";
import type { DragEndEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../../../types";
import { titleCase } from "../../../utils/format";
import { getPokemonImage } from "../../../utils/pokemonAssets";
import { ratePokemon } from "../../../utils/teamRating";
import { useTeamDragSensors } from "../../../hooks/useTeamDrag";
import { useAccount } from "../../../store/account";
import { MAX_TEAM_SIZE, type TeamSide } from "../../../store/teamBuilder";
import { SortableTeamCard } from "../SortableTeamCard";
import { SquadVaultModal } from "../SquadVaultModal";
import { TeamDropZone } from "../TeamDropZone";
import { TeamCoveragePanel } from "../TeamCoveragePanel";
import { CheckIcon, LayersIcon, PencilIcon, PlusIcon, SparklesIcon, SwordsIcon, TrashIcon } from "../../Icons";

interface ActiveDrag {
  id: string;
  pokemon: BuiltPokemon;
}

export function SquadBuilderStepPage({
  side,
  catalog,
  team,
  teamName = "",
  linkedTeamId = null,
  starterBusy,
  onBuildNew,
  onEdit,
  onCopy,
  onRemove,
  onReorder,
  onReplace,
  onTeamNameChange,
  onLinkedTeamChange,
  onClear,
  onQuickStarter,
  onQuickAddRecommended,
  onNotice,
}: {
  side: TeamSide;
  catalog: PokedexCatalog;
  team: TeamEntryInput[];
  teamName?: string;
  linkedTeamId?: string | null;
  starterBusy: boolean;
  onBuildNew: () => void;
  onEdit: (entry: TeamEntryInput) => void;
  onCopy: (entryId: string) => void;
  onRemove: (entryId: string) => void;
  onReorder: (from: number, to: number) => void;
  onReplace: (entries: TeamEntryInput[], name?: string, savedId?: string | null) => void;
  onTeamNameChange?: (name: string) => void;
  onLinkedTeamChange?: (id: string | null, name?: string | null) => void;
  onClear: () => void;
  onQuickStarter: () => void;
  onQuickAddRecommended: (species: string) => void;
  onNotice: (msg: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const { account, openModal, savePokemon, updateTeam } = useAccount();
  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultTab, setVaultTab] = useState<"teams" | "pokemon" | "save">("teams");
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(teamName);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [hoverTeam, setHoverTeam] = useState(false);
  const sensors = useTeamDragSensors();

  const linkedSaved = linkedTeamId
    ? account?.savedTeams.find((tm) => tm.id === linkedTeamId) ?? null
    : null;

  const commitName = async () => {
    const trimmed = nameDraft.trim().slice(0, 48);
    onTeamNameChange?.(trimmed);
    setEditingName(false);
    if (linkedSaved && trimmed && trimmed !== linkedSaved.name) {
      await updateTeam(linkedSaved.id, { name: trimmed, entries: team, side });
      onNotice(isZh ? `已保存队伍名称「${trimmed}」` : `Saved team name "${trimmed}"`);
    } else if (trimmed) {
      onNotice(isZh ? `当前队伍已命名为「${trimmed}」` : `Named current squad "${trimmed}"`);
    }
  };

  const teamIds = team.map((e) => `team:${e.id}`);
  const emptySlotsCount = team.length > 0 ? Math.max(0, MAX_TEAM_SIZE - team.length) : 0;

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
        <div className="vault-bar" aria-label={t("wizard.accountBarLabel")}>
          <div className="vault-bar-left">
            <span className="vault-bar-icon">
              <LayersIcon size={17} />
            </span>
            <div className="vault-bar-copy">
              <strong>
                {account
                  ? `${isZh ? "队伍仓库" : "Squad Vault"} · @${account.username}`
                  : isZh
                    ? "队伍仓库（游客模式）"
                    : "Squad Vault (Guest)"}
              </strong>
              <small>
                {account
                  ? isZh
                    ? `已存 ${account.savedTeams.length} 支队伍 · ${account.savedPokemon.length} 只宝可梦（支持悬停预览详情）`
                    : `${account.savedTeams.length} saved teams · ${account.savedPokemon.length} Pokémon (hover icons for details)`
                  : isZh
                    ? "登录后即可可视化保存与一键载入队伍及单只宝可梦"
                    : "Sign in to open visual save/load vault with hover stat cards"}
              </small>
            </div>
          </div>

          <div className="vault-bar-actions">
            <button
              type="button"
              className="nav-btn nav-btn-secondary"
              style={{ padding: "7px 12px", fontSize: "0.78rem" }}
              onClick={() => {
                setVaultTab("teams");
                setVaultOpen(true);
              }}
            >
              <LayersIcon size={14} />
              <span>{isZh ? "打开仓库 / 载入" : "Open Vault"}</span>
            </button>
            <button
              type="button"
              className="nav-btn nav-btn-secondary"
              style={{ padding: "7px 12px", fontSize: "0.78rem" }}
              onClick={() => {
                setVaultTab("save");
                setVaultOpen(true);
              }}
            >
              <span>{account ? (isZh ? "保存当前队伍" : "Save Squad") : t("wizard.signInToSave")}</span>
            </button>
          </div>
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
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                  {editingName ? (
                    <span className="team-name-editor">
                      <input
                        className="team-name-input"
                        value={nameDraft}
                        maxLength={48}
                        autoFocus
                        placeholder={isZh ? "输入队伍名称…" : "Enter team name…"}
                        aria-label={isZh ? "队伍名称" : "Team name"}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onBlur={() => void commitName()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void commitName();
                          if (e.key === "Escape") {
                            setNameDraft(teamName);
                            setEditingName(false);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="nav-btn nav-btn-secondary"
                        style={{ padding: "4px 9px", fontSize: "0.72rem" }}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void commitName()}
                        aria-label={isZh ? "保存队伍名称" : "Save team name"}
                      >
                        <CheckIcon size={13} />
                        <span>{isZh ? "保存" : "Save"}</span>
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="team-name-badge"
                      onClick={() => {
                        setNameDraft(teamName || linkedSaved?.name || "");
                        setEditingName(true);
                      }}
                      title={isZh ? "点击编辑并保存队伍名称" : "Click to edit team name"}
                    >
                      <PencilIcon size={12} />
                      <span>
                        {teamName ||
                          linkedSaved?.name ||
                          (side === "opponent"
                            ? isZh
                              ? "未命名敌方队伍（点击命名）"
                              : "Unnamed AI Squad (click to name)"
                            : isZh
                              ? "未命名队伍（点击命名）"
                              : "Unnamed Squad (click to name)")}
                      </span>
                    </button>
                  )}
                  {linkedSaved && (
                    <small className="muted" style={{ fontSize: "0.72rem" }}>
                      {isZh ? "已关联仓库队伍" : "Linked to saved squad"}
                    </small>
                  )}
                </div>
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
                        className="nav-btn nav-btn-secondary"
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

      <SquadVaultModal
        open={vaultOpen}
        initialTab={vaultTab}
        side={side}
        catalog={catalog}
        currentTeam={team}
        currentTeamName={teamName || linkedSaved?.name || ""}
        linkedTeamId={linkedTeamId}
        onClose={() => setVaultOpen(false)}
        onReplaceTeam={onReplace}
        onTeamNameChange={onTeamNameChange}
        onLinkedTeamChange={onLinkedTeamChange}
        onNotice={onNotice}
      />
    </div>
  );
}

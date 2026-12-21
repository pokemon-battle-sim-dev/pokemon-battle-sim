import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DndContext, DragOverlay, pointerWithin, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import type { BuiltPokemon, TeamEntryInput } from "../../../types";
import { MAX_TEAM_SIZE } from "../../../store/teamBuilder";
import { useTeamDragSensors } from "../../../hooks/useTeamDrag";
import { titleCase } from "../../../utils/format";
import { getPokemonImage } from "../../../utils/pokemonAssets";
import { typeColor } from "../../../utils/typeColors";
import { ChevronDownIcon, LayersIcon, PencilIcon } from "../../Icons";
import { EmptySlotTile, SquadSlotTile } from "./SquadSlotTile";

/**
 * Left-rail squad card: editable name, 6 ringed slots (drag to reorder) and the
 * mobile-only summary strip that reveals the coverage analysis.
 */
export function SquadCard({
  name,
  linkedTeamName,
  team,
  grade,
  score,
  covered,
  total,
  sharedWeakCount,
  analysisOpen,
  onToggleAnalysis,
  onRename,
  onEdit,
  onDuplicate,
  onRemove,
  onEmptySlot,
  onAddSlot,
  onReorder,
}: {
  name: string;
  linkedTeamName: string | null;
  team: TeamEntryInput[];
  grade: string;
  score: number;
  covered: number;
  total: number;
  sharedWeakCount: number;
  analysisOpen: boolean;
  onToggleAnalysis: () => void;
  onRename: (name: string) => void | Promise<void>;
  onEdit: (entryId: string, pokemon: BuiltPokemon) => void;
  onDuplicate: (entryId: string) => void;
  onRemove: (entryId: string) => void;
  onEmptySlot: () => void;
  onAddSlot: (index: number) => void;
  onReorder: (from: number, to: number) => void;
}) {
  const { t } = useTranslation();
  const sensors = useTeamDragSensors();
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(name);
  const [activeId, setActiveId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const ids = team.map((entry) => `team:${entry.id}`);
  const activePokemon = team.find((entry) => `team:${entry.id}` === activeId)?.pokemon ?? null;

  useEffect(() => {
    if (!editingName) setNameDraft(name);
  }, [name, editingName]);

  useEffect(() => {
    if (!editingName) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editingName]);

  const commitName = () => {
    const trimmed = nameDraft.trim().slice(0, 48);
    setEditingName(false);
    if (!trimmed || trimmed === name) {
      setNameDraft(name);
      return;
    }
    void onRename(trimmed);
  };

  const handleDragStart = (event: DragStartEvent) => setActiveId(String(event.active.id));

  const handleDragEnd = (event: DragEndEvent) => {
    const active = String(event.active.id);
    const over = event.over ? String(event.over.id) : null;
    setActiveId(null);
    if (!over || active === over) return;
    const from = ids.indexOf(active);
    const to = ids.indexOf(over);
    if (from >= 0 && to >= 0) onReorder(from, to);
  };

  return (
    <section className="tb-card tb-squad-card" aria-label={t("builderUi.squad.nameAria")}>
      <div className="tb-squad-head">
        <div className="tb-squad-title">
          {editingName ? (
            <input
              ref={inputRef}
              id="tb-squad-name"
              type="text"
              value={nameDraft}
              maxLength={48}
              aria-label={t("builderUi.squad.nameAria")}
              placeholder={t("builderUi.squad.namePlaceholder")}
              onChange={(event) => setNameDraft(event.target.value)}
              onBlur={commitName}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setNameDraft(name);
                  setEditingName(false);
                }
              }}
              className="tb-squad-name-input"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingName(true)}
              aria-label={t("builderUi.squad.nameAria")}
              title={t("builderUi.squad.namePlaceholder")}
              className="tb-squad-name"
            >
              <span>{name.trim() || t("builderUi.squad.namePlaceholder")}</span>
              <PencilIcon size={15} />
            </button>
          )}
          {linkedTeamName && (
            <p className="tb-squad-linked">
              <LayersIcon size={12} />
              <span className="truncate">{t("builderUi.squad.linked", { name: linkedTeamName })}</span>
            </p>
          )}
        </div>
        <div>
          <span className="tb-squad-count">
            {t("builderUi.squad.count", { count: team.length, max: MAX_TEAM_SIZE })}
          </span>
        </div>
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={MAX_TEAM_SIZE}
        aria-valuenow={team.length}
        aria-label={t("builderUi.squad.trackAria", { count: team.length, max: MAX_TEAM_SIZE })}
        className="tb-squad-progress"
      >
        {Array.from({ length: MAX_TEAM_SIZE }).map((_, index) => {
          const entry = team[index];
          return (
            <span
              key={index}
              className={`h-1.5 min-w-0 flex-1 rounded-full transition-colors ${
                entry ? "" : "bg-surface-hover"
              }`}
              style={entry ? { backgroundColor: typeColor(entry.pokemon.types[0] ?? "normal") } : undefined}
            />
          );
        })}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <ul className="tb-squad-slots">
            {Array.from({ length: MAX_TEAM_SIZE }).map((_, index) => {
              const entry = team[index];
              return (
                <li key={entry ? entry.id : `empty-${index}`} className="tb-squad-slot">
                  {entry ? (
                    <SquadSlotTile
                      entryId={entry.id}
                      index={index}
                      pokemon={entry.pokemon}
                      canDuplicate={team.length < MAX_TEAM_SIZE}
                      onEdit={() => onEdit(entry.id, entry.pokemon)}
                      onDuplicate={() => onDuplicate(entry.id)}
                      onRemove={() => onRemove(entry.id)}
                    />
                  ) : (
                    <EmptySlotTile
                      index={index}
                      onAdd={() => {
                        if (index === team.length) onEmptySlot();
                        else onAddSlot(index);
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </SortableContext>
        <DragOverlay dropAnimation={null}>
          {activePokemon ? (
            <div
              className="tb-drag-ghost"
              style={{
                boxShadow: `0 0 0 1px color-mix(in srgb, ${activePokemon.types[0] ?? "normal"} 35%, transparent), 0 24px 40px -16px black`,
              }}
            >
              <img src={getPokemonImage(activePokemon.name, "thumb")} alt="" />
              <span className="sr-only">{titleCase(activePokemon.name)}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {team.length === 0 && (
        <p className="tb-squad-empty">
          {t("builderUi.squad.empty")}
        </p>
      )}

      <button
        type="button"
        aria-expanded={analysisOpen}
        aria-controls="tb-team-analysis"
        onClick={onToggleAnalysis}
        className="tb-coverage-toggle"
      >
        <span className="tb-coverage-toggle__summary">
          <span className="tb-coverage-toggle__grade">
            {grade}
          </span>
          <span className="tb-coverage-toggle__title">
            {t("builderUi.squad.summary", { grade, score })}
          </span>
          <span className="tb-coverage-toggle__meta">
              {"\u00b7"} {t("coverage.coveredTypes", { covered, total })}
          </span>
          <span className="tb-coverage-toggle__meta">
              {"\u00b7"} {t("coverage.sharedWeakCount", { count: sharedWeakCount })}
          </span>
        </span>
        <span className="tb-coverage-toggle__action">
          {analysisOpen ? t("builderUi.squad.hideAnalysis") : t("builderUi.squad.showAnalysis")}
          <ChevronDownIcon size={14} />
        </span>
      </button>
    </section>
  );
}

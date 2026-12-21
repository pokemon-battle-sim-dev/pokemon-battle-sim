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
    <section
      className="tb-card rounded-3xl border border-border bg-surface-raised p-4 shadow-lg sm:p-5"
      aria-label={t("builderUi.squad.nameAria")}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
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
              className="w-full min-w-0 rounded-lg border border-primary/50 bg-surface px-1.5 py-0.5 font-heading text-xl font-bold leading-tight tracking-tight text-fg outline-none ring-2 ring-primary/20 placeholder:text-muted sm:text-2xl"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingName(true)}
              aria-label={t("builderUi.squad.nameAria")}
              title={t("builderUi.squad.namePlaceholder")}
              className="group/name flex w-full min-w-0 items-start gap-2 rounded-lg border-0 bg-transparent p-0 text-left font-heading text-xl font-bold leading-tight tracking-tight text-fg transition-colors hover:text-primary-text sm:text-2xl"
            >
              <span className="min-w-0 whitespace-normal break-words">
                {name.trim() || t("builderUi.squad.namePlaceholder")}
              </span>
              <PencilIcon
                size={15}
                className="shrink-0 text-fg-secondary opacity-70 transition-opacity group-hover/name:opacity-100"
              />
            </button>
          )}
          {linkedTeamName && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-primary-text">
              <LayersIcon size={12} className="shrink-0" />
              <span className="truncate">{t("builderUi.squad.linked", { name: linkedTeamName })}</span>
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center pt-1">
          <span className="text-xs font-semibold tabular-nums text-fg-secondary">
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
        className="mt-2.5 flex items-center gap-1"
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
          <ul className="mt-4 grid list-none grid-cols-3 gap-x-2 gap-y-5 p-0">
            {Array.from({ length: MAX_TEAM_SIZE }).map((_, index) => {
              const entry = team[index];
              return (
                <li key={entry ? entry.id : `empty-${index}`} className="min-w-0">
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
              className="pointer-events-none flex h-24 w-24 items-center justify-center rounded-full border-2 border-primary bg-surface-raised shadow-2xl"
              style={{
                boxShadow: `0 0 0 1px color-mix(in srgb, ${activePokemon.types[0] ?? "normal"} 35%, transparent), 0 24px 40px -16px black`,
              }}
            >
              <img
                src={getPokemonImage(activePokemon.name, "thumb")}
                alt=""
                className="h-20 w-20 object-contain"
              />
              <span className="sr-only">{titleCase(activePokemon.name)}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {team.length === 0 && (
        <p className="mt-4 rounded-2xl border border-dashed border-border bg-surface px-3 py-2.5 text-center text-xs leading-relaxed text-fg-secondary">
          {t("builderUi.squad.empty")}
        </p>
      )}

      <button
        type="button"
        aria-expanded={analysisOpen}
        aria-controls="tb-team-analysis"
        onClick={onToggleAnalysis}
        className="mt-4 flex w-full items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-primary-soft px-1.5 text-xs font-bold text-primary-text">
            {grade}
          </span>
          <span className="text-xs font-semibold text-fg">
            {t("builderUi.squad.summary", { grade, score })}
          </span>
          <span className="text-[11px] text-fg-secondary">
              {"\u00b7"} {t("coverage.coveredTypes", { covered, total })}
          </span>
          <span className="text-[11px] text-fg-secondary">
              {"\u00b7"} {t("coverage.sharedWeakCount", { count: sharedWeakCount })}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary-text">
          {analysisOpen ? t("builderUi.squad.hideAnalysis") : t("builderUi.squad.showAnalysis")}
          <ChevronDownIcon
            size={14}
            className={`transition-transform ${analysisOpen ? "rotate-180" : ""}`}
          />
        </span>
      </button>
    </section>
  );
}

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon } from "../../../types";
import { titleCase, typeColor } from "../../../utils/format";
import { getPokemonImage } from "../../../utils/pokemonAssets";
import { CloseIcon, CopyIcon, PlusIcon } from "../../Icons";
import { TypeIcon } from "../../TypeIcon";

const RING_SIZE = "h-[5.25rem] w-[5.25rem] sm:h-[5.75rem] sm:w-[5.75rem]";

/**
 * One filled squad slot. The ring itself opens the editor; duplicate/remove
 * controls sit above it and never trigger the drag sensor.
 */
export function SquadSlotTile({
  entryId,
  index,
  pokemon,
  onEdit,
  onDuplicate,
  onRemove,
  canDuplicate,
}: {
  entryId: string;
  index: number;
  pokemon: BuiltPokemon;
  onEdit: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  canDuplicate: boolean;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: `team:${entryId}` });
  const name = titleCase(pokemon.name);
  const primary = typeColor(pokemon.types[0] ?? "normal");
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group/tile relative flex min-w-0 flex-col items-center pt-1 ${
        isDragging ? "opacity-40" : ""
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={t("builderUi.squad.editSlot", { name, slot: index + 1 })}
        title={`${t("builderUi.actions.edit")} \u00b7 ${name}`}
        onClick={onEdit}
        className={`relative inline-flex ${RING_SIZE} shrink-0 cursor-grab touch-manipulation items-center justify-center rounded-full border-2 bg-surface-raised p-0 transition-shadow active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised`}
        style={{
          borderColor: primary,
          boxShadow: `0 0 0 1px color-mix(in srgb, ${primary} 35%, transparent), 0 14px 28px -16px ${primary}`,
          background: `radial-gradient(circle at 50% 38%, color-mix(in srgb, ${primary} 24%, transparent), var(--color-surface-raised) 72%)`,
        }}
      >
        <img
          src={getPokemonImage(pokemon.name, "thumb")}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          className="pointer-events-none relative h-[4.25rem] w-[4.25rem] object-contain drop-shadow-sm sm:h-[4.75rem] sm:w-[4.75rem]"
          onError={(event) => {
            (event.currentTarget as HTMLImageElement).style.visibility = "hidden";
          }}
        />
        <span className="absolute -left-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-on-primary shadow-sm">
          {index + 1}
        </span>
        <span className="absolute -bottom-1 -right-1 inline-flex items-center rounded-full border border-border bg-surface-raised px-1.5 py-0.5 text-[10px] font-semibold leading-none text-fg-secondary">
          Lv.{pokemon.level}
        </span>
      </button>

      <div className="pointer-events-none absolute -right-0.5 -top-1 z-10 flex items-center gap-0.5 rounded-full border border-border bg-surface-raised p-0.5 opacity-100 shadow-md transition-opacity lg:pointer-events-none lg:opacity-0 lg:group-hover/tile:pointer-events-auto lg:group-hover/tile:opacity-100 lg:group-focus-within/tile:pointer-events-auto lg:group-focus-within/tile:opacity-100">
        <button
          type="button"
          disabled={!canDuplicate}
          aria-label={`${t("builderUi.actions.duplicate")} ${name}`}
          title={t("builderUi.actions.duplicate")}
          onClick={onDuplicate}
          className="pointer-events-auto inline-flex h-10 w-10 items-center justify-center rounded-full border-0 bg-transparent p-0 text-fg-secondary transition-colors hover:bg-surface-hover hover:text-primary-text disabled:cursor-not-allowed disabled:opacity-40 lg:h-7 lg:w-7"
        >
          <CopyIcon size={13} />
        </button>
        <button
          type="button"
          aria-label={`${t("builderUi.actions.remove")} ${name}`}
          title={t("builderUi.actions.remove")}
          onClick={onRemove}
          className="pointer-events-auto inline-flex h-10 w-10 items-center justify-center rounded-full border-0 bg-transparent p-0 text-fg-secondary transition-colors hover:bg-danger/10 hover:text-danger lg:h-7 lg:w-7"
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <span
        title={name}
        className="mt-2 max-w-full truncate text-center text-xs font-semibold leading-tight text-fg sm:text-sm"
      >
        {name}
      </span>
      <span className="mt-1 flex items-center justify-center gap-1">
        {pokemon.types.map((type) => (
          <TypeIcon key={type} type={type} size={15} />
        ))}
      </span>
    </div>
  );
}

/** Empty slot placeholder. Clicking opens the Pokemon builder at species selection. */
export function EmptySlotTile({ index, onAdd }: { index: number; onAdd: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-col items-center pt-1">
      <button
        type="button"
        onClick={onAdd}
        aria-label={t("builderUi.squad.addSlot", { slot: index + 1 })}
        title={t("builderUi.squad.addSlot", { slot: index + 1 })}
        className={`inline-flex ${RING_SIZE} shrink-0 items-center justify-center rounded-full border-2 border-dashed border-border-strong bg-surface p-0 text-fg-secondary transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
      >
        <PlusIcon size={22} />
      </button>
      <span className="mt-2 h-5 sm:h-[1.125rem]" aria-hidden="true" />
      <span className="mt-1 h-[15px]" aria-hidden="true" />
    </div>
  );
}

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon } from "../../../types";
import { titleCase, typeColor } from "../../../utils/format";
import { getPokemonImage } from "../../../utils/pokemonAssets";
import { CloseIcon, CopyIcon, PlusIcon } from "../../Icons";
import { TypeIcon } from "../../TypeIcon";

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
      className={`tb-slot${isDragging ? " is-dragging" : ""}`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={t("builderUi.squad.editSlot", { name, slot: index + 1 })}
        title={`${t("builderUi.actions.edit")} \u00b7 ${name}`}
        onClick={onEdit}
        className="tb-slot-ring"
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
          className="tb-slot-ring__img"
          onError={(event) => {
            (event.currentTarget as HTMLImageElement).style.visibility = "hidden";
          }}
        />
        <span className="tb-slot-index">
          {index + 1}
        </span>
        <span className="tb-slot-level">
          Lv.{pokemon.level}
        </span>
      </button>

      <div className="tb-slot-actions">
        <button
          type="button"
          disabled={!canDuplicate}
          aria-label={`${t("builderUi.actions.duplicate")} ${name}`}
          title={t("builderUi.actions.duplicate")}
          onClick={onDuplicate}
          className="tb-slot-action"
        >
          <CopyIcon size={13} />
        </button>
        <button
          type="button"
          aria-label={`${t("builderUi.actions.remove")} ${name}`}
          title={t("builderUi.actions.remove")}
          onClick={onRemove}
          className="tb-slot-action tb-slot-action--danger"
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <span title={name} className="tb-slot-name">
        {name}
      </span>
      <span className="tb-slot-types">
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
    <div className="tb-empty">
      <button
        type="button"
        onClick={onAdd}
        aria-label={t("builderUi.squad.addSlot", { slot: index + 1 })}
        title={t("builderUi.squad.addSlot", { slot: index + 1 })}
        className="tb-empty-ring"
      >
        <PlusIcon size={22} />
      </button>
      <span className="tb-empty-name" aria-hidden="true">
        {t("builderUi.squad.emptySlotLabel", { num: index + 1 })}
      </span>
      <span className="tb-empty-types" aria-hidden="true">
        —
      </span>
    </div>
  );
}

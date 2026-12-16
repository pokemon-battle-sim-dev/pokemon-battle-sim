import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useTranslation } from "react-i18next";
import type { CSSProperties } from "react";
import type { BuiltPokemon } from "../../types";
import { TeamPokemonCard } from "./TeamPokemonCard";

/**
 * Draggable card in the build pool. Supports both drag-and-drop into "My Team"
 * and a quick one-click "+" button for trackpad/mobile ergonomics.
 */
export function DraggablePoolCard({
  entryId,
  pokemon,
  onAdd,
  onEdit,
  onRemove,
}: {
  entryId: string;
  pokemon: BuiltPokemon;
  onAdd?: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `pool:${entryId}`,
  });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
  };

  const actions = [
    ...(onAdd ? [{ key: "add", label: t("team.addToTeam"), onClick: onAdd }] : []),
    { key: "edit", label: t("team.edit"), onClick: onEdit },
    { key: "remove", label: t("team.remove"), cls: "danger", onClick: onRemove },
  ];

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={isDragging ? "pool-slot dragging" : "pool-slot"}
    >
      <TeamPokemonCard id={entryId} pokemon={pokemon} actions={actions} />
    </div>
  );
}

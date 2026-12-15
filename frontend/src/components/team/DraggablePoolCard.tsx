import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useTranslation } from "react-i18next";
import type { CSSProperties } from "react";
import type { BuiltPokemon } from "../../types";
import { TeamPokemonCard } from "./TeamPokemonCard";

/**
 * A draggable card in the build pool. It can be dragged into "My Team" to add
 * the Pokémon. The "add to team" button has been removed; dragging is the
 * primary way to add a pooled Pokémon to the team.
 */
export function DraggablePoolCard({
  entryId,
  pokemon,
  onEdit,
  onRemove,
}: {
  entryId: string;
  pokemon: BuiltPokemon;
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

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={isDragging ? "pool-slot dragging" : "pool-slot"}
    >
      <TeamPokemonCard
        id={entryId}
        pokemon={pokemon}
        actions={[
          { key: "edit", label: t("team.edit"), onClick: onEdit },
          { key: "remove", label: t("team.remove"), cls: "danger", onClick: onRemove },
        ]}
      />
    </div>
  );
}

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslation } from "react-i18next";
import type { CSSProperties } from "react";
import type { BuiltPokemon } from "../../types";
import { TeamPokemonCard } from "./TeamPokemonCard";

/**
 * Reorderable slot inside "My Team". Uses a stable `team:{entryId}` id so
 * drag identities never depend on array indices.
 */
export function SortableTeamCard({
  entryId,
  pokemon,
  index,
  onEdit,
  onRemove,
}: {
  entryId: string;
  pokemon: BuiltPokemon;
  index: number;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: `team:${entryId}` });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={isDragging ? "team-slot dragging" : "team-slot"}
    >
      <TeamPokemonCard
        id={entryId}
        pokemon={pokemon}
        slotIndex={index}
        actions={[
          { key: "edit", label: t("team.edit"), onClick: onEdit },
          { key: "remove", label: t("team.remove"), cls: "danger", onClick: onRemove },
        ]}
      />
    </div>
  );
}

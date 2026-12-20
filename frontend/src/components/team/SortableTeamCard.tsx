import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslation } from "react-i18next";
import type { CSSProperties } from "react";
import type { BuiltPokemon } from "../../types";
import type { IndividualRating } from "../../utils/teamRating";
import { TeamPokemonCard } from "./TeamPokemonCard";

/**
 * Reorderable slot inside "My Team". Uses a stable `team:{entryId}` id so
 * drag identities never depend on array indices.
 */
export function SortableTeamCard({
  entryId,
  pokemon,
  index,
  individualRating,
  canCopy = true,
  onCopy,
  onSave,
  onEdit,
  onRemove,
}: {
  entryId: string;
  pokemon: BuiltPokemon;
  index: number;
  individualRating?: IndividualRating;
  canCopy?: boolean;
  onCopy?: () => void;
  onSave?: () => void;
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

  const actions = [
    ...(onSave
      ? [{ key: "save", label: t("wizard.saveMon"), onClick: onSave }]
      : []),
    ...(onCopy
      ? [{ key: "copy", label: t("team.copy"), disabled: !canCopy, onClick: onCopy }]
      : []),
    { key: "edit", label: t("team.edit"), onClick: onEdit },
    { key: "remove", label: t("team.remove"), cls: "danger", onClick: onRemove },
  ];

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
        individualRating={individualRating}
        actions={actions}
      />
    </div>
  );
}

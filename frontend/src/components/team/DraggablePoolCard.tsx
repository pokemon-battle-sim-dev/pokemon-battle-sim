// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import type { CSSProperties } from "react";
import type { BuiltPokemon } from "../../types";
import { TeamPokemonCard } from "./TeamPokemonCard";

/**
 * A draggable card in "构建保存池". It can be dragged into "我的队伍" to add
 * the Pokémon. The "加入队伍" button has been removed; dragging is the primary
 * way to add a pooled Pokémon to the team.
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
          { key: "edit", label: "编辑", onClick: onEdit },
          { key: "remove", label: "移除", cls: "danger", onClick: onRemove },
        ]}
      />
    </div>
  );
}

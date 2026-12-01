// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useDroppable } from "@dnd-kit/core";
import type { ReactNode } from "react";

/**
 * Drop target for the "我的队伍" area. The whole area accepts pooled Pokémon,
 * which are appended to the end of the team.
 */
export function TeamDropZone({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: "team-drop" });
  return (
    <div ref={setNodeRef} className={active ? "team-drop-zone active" : "team-drop-zone"}>
      {children}
    </div>
  );
}

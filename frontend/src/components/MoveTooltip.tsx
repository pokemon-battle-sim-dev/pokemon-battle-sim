// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { titleCase, typeColor } from "../utils/format";

const CLASS_LABELS: Record<string, string> = {
  physical: "物理",
  special: "特殊",
  status: "变化",
};

/** Minimal move fields shared by MoveProfile and the battle MoveInfo DTO. */
export interface MoveDetailData {
  name: string;
  move_type: string;
  damage_class: string;
  power: number;
  accuracy: number;
  pp: number;
  priority?: number;
  effect_entries?: string[];
  effect_chance?: number | null;
  stat_changes?: Record<string, number>;
  ailment?: string | null;
}

/**
 * Shared move detail popup. Rendered at a fixed position so it is never
 * clipped by a parent's ``overflow``, and it does not capture pointer events so
 * the underlying buttons stay clickable.
 */
export function MoveTooltip({
  move,
  tip,
  onClose,
}: {
  move?: MoveDetailData;
  tip: { x: number; y: number } | null;
  onClose: () => void;
}) {
  if (!tip || !move) return null;
  const changes = move.stat_changes ?? {};
  const entries = move.effect_entries ?? [];
  return (
    <div className="move-tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} onMouseLeave={onClose}>
      <div className="tt-title">{titleCase(move.name)}</div>
      <div className="tt-row">
        <span className="type-chip" style={{ background: typeColor(move.move_type) }}>
          {titleCase(move.move_type)}
        </span>
        {CLASS_LABELS[move.damage_class] ?? move.damage_class}
      </div>
      <div className="tt-grid">
        <span>威力：{move.power || "—"}</span>
        <span>命中：{move.accuracy}%</span>
        <span>PP：{move.pp}</span>
        <span>优先级：{move.priority ?? 0}</span>
      </div>
      <div className="tt-effect">{entries[0] || "暂无效果说明"}</div>
      {move.effect_chance != null && (
        <div className="tt-row">附加效果触发率：{move.effect_chance}%</div>
      )}
      {Object.keys(changes).length > 0 && (
        <div className="tt-row">
          能力变化：{" "}
          {Object.entries(changes)
            .map(([k, v]) => `${k.replace(/_/g, " ")} ${v > 0 ? "+" : ""}${v}`)
            .join("、")}
        </div>
      )}
      {move.ailment && move.ailment !== "none" && move.ailment !== "unknown" && (
        <div className="tt-row">异常状态：{move.ailment}</div>
      )}
    </div>
  );
}

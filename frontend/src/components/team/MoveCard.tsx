// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useState } from "react";
import type { MoveProfile } from "../../types";
import { titleCase, typeColor } from "../../utils/format";
import { MoveTooltip } from "../MoveTooltip";

const CLASS_LABELS: Record<string, string> = {
  physical: "物理",
  special: "特殊",
  status: "变化",
};

export function MoveCard({
  move,
  selected,
  reason,
  onToggle,
}: {
  move: MoveProfile;
  selected: boolean;
  reason?: string;
  onToggle: () => void;
}) {
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);

  return (
    <>
      <button
        className={selected ? "primary" : ""}
        style={{
          width: "100%",
          textAlign: "left",
          padding: "8px 11px",
          fontSize: "0.82rem",
        }}
        onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY })}
        onMouseLeave={() => setTip(null)}
        onFocus={() => setTip((t) => t ?? { x: 0, y: 0 })}
        onBlur={() => setTip(null)}
        onClick={onToggle}
      >
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{selected ? "✓ " : ""}{titleCase(move.name)}</span>
          <span className="type-chip" style={{ background: typeColor(move.move_type) }}>
            {move.move_type.toUpperCase()}
          </span>
        </span>
        <span className="muted" style={{ display: "block", fontSize: "0.72rem" }}>
          {CLASS_LABELS[move.damage_class] ?? move.damage_class} · 威力 {move.power || "—"} ·{" "}
          命中 {move.accuracy}% · PP {move.pp}
          {reason ? ` · ${reason}` : ""}
        </span>
      </button>

      <MoveTooltip move={move} tip={tip} onClose={() => setTip(null)} />
    </>
  );
}

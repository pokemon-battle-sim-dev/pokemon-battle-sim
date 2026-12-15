import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MoveProfile } from "../../types";
import { titleCase, moveClassName } from "../../utils/format";
import { MoveTooltip } from "../MoveTooltip";
import { TypeIcon } from "../TypeIcon";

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
  const { t } = useTranslation();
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
        onFocus={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setTip((t) => t ?? { x: r.right, y: r.top });
        }}
        onBlur={() => setTip(null)}
        onClick={onToggle}
      >
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{selected ? "✓ " : ""}{titleCase(move.name)}</span>
          <TypeIcon type={move.move_type} size={16} />
        </span>
        <span className="muted" style={{ display: "block", fontSize: "0.72rem" }}>
          {moveClassName(move.damage_class)} · {t("move.power")} {move.power || "—"} ·{" "}
          {t("move.accuracy")} {move.accuracy}% · {t("move.pp")} {move.pp}
          {reason ? ` · ${reason}` : ""}
        </span>
      </button>

      <MoveTooltip move={move} tip={tip} onClose={() => setTip(null)} />
    </>
  );
}

import { useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { MoveProfile } from "../../types";
import { titleCase, moveClassName, typeColor } from "../../utils/format";
import { MoveTooltip } from "../MoveTooltip";
import { TypeIcon } from "../TypeIcon";
import { CheckIcon } from "../Icons";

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
  const accent = typeColor(move.move_type);

  return (
    <>
      <button
        type="button"
        className={`move-pick-btn${selected ? " selected" : ""}`}
        style={{ "--move-accent": accent } as CSSProperties}
        onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY })}
        onMouseLeave={() => setTip(null)}
        onFocus={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setTip((cur) => cur ?? { x: r.right, y: r.top });
        }}
        onBlur={() => setTip(null)}
        onClick={onToggle}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontWeight: 700, fontSize: "0.9rem" }}>
            {selected && <CheckIcon size={15} style={{ color: "var(--accent-2)" }} />}
            <span>{titleCase(move.name)}</span>
          </span>
          <TypeIcon type={move.move_type} size={18} />
        </div>
        <span className="muted" style={{ display: "block", fontSize: "0.78rem" }}>
          {moveClassName(move.damage_class)} · {t("move.power")} {move.power || "—"} ·{" "}
          {t("move.accuracy")} {move.accuracy}% · {t("move.pp")} {move.pp}
          {reason ? ` · ${reason}` : ""}
        </span>
      </button>

      <MoveTooltip move={move} tip={tip} onClose={() => setTip(null)} />
    </>
  );
}

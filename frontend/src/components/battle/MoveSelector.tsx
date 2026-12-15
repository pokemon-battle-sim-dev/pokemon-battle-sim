import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MoveInfo } from "../../types";
import { titleCase } from "../../utils/format";
import { MoveTooltip } from "../MoveTooltip";
import { TypeIcon } from "../TypeIcon";

export function MoveSelector({
  moves,
  onUse,
  onBack,
  busy,
}: {
  moves: MoveInfo[];
  onUse: (index: number) => void;
  onBack: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(0);
  const [tip, setTip] = useState<{ x: number; y: number; move: MoveInfo } | null>(null);
  const idx = moves[selected] ? selected : 0;
  const chosen = moves[idx];

  return (
    <div>
      <div className="command-head">
        <div>
          <div className="command-eyebrow">SELECT A MOVE</div>
          <h2>{t("battle.chooseMove")}</h2>
        </div>
        <button className="nav-btn nav-btn-secondary" onClick={onBack} style={{ padding: "9px 14px" }}>
          {t("common.back")}
        </button>
      </div>

      <div className="command-grid-pro">
        {moves.slice(0, 4).map((m, i) => {
          const usable = m.current_pp > 0;
          return (
            <button
              key={m.name}
              className={`command-card command-move${i === idx ? " active" : ""}${usable ? "" : " disabled"}`}
              disabled={!usable}
              onClick={() => setSelected(i)}
              onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, move: m })}
              onMouseLeave={() => setTip(null)}
              onFocus={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setTip((t) => t ?? { x: r.right, y: r.top, move: m });
              }}
              onBlur={() => setTip(null)}
            >
              <span className="command-icon" style={{ background: "#3a4f68" }}>
                <TypeIcon type={m.move_type} size={18} />
              </span>
              <span className="command-copy">
                <strong>{titleCase(m.name)}</strong>
                <small>
                  {t("battle.moveInfo", {
                    power: m.power || "—",
                    accuracy: m.accuracy,
                    current: m.current_pp,
                    pp: m.pp,
                  })}
                </small>
              </span>
              {!usable && <span className="command-copy"><small>{t("battle.noPP")}</small></span>}
            </button>
          );
        })}
      </div>

      <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end" }}>
        <button
          className="nav-btn nav-btn-primary"
          disabled={busy || !chosen || chosen.current_pp <= 0}
          onClick={() => onUse(idx)}
        >
          {t("battle.use", { name: chosen ? titleCase(chosen.name) : "" })}
        </button>
      </div>

      <MoveTooltip
        move={tip?.move}
        tip={tip ? { x: tip.x, y: tip.y } : null}
        onClose={() => setTip(null)}
      />
    </div>
  );
}

import { useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { MoveInfo } from "../../types";
import type { CoachAction, MoveWinRateEvaluation } from "../../battle/engine/mcts";
import { moveClassName, titleCase, typeColor } from "../../utils/format";
import { TYPE_CHART } from "../../battle/engine/typeChart";
import { MoveTooltip } from "../MoveTooltip";
import { TypeIcon } from "../TypeIcon";
import { ArrowLeftIcon, ArrowRightIcon } from "../Icons";

function computeEffectiveness(
  move: MoveInfo,
  defenderTypes: string[],
  defenderAbility: string,
  chart: Record<string, Record<string, number>>
): number | null {
  if (move.damage_class === "status" || !defenderTypes.length) return null;
  if (defenderAbility.toLowerCase() === "levitate" && move.move_type === "ground") return 0;
  const row = chart[move.move_type] ?? TYPE_CHART[move.move_type] ?? {};
  let mult = 1;
  for (const dt of defenderTypes) {
    mult *= row[dt] ?? 1;
  }
  return mult;
}

export function MoveSelector({
  moves,
  opponentTypes = [],
  opponentAbility = "",
  typeChart,
  coachEvals,
  bestAction = null,
  bestMoveIndex,
  onUse,
  onBack,
  busy,
}: {
  moves: MoveInfo[];
  opponentTypes?: string[];
  opponentAbility?: string;
  typeChart?: Record<string, Record<string, number>>;
  coachEvals?: MoveWinRateEvaluation[];
  bestAction?: CoachAction | null;
  bestMoveIndex?: number;
  onUse: (index: number) => void;
  onBack: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(0);
  const [tip, setTip] = useState<{ x: number; y: number; move: MoveInfo } | null>(null);
  const idx = moves[selected] ? selected : 0;
  const chosen = moves[idx];
  const chart = typeChart ?? TYPE_CHART;

  return (
    <div>
      <div className="command-head">
        <div>
          <div className="command-eyebrow">{t("battle.moveEyebrow")}</div>
          <h2>
            {t("battle.chooseMove")}
            {bestAction?.kind === "switch" && (
              <span className="coach-delta-pill pos" style={{ marginLeft: 8, fontSize: "0.7rem" }}>
                Tip: Switch → {titleCase(bestAction.label)} ({Math.round(bestAction.winRate * 100)}%)
              </span>
            )}
          </h2>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            onClick={onBack}
            style={{ padding: "6px 12px", fontSize: "0.82rem" }}
          >
            <ArrowLeftIcon size={14} />
            <span>{t("common.back")}</span>
          </button>
          <button
            type="button"
            className="nav-btn nav-btn-primary"
            style={{ padding: "6px 14px", fontSize: "0.82rem" }}
            disabled={busy || !chosen || chosen.current_pp <= 0}
            onClick={() => onUse(idx)}
          >
            <span>{t("battle.use", { name: chosen ? titleCase(chosen.name) : "" })}</span>
            <ArrowRightIcon size={14} />
          </button>
        </div>
      </div>

      <div className="command-grid-pro">
        {moves.slice(0, 4).map((m, i) => {
          const usable = m.current_pp > 0;
          const accent = typeColor(m.move_type);
          const eff = computeEffectiveness(m, opponentTypes, opponentAbility, chart);
          const ev = coachEvals?.find((e) => e.moveIndex === i);
          const isBest =
            coachEvals != null &&
            bestMoveIndex === i &&
            bestAction?.kind !== "switch";
          const isBestMoveOnly =
            coachEvals != null &&
            bestMoveIndex === i &&
            bestAction?.kind === "switch";
          const pct = ev ? Math.round(ev.winRate * 100) : null;
          const deltaPct = ev ? Math.round(ev.delta * 100) : null;
          return (
            <button
              key={m.name}
              type="button"
              className={`command-card command-move${i === idx ? " active" : ""}${usable ? "" : " disabled"}`}
              style={{ "--move-accent": accent } as CSSProperties}
              disabled={!usable}
              onClick={() => setSelected(i)}
              onDoubleClick={() => usable && !busy && onUse(i)}
              onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, move: m })}
              onMouseLeave={() => setTip(null)}
              onFocus={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setTip((cur) => cur ?? { x: r.right, y: r.top, move: m });
              }}
              onBlur={() => setTip(null)}
            >
              <span className="command-icon">
                <TypeIcon type={m.move_type} size={20} />
              </span>
              <span className="command-copy">
                <strong>
                  {titleCase(m.name)}
                  {isBest && <span className="coach-best-tag">★ BEST</span>}
                  {isBestMoveOnly && <span className="coach-best-tag" style={{ opacity: 0.72 }}>TOP MOVE</span>}
                </strong>
                <small>
                  {moveClassName(m.damage_class)} ·{" "}
                  {t("battle.moveInfo", {
                    power: m.power || "—",
                    accuracy: m.accuracy,
                    current: m.current_pp,
                    pp: m.pp,
                  })}
                </small>
              </span>

              <span className="move-pill-stack">
                {!usable ? (
                  <span className="eff-pill immune">{t("battle.noPP")}</span>
                ) : eff != null && eff !== 1 ? (
                  <span
                    className={`eff-pill ${eff === 0 ? "immune" : eff > 1 ? "super" : "resist"}`}
                  >
                    {eff === 0
                      ? t("battle.effImmune")
                      : eff > 1
                        ? t("battle.effSuper", { mult: eff })
                        : t("battle.effResist", { mult: eff === 0.5 ? "½" : eff === 0.25 ? "¼" : eff })}
                  </span>
                ) : null}
                {ev && pct !== null && deltaPct !== null && (
                  <span
                    className={`coach-delta-pill ${deltaPct > 0 ? "pos" : deltaPct < 0 ? "neg" : "flat"}`}
                    style={{ marginTop: 0 }}
                  >
                    {pct}% ({deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`})
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <MoveTooltip
        move={tip?.move}
        tip={tip ? { x: tip.x, y: tip.y } : null}
        onClose={() => setTip(null)}
      />
    </div>
  );
}

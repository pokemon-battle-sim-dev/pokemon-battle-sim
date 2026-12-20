import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { TeamMemberInfo } from "../../types";
import type { SwitchWinRateEvaluation } from "../../battle/engine/mcts";
import { titleCase, typeColor } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { StatusChips } from "../StatusChips";
import { HealthBar } from "./HealthBar";
import { ArrowLeftIcon } from "../Icons";

export function SwitchSelector({
  team,
  activeIdx,
  forced,
  onSwitch,
  onBack,
  busy,
  coachSwitchEvals,
  bestSwitchIndex = null,
}: {
  team: TeamMemberInfo[];
  activeIdx: number;
  forced: boolean;
  onSwitch: (index: number) => void;
  onBack?: () => void;
  busy: boolean;
  coachSwitchEvals?: SwitchWinRateEvaluation[];
  bestSwitchIndex?: number | null;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <div className="command-head">
        <div>
          <div className="command-eyebrow">{t("battle.pokemon")}</div>
          <h2>{forced ? t("battle.forcedSwitchTitle") : t("battle.switchTitle")}</h2>
        </div>
        {!forced && onBack && (
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            onClick={onBack}
            style={{ padding: "8px 14px" }}
          >
            <ArrowLeftIcon size={14} />
            <span>{t("common.back")}</span>
          </button>
        )}
      </div>

      {forced && <div className="error-banner">{t("battle.forcedNotice")}</div>}
      {!forced && <div className="muted">{t("battle.switchHint")}</div>}

      <div className="switch-grid">
        {team.map((member, idx) => {
          const fainted = member.fainted || member.current_hp <= 0;
          const active = idx === activeIdx;
          const swEv = coachSwitchEvals?.find((e) => e.targetIndex === idx);
          const isBestSw = swEv != null && bestSwitchIndex === idx;
          const swPct = swEv ? Math.round(swEv.winRate * 100) : null;
          const swDelta = swEv ? Math.round(swEv.delta * 100) : null;
          return (
            <div
              key={member.id ?? idx}
              className="pokemon-card"
              style={{ "--type-accent": typeColor(member.types[0] ?? "normal") } as CSSProperties}
            >
              <img
                className="thumb"
                src={getPokemonImage(member.name, "full")}
                alt={member.name}
                onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
              />
              <div className="info">
                <div style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span>{titleCase(member.name)}</span>
                  <span className="slot-pill">Lv.{member.level}</span>
                  {active && <span className="slot-pill lead">{t("battle.onField")}</span>}
                  {fainted && <span className="slot-pill">{t("battle.faintedTag")}</span>}
                  {isBestSw && <span className="coach-best-tag">★ BEST</span>}
                  {swEv && swPct !== null && swDelta !== null && (
                    <span
                      className={`coach-delta-pill ${swDelta > 0 ? "pos" : swDelta < 0 ? "neg" : "flat"}`}
                      style={{ marginTop: 0 }}
                    >
                      {swPct}% ({swDelta >= 0 ? `+${swDelta}%` : `${swDelta}%`})
                    </span>
                  )}
                </div>
                <HealthBar current={member.current_hp} max={member.max_hp} />
                <StatusChips
                  status={member.status}
                  volatileStatuses={member.volatile_statuses}
                  substituteHp={member.substitute_hp}
                />
              </div>
              <div className="actions">
                {active ? (
                  <span className="muted">{t("battle.currentActive")}</span>
                ) : fainted ? (
                  <span className="muted">{t("battle.cannotSwitch")}</span>
                ) : (
                  <button
                    type="button"
                    className="nav-btn nav-btn-primary"
                    style={{ padding: "8px 12px", fontSize: "0.78rem" }}
                    disabled={busy}
                    onClick={() => onSwitch(idx)}
                  >
                    {t("battle.switchIn")}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

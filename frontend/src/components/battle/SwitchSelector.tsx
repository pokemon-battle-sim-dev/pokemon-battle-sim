import { useTranslation } from "react-i18next";
import type { TeamMemberInfo } from "../../types";
import { titleCase } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { StatusChips } from "../StatusChips";
import { HealthBar } from "./HealthBar";

export function SwitchSelector({
  team,
  activeIdx,
  forced,
  onSwitch,
  onBack,
  busy,
}: {
  team: TeamMemberInfo[];
  activeIdx: number;
  forced: boolean;
  onSwitch: (index: number) => void;
  onBack?: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="card">
      <h4>{forced ? t("battle.forcedSwitchTitle") : t("battle.switchTitle")}</h4>
      {forced && <div className="error-banner">{t("battle.forcedNotice")}</div>}
      {!forced && <div className="muted">{t("battle.switchHint")}</div>}
      {team.map((member, idx) => {
        const fainted = member.fainted;
        const active = idx === activeIdx;
        const selectable = !fainted && !active;
        return (
          <div key={member.id ?? idx} className="pokemon-card">
            <img
              className="thumb"
              src={getPokemonImage(member.name, "full")}
              alt={member.name}
              onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
            />
            <div className="info">
              <div style={{ fontWeight: 700 }}>
                {titleCase(member.name)} · Lv.{member.level}{" "}
                {active ? t("battle.onField") : fainted ? t("battle.faintedTag") : ""}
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
                <button className="primary" disabled={busy} onClick={() => onSwitch(idx)}>
                  {t("battle.switchIn")}
                </button>
              )}
            </div>
          </div>
        );
      })}
      {!forced && onBack && <button onClick={onBack}>{t("common.back")}</button>}
    </div>
  );
}

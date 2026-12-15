import { useTranslation } from "react-i18next";
import { hpColor } from "../../utils/format";

export function HealthBar({
  current,
  max,
  label = "HP",
}: {
  current: number;
  max: number;
  label?: string;
}) {
  const { t } = useTranslation();
  const cur = Math.max(0, current);
  const mx = Math.max(1, max);
  const ratio = Math.max(0, Math.min(1, cur / mx));
  const fainted = cur <= 0;
  const low = !fainted && ratio <= 0.2;

  return (
    <div className="hp-bar-wrap">
      <div className="hp-bar-head">
        <span style={{ fontWeight: 700 }}>{label}</span>
        <span className="hp-num">
          {cur} / {mx}
          {fainted ? ` · ${t("battle.faintedShort")}` : ""}
        </span>
      </div>
      <div className="hp-bar-track">
        <div
          className={`hp-bar-fill${low ? " low" : ""}`}
          style={{ width: `${ratio * 100}%`, background: hpColor(cur, mx) }}
        />
      </div>
    </div>
  );
}

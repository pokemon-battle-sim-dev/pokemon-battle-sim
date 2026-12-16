import { useTranslation } from "react-i18next";
import { ClockIcon, LogOutIcon, RefreshIcon, SwordsIcon, ZapIcon } from "../Icons";

export function BattleHeader({
  mode,
  onModeChange,
  onExit,
  onReset,
  isLocal = false,
}: {
  mode: "fast" | "normal";
  onModeChange: (m: "fast" | "normal") => void;
  onExit: () => void;
  onReset?: () => void;
  isLocal?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="match-top">
      <div className="match-heading">
        <div className="match-emblem">
          <SwordsIcon size={22} />
        </div>
        <div>
          <div className="match-eyebrow">
            <span className="eyebrow-line" aria-hidden="true" />
            <span>{isLocal ? t("battle.localEyebrow") : t("battle.eyebrow")}</span>
          </div>
          <h1>
            {t("battle.titlePrimary")} <span>{t("battle.titleAccent")}</span>
          </h1>
          <p>{isLocal ? t("battle.localSubtitle") : t("battle.subtitle")}</p>
        </div>
      </div>

      <div className="match-controls">
        <div className="mode-switch-pro" role="group" aria-label="Battle speed">
          <button
            type="button"
            className={mode === "fast" ? "active" : ""}
            onClick={() => onModeChange("fast")}
          >
            <ZapIcon size={14} />
            <span>{t("battle.fast")}</span>
          </button>
          <button
            type="button"
            className={mode === "normal" ? "active" : ""}
            onClick={() => onModeChange("normal")}
          >
            <ClockIcon size={14} />
            <span>{t("battle.normal")}</span>
          </button>
        </div>

        {onReset && (
          <button type="button" className="nav-btn nav-btn-secondary" onClick={onReset}>
            <RefreshIcon size={14} />
            <span>{t("battle.reset")}</span>
          </button>
        )}

        <button type="button" className="exit-pro" onClick={onExit}>
          <LogOutIcon size={14} />
          <span>{t("battle.exit")}</span>
        </button>
      </div>
    </div>
  );
}

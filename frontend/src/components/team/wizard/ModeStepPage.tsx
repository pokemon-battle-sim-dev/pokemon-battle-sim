import { useTranslation } from "react-i18next";
import type { PlayMode } from "../ModeEntryPanel";
import { CpuIcon, ShieldIcon, SwordsIcon } from "../../Icons";

export function ModeStepPage({
  playMode,
  backendOnline,
  onChangeMode,
  onOpenPvp,
}: {
  playMode: PlayMode;
  backendOnline: boolean;
  onChangeMode: (m: PlayMode) => void;
  onOpenPvp?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <section className="wizard-panel" aria-label={t("wizard.modeTitle")}>
      <div className="wizard-panel-head">
        <h2>{t("wizard.modeTitle")}</h2>
        <p>{t("wizard.modeSubtitle")}</p>
      </div>

      <div className="wizard-option-grid">
        <button
          type="button"
          className={`wizard-choice-card${playMode === "pve-local" ? " active" : ""}`}
          onClick={() => onChangeMode("pve-local")}
        >
          <span className="wizard-choice-icon">
            <CpuIcon size={20} />
          </span>
          <strong>{t("mode.pveLocal")}</strong>
          <p>{t("wizard.localDetail")}</p>
          <div className="wizard-choice-meta">
            <span className="wizard-choice-tag">100% Offline</span>
            <span className="wizard-choice-tag">MCTS Coach</span>
            <span className="wizard-choice-tag">TS Engine</span>
          </div>
        </button>

        <button
          type="button"
          className={`wizard-choice-card${playMode === "pve-online" ? " active" : ""}`}
          disabled={!backendOnline}
          title={!backendOnline ? t("team.onlineOfflineHint") : undefined}
          onClick={() => onChangeMode("pve-online")}
        >
          <span className="wizard-choice-icon">
            <SwordsIcon size={20} />
          </span>
          <strong>
            {t("mode.pveOnline")}
            {!backendOnline && <em className="mode-tag-off">{t("team.offlineTag")}</em>}
          </strong>
          <p>{t("wizard.onlineDetail")}</p>
          <div className="wizard-choice-meta">
            <span className="wizard-choice-tag">FastAPI</span>
            <span className="wizard-choice-tag">Authoritative</span>
            <span className="wizard-choice-tag">Event Stream</span>
          </div>
        </button>

        <button
          type="button"
          className={`wizard-choice-card${onOpenPvp ? " wizard-choice-card--pvp" : ""}`}
          disabled={!onOpenPvp}
          aria-disabled={!onOpenPvp}
          onClick={() => onOpenPvp?.()}
        >
          <span className="wizard-choice-icon">
            <ShieldIcon size={20} />
          </span>
          <strong>
            {t("mode.pvp")}
            <em className={onOpenPvp ? "mode-tag-live" : "mode-tag-soon"}>
              {onOpenPvp ? t("pvp.entryTag") : t("mode.comingSoon")}
            </em>
          </strong>
          <p>{onOpenPvp ? t("pvp.entryDesc") : t("wizard.pvpDetail")}</p>
          <div className="wizard-choice-meta">
            <span className="wizard-choice-tag">Invite</span>
            <span className="wizard-choice-tag">Private</span>
            <span className="wizard-choice-tag">Realtime</span>
          </div>
        </button>
      </div>
    </section>
  );
}

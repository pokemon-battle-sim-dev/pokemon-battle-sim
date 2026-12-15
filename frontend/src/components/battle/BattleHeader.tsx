import { useTranslation } from "react-i18next";

export function BattleHeader({
  mode,
  onModeChange,
  onExit,
}: {
  mode: "fast" | "normal";
  onModeChange: (m: "fast" | "normal") => void;
  onExit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="match-top">
      <div className="match-heading">
        <div className="match-emblem">⚔</div>
        <div>
          <div className="match-eyebrow">
            <span className="eyebrow-line"></span> SINGLE PLAYER · BATTLE ARENA
          </div>
          <h1>Pokémon <span>Battle</span></h1>
          <p>Make your move. The next turn is yours.</p>
        </div>
      </div>
      <div className="match-controls">
        <div className="mode-switch-pro" role="group" aria-label="Battle speed">
          <button
            className={mode === "fast" ? "active" : ""}
            onClick={() => onModeChange("fast")}
          >
            ⚡ <span>{t("battle.fast")}</span>
          </button>
          <button
            className={mode === "normal" ? "active" : ""}
            onClick={() => onModeChange("normal")}
          >
            ◷ <span>{t("battle.normal")}</span>
          </button>
        </div>
        <button className="exit-pro" onClick={onExit}>
          ↗ <span>{t("battle.exit")}</span>
        </button>
      </div>
    </div>
  );
}

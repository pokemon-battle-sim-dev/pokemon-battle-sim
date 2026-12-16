import { useTranslation } from "react-i18next";
import { RefreshIcon, TrophyIcon } from "../Icons";

export function TurnInfo({
  turnCount,
  needsSwitch,
  winner,
  onPlayAgain,
  onReturn,
}: {
  turnCount: number;
  needsSwitch: boolean;
  winner: string | null;
  onPlayAgain?: () => void;
  onReturn?: () => void;
}) {
  const { t } = useTranslation();
  if (winner) {
    const text =
      winner === "player"
        ? t("battle.win")
        : winner === "opponent"
          ? t("battle.lose")
          : t("battle.draw");
    const cls = winner === "player" ? "win" : winner === "opponent" ? "lose" : "draw";
    return (
      <div className={`turn-banner result result-${cls}`}>
        <TrophyIcon size={18} />
        <span>{text}</span>
        {onPlayAgain && (
          <button
            type="button"
            className="nav-btn nav-btn-primary"
            style={{ padding: "6px 14px", fontSize: "0.8rem" }}
            onClick={onPlayAgain}
          >
            <RefreshIcon size={14} />
            <span>{t("battle.playAgain")}</span>
          </button>
        )}
        {onReturn && (
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            style={{ padding: "6px 14px", fontSize: "0.8rem" }}
            onClick={onReturn}
          >
            <span>{t("battle.returnToBuilder")}</span>
          </button>
        )}
      </div>
    );
  }
  const label = needsSwitch ? t("battle.selectSub") : t("battle.selectAction");
  return <div className="turn-banner">{t("battle.turn", { turn: turnCount, label })}</div>;
}

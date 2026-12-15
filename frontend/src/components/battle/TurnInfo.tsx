import { useTranslation } from "react-i18next";

export function TurnInfo({
  turnCount,
  needsSwitch,
  winner,
}: {
  turnCount: number;
  needsSwitch: boolean;
  winner: string | null;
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
    return <div className={`turn-banner result result-${cls}`}>{text}</div>;
  }
  const label = needsSwitch ? t("battle.selectSub") : t("battle.selectAction");
  return <div className="turn-banner">{t("battle.turn", { turn: turnCount, label })}</div>;
}

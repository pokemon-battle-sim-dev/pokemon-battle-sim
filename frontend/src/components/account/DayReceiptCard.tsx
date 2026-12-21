import { useTranslation } from "react-i18next";
import type { AccountProfile } from "../../data/accountStore";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { PokeballIcon } from "../Icons";
import {
  getDayReceipt,
  getTrainerDisplayId,
  type DayReceiptLine,
} from "./accountArtModel";

export function DayReceiptCard({
  account,
  now,
}: {
  account: AccountProfile;
  /** Retained for callers; copy now follows the active i18n language. */
  isZh?: boolean;
  now?: number;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const timestamp = now ?? Date.now();
  const receipt = getDayReceipt(account.battleHistory, timestamp);
  const avatar = account.avatarSpecies || "pikachu";
  const displayId = getTrainerDisplayId(account.username);
  const dateLabel = new Date(timestamp).toLocaleDateString(isZh ? "zh-CN" : "en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const visibleLines = receipt.todayLines.slice(0, 4);
  const hiddenCount = Math.max(0, receipt.todayLines.length - visibleLines.length);

  const receiptGameLabel = (line: DayReceiptLine): string => {
    if (line.mode === "online") return t("accountReceipt.onlineBattle");
    if (line.mode === "tower") return t("accountReceipt.battleTower");
    if (line.difficulty) {
      const difficultyKey = line.difficulty.toLowerCase();
      const knownDifficulty = ["easy", "normal", "hard", "expert", "mcts"].includes(
        difficultyKey
      );
      const difficulty = knownDifficulty
        ? t(`accountReceipt.difficulty.${difficultyKey}`)
        : line.difficulty.slice(0, 1).toUpperCase() + line.difficulty.slice(1);
      return t("accountReceipt.localBattleWithDifficulty", { difficulty });
    }
    return t("accountReceipt.localBattle");
  };

  const receiptResultLabel = (line: DayReceiptLine): string => {
    const outcomeKey =
      line.result === "win" ? "win" : line.result === "loss" ? "loss" : "draw";
    return t(`accountReceipt.outcomes.${outcomeKey}`, { points: line.points });
  };

  return (
    <aside
      className="acct-receipt-rail"
      aria-label={t("accountReceipt.railLabel")}
    >
      <article className="acct-receipt" data-testid="acct-day-receipt">
        <header className="acct-receipt-head">
          <span className="acct-receipt-mark" aria-hidden="true">
            <PokeballIcon size={17} />
          </span>
          <h2>{t("accountReceipt.title")}</h2>
          <span className="acct-receipt-sub">{t("accountReceipt.subtitle")}</span>
        </header>
        <p className="acct-receipt-date">
          <span>{t("accountReceipt.date")}</span>
          <strong>{dateLabel}</strong>
        </p>
        <div className="acct-receipt-cols" aria-hidden="true">
          <span>{t("accountReceipt.game")}</span>
          <span>{t("accountReceipt.result")}</span>
        </div>
        <ul className="acct-receipt-ledger">
          {visibleLines.length > 0 ? (
            visibleLines.map((line) => (
              <li key={line.id} className={`acct-receipt-row is-${line.result}`}>
                <span className="acct-receipt-game">{receiptGameLabel(line)}</span>
                <span className="acct-receipt-dots" aria-hidden="true" />
                <span className="acct-receipt-result">{receiptResultLabel(line)}</span>
              </li>
            ))
          ) : (
            <li className="acct-receipt-row is-empty">
              <span className="acct-receipt-game">
                {t("accountReceipt.noSettled")}
              </span>
              <span className="acct-receipt-dots" aria-hidden="true" />
              <span className="acct-receipt-result">—</span>
            </li>
          )}
        </ul>
        {hiddenCount > 0 && (
          <p className="acct-receipt-more">
            {t("accountReceipt.more", { count: hiddenCount })}
          </p>
        )}
        {receipt.todayBattles === 0 && (
          <p className="acct-receipt-hint">{t("accountReceipt.hint")}</p>
        )}
        <div className="acct-receipt-summary">
          <div>
            <span>{t("accountReceipt.summary.today")}</span>
            <strong>{receipt.todayBattles}</strong>
          </div>
          <div>
            <span>{t("accountReceipt.summary.todayWins")}</span>
            <strong>{receipt.todayWins}</strong>
          </div>
          <div>
            <span>{t("accountReceipt.summary.activeDays")}</span>
            <strong>{receipt.activeDays}</strong>
          </div>
        </div>
        <div className="acct-receipt-stamp" aria-hidden="true">
          <span>{t("accountReceipt.stamp")}</span>
          <img src={getPokemonImage(avatar, "full")} alt="" draggable={false} />
          <strong>
            {t("accountReceipt.played", { count: receipt.todayBattles })}
          </strong>
        </div>
        <div className="acct-receipt-barcode" aria-hidden="true" />
        <p className="acct-receipt-id">{t("accountReceipt.trainerId", { id: displayId })}</p>
        <a className="acct-receipt-cta" href="#/daily-challenge">
          {t("accountReceipt.playDaily")}
        </a>
        <a className="acct-receipt-link" href="#/account/history">
          {t("accountReceipt.fullReceipt")}
        </a>
      </article>
      <div className="acct-receipt-teeth" aria-hidden="true" />
    </aside>
  );
}

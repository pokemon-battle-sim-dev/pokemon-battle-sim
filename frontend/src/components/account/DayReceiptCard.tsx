import type { AccountProfile } from "../../data/accountStore";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { PokeballIcon } from "../Icons";
import {
  getDayReceipt,
  getTrainerDisplayId,
  type DayReceiptLine,
} from "./accountArtModel";

function receiptGameLabel(line: DayReceiptLine, isZh: boolean): string {
  if (line.mode === "online") return isZh ? "在线对战" : "Online battle";
  if (line.mode === "tower") return isZh ? "对战塔" : "Battle Tower";
  if (line.difficulty) {
    const difficulty = line.difficulty.slice(0, 1).toUpperCase() + line.difficulty.slice(1);
    return isZh ? `本地对战 · ${difficulty}` : `Local battle · ${difficulty}`;
  }
  return isZh ? "本地对战" : "Local battle";
}

function receiptResultLabel(line: DayReceiptLine, isZh: boolean): string {
  const points = `+${line.points} pts`;
  if (line.result === "win") return isZh ? `胜 ${points}` : `Win ${points}`;
  if (line.result === "loss") return isZh ? `负 ${points}` : `Loss ${points}`;
  return isZh ? `平 ${points}` : `Draw ${points}`;
}

export function DayReceiptCard({
  account,
  isZh,
  now,
}: {
  account: AccountProfile;
  isZh: boolean;
  now?: number;
}) {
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

  return (
    <aside
      className="acct-receipt-rail"
      aria-label={isZh ? "今日对战回执" : "Today's battle receipt"}
    >
      <article className="acct-receipt" data-testid="acct-day-receipt">
        <header className="acct-receipt-head">
          <span className="acct-receipt-mark" aria-hidden="true">
            <PokeballIcon size={17} />
          </span>
          <h2>{isZh ? "宝可梦对战模拟器" : "Pokémon Battle Simulator"}</h2>
          <span className="acct-receipt-sub">{isZh ? "每日回执" : "DAY RECEIPT"}</span>
        </header>
        <p className="acct-receipt-date">
          <span>{isZh ? "日期" : "DATE"}</span>
          <strong>{dateLabel}</strong>
        </p>
        <div className="acct-receipt-cols" aria-hidden="true">
          <span>{isZh ? "对战" : "GAME"}</span>
          <span>{isZh ? "结果" : "RESULT"}</span>
        </div>
        <ul className="acct-receipt-ledger">
          {visibleLines.length > 0 ? (
            visibleLines.map((line) => (
              <li key={line.id} className={`acct-receipt-row is-${line.result}`}>
                <span className="acct-receipt-game">{receiptGameLabel(line, isZh)}</span>
                <span className="acct-receipt-dots" aria-hidden="true" />
                <span className="acct-receipt-result">{receiptResultLabel(line, isZh)}</span>
              </li>
            ))
          ) : (
            <li className="acct-receipt-row is-empty">
              <span className="acct-receipt-game">
                {isZh ? "尚无已结算对战" : "No settled battles"}
              </span>
              <span className="acct-receipt-dots" aria-hidden="true" />
              <span className="acct-receipt-result">—</span>
            </li>
          )}
        </ul>
        {hiddenCount > 0 && (
          <p className="acct-receipt-more">
            {isZh ? `另有 ${hiddenCount} 场，见完整回执` : `+${hiddenCount} more in the full receipt`}
          </p>
        )}
        {receipt.todayBattles === 0 && (
          <p className="acct-receipt-hint">
            {isZh
              ? "完成今天就战，这里会自动记录结果与积分。"
              : "Finish a battle today and its result lands here automatically."}
          </p>
        )}
        <div className="acct-receipt-summary">
          <div>
            <span>{isZh ? "今日对战" : "TODAY"}</span>
            <strong>{receipt.todayBattles}</strong>
          </div>
          <div>
            <span>{isZh ? "今日胜场" : "TODAY WINS"}</span>
            <strong>{receipt.todayWins}</strong>
          </div>
          <div>
            <span>{isZh ? "活跃天数" : "ACTIVE DAYS"}</span>
            <strong>{receipt.activeDays}</strong>
          </div>
        </div>
        <div className="acct-receipt-stamp" aria-hidden="true">
          <span>Today</span>
          <img src={getPokemonImage(avatar, "full")} alt="" draggable={false} />
          <strong>
            {isZh ? `${receipt.todayBattles} 场对战` : `${receipt.todayBattles} played`}
          </strong>
        </div>
        <div className="acct-receipt-barcode" aria-hidden="true" />
        <p className="acct-receipt-id">TRAINER ID {displayId}</p>
        <a className="acct-receipt-cta" href="#/daily-challenge">
          {isZh ? "进入每日挑战" : "Play daily challenge"}
        </a>
        <a className="acct-receipt-link" href="#/account/history">
          {isZh ? "查看完整回执" : "Full receipt"}
        </a>
      </article>
      <div className="acct-receipt-teeth" aria-hidden="true" />
    </aside>
  );
}

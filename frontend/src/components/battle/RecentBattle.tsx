import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { BattleEvent } from "../../types";
import { eventText } from "../../utils/format";
import { ClockIcon } from "../Icons";

function eventTone(type: string): string {
  switch (type) {
    case "damage":
    case "faint":
      return "ev-damage";
    case "heal":
      return "ev-heal";
    case "stat_change":
      return "ev-stat";
    case "status_apply":
      return "ev-status";
    case "move_miss":
    case "move_failed":
      return "ev-dim";
    case "weather_change":
    case "field_change":
      return "ev-field";
    case "switch_in":
    case "switch_out":
      return "ev-switch";
    default:
      return "";
  }
}

/**
 * Live battle event feed rendered alongside the command deck.
 */
export function RecentBattle({
  recent,
  turn,
  playing,
}: {
  recent: BattleEvent[];
  turn: number;
  playing: boolean;
}) {
  const { t } = useTranslation();
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [recent.length]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div className="feed-head">
        <div>
          <div className="feed-eyebrow">{t("battle.feedEyebrow")}</div>
          <h3>{t("battle.feedTitle")}</h3>
        </div>
        <span className="event-count">{t("battle.feedEvents", { count: recent.length })}</span>
      </div>

      <div ref={bodyRef} className="feed-body">
        {!recent.length ? (
          <div className="feed-empty">
            <span className="feed-orb">
              <ClockIcon size={17} />
            </span>
            <div>
              <b>{t("battle.feedAwaiting")}</b>
              <small>{t("battle.feedEmptyHint")}</small>
            </div>
          </div>
        ) : (
          recent.map((e, idx) => (
            <div
              key={e.sequence}
              className={`feed-line ${eventTone(e.type)}${idx === recent.length - 1 ? " latest" : ""}`}
            >
              {eventText(e)}
            </div>
          ))
        )}
      </div>

      <div className="feed-footer">
        <span className={`feed-pulse${playing ? " live" : ""}`} aria-hidden="true" />
        <span>{playing ? t("battle.recentPlaying") : t("battle.recentIdle")}</span>
        <span className="feed-lock">
          {t("battle.turnBadge")} {turn}
        </span>
      </div>
    </div>
  );
}

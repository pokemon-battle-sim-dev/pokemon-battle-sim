import { useTranslation } from "react-i18next";
import type { BattleEvent } from "../../types";
import { eventText } from "../../utils/format";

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
 * Live "recent activity" feed, rendered in the battle sidebar. Shows the most
 * recent events as they play back; a pulse indicates the match is live.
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

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="feed-head">
        <div>
          <div className="feed-eyebrow">MATCH ACTIVITY</div>
          <h3>{t("battle.feedTitle")}</h3>
        </div>
        <span className="event-count">{recent.length} EVENTS</span>
      </div>

      <div className="feed-body">
        {!recent.length ? (
          <div className="feed-empty">
            <span className="feed-orb">◷</span>
            <div>
              <b>{t("battle.feedAwaiting")}</b>
              <small>{t("battle.feedEmptyHint")}</small>
            </div>
          </div>
        ) : (
          recent.map((e) => (
            <div key={e.sequence} className={`feed-line log-line ${eventTone(e.type)} latest`}>
              {eventText(e)}
            </div>
          ))
        )}
      </div>

      <div className="feed-footer">
        <span className={`feed-pulse${playing ? " live" : ""}`}></span>
        {playing ? t("battle.recentPlaying") : "Battle is ready"}
        <span className="feed-lock">TURN {turn}</span>
      </div>
    </div>
  );
}

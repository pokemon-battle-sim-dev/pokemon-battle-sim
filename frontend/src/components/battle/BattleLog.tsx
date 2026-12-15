import { useMemo, useState } from "react";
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
 * Full battle log rendered at the bottom of the page. Groups events by turn and
 * colours them by type. Collapsible: shows the last few turns by default.
 */
export function BattleLog({ events }: { events: BattleEvent[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const groups = useMemo(() => {
    const out: { turn: number; lines: BattleEvent[] }[] = [];
    for (const e of events) {
      const last = out[out.length - 1];
      if (last && last.turn === e.turn) {
        last.lines.push(e);
      } else {
        out.push({ turn: e.turn, lines: [e] });
      }
    }
    return out;
  }, [events]);

  const visibleGroups = open ? groups : groups.slice(-3);

  return (
    <div className="nav-panel" style={{ marginTop: 14, overflow: "hidden" }}>
      <button
        type="button"
        className="log-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="log-toggle-title">
          {t("battle.logToggle", { count: events.length })}
        </span>
        <span className="log-toggle-arrow">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="log-toggle-body">
          {!events.length && <div className="muted">{t("battle.logEmpty")}</div>}
          {visibleGroups.map((g) => (
            <div key={g.turn}>
              <div className="log-turn-head">
                {g.turn === 0 ? t("battle.opening") : t("battle.turnLabel", { turn: g.turn })}
              </div>
              {g.lines.map((e) => (
                <div key={e.sequence} className={`log-line ${eventTone(e.type)} log-line-item`}>
                  {eventText(e)}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import type { BattleEvent } from "../../types";
import { eventText } from "../../utils/format";

export function RecentBattle({
  recent,
  turn,
  playing,
}: {
  recent: BattleEvent[];
  turn: number;
  playing: boolean;
}) {
  if (!recent.length) {
    return (
      <div className="recent-battle muted">
        📋 最近战况：{playing ? "播放中…" : "等待战斗事件"}
      </div>
    );
  }
  return (
    <div className="recent-battle">
      <div style={{ fontWeight: 700, marginBottom: 4 }}>
        📋 最近战况 · 第 {turn} 回合{playing ? "（播放中…）" : ""}
      </div>
      {recent.map((e) => (
        <div key={e.sequence} className="event-line latest">
          {eventText(e)}
        </div>
      ))}
    </div>
  );
}

// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { hpColor } from "../../utils/format";

export function HealthBar({
  current,
  max,
  label = "HP",
}: {
  current: number;
  max: number;
  label?: string;
}) {
  const cur = Math.max(0, current);
  const mx = Math.max(1, max);
  const ratio = Math.max(0, Math.min(1, cur / mx));
  const fainted = cur <= 0;

  return (
    <div className="hp-bar-wrap">
      <div className="hp-bar-head">
        <span style={{ fontWeight: 700 }}>{label}</span>
        <span className="hp-num">
          {cur} / {mx}
          {fainted ? " · FAINTED" : ""}
        </span>
      </div>
      <div className="hp-bar-track">
        <div
          className="hp-bar-fill"
          style={{ width: `${ratio * 100}%`, background: hpColor(cur, mx) }}
        />
      </div>
    </div>
  );
}

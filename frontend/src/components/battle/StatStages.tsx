// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { STAT_STAGE_LABELS } from "../../utils/format";

export function StatStages({ stages }: { stages: Record<string, number> }) {
  const chips = STAT_STAGE_LABELS.map(([key, label]) => {
    const stage = Number(stages?.[key] ?? 0);
    let color: string;
    let text: string;
    if (stage > 0) {
      color = "#22c55e";
      text = `+${stage}`;
    } else if (stage < 0) {
      color = "#ef4444";
      text = String(stage);
    } else {
      color = "#64748b";
      text = "±0";
    }
    return { label, text, color };
  });

  return (
    <div className="stat-stages">
      {chips.map((c) => (
        <span
          key={c.label}
          className="stat-chip"
          style={{
            background: c.color + "1f",
            borderColor: c.color + "55",
            color: c.color,
          }}
        >
          {c.label} {c.text}
        </span>
      ))}
    </div>
  );
}

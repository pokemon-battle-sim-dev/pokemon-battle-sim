import { useTranslation } from "react-i18next";
import { STAT_STAGE_KEYS, statName } from "../../utils/format";

export function StatStages({ stages }: { stages: Record<string, number> }) {
  const { t } = useTranslation();
  void t; // subscribe to language changes (labels resolve via statName below)
  const chips = STAT_STAGE_KEYS.map((key) => {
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
    return { key, label: statName(key), text, color };
  });

  return (
    <div className="stat-stages">
      {chips.map((c) => (
        <span
          key={c.key}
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

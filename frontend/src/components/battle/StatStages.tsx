import { useTranslation } from "react-i18next";
import { STAT_STAGE_KEYS, statName } from "../../utils/format";

export function StatStages({ stages }: { stages: Record<string, number> }) {
  const { t } = useTranslation();
  const modified = STAT_STAGE_KEYS.map((key) => {
    const stage = Number(stages?.[key] ?? 0);
    if (stage === 0) return null;
    const positive = stage > 0;
    const color = positive ? "var(--color-success)" : "var(--color-danger)";
    const text = positive ? `+${stage}` : String(stage);
    return { key, label: statName(key), text, color };
  }).filter((x): x is NonNullable<typeof x> => x !== null);

  if (!modified.length) {
    return <div className="stat-neutral-note">{t("battle.statsNeutral")}</div>;
  }

  return (
    <div className="stat-stages">
      {modified.map((c) => (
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

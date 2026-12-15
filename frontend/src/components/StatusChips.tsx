// Compact status chips: primary status + relevant volatile statuses + substitute.

import { useTranslation } from "react-i18next";
import { statusMeta, visibleVolatileStatuses, volatileStatusMeta } from "../utils/format";

export function StatusChips({
  status,
  volatileStatuses,
  substituteHp,
}: {
  status: string | null;
  volatileStatuses: Record<string, number>;
  substituteHp: number;
}) {
  const { t } = useTranslation();
  void t; // subscribe to language changes (labels resolve via format helpers)

  const chips: { label: string; abbr: string; color: string }[] = [];

  const primary = statusMeta(status);
  if (primary) chips.push(primary);

  for (const key of visibleVolatileStatuses(volatileStatuses)) {
    chips.push(volatileStatusMeta(key));
  }

  if (substituteHp > 0) {
    chips.push(volatileStatusMeta("substitute"));
  }

  if (!chips.length) return null;

  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 4 }}>
      {chips.map((c) => (
        <span
          key={c.abbr}
          className="status-chip"
          title={c.label}
          style={{
            background: c.color + "26",
            borderColor: c.color + "59",
            color: c.color,
          }}
        >
          {c.abbr} {c.label}
        </span>
      ))}
    </span>
  );
}

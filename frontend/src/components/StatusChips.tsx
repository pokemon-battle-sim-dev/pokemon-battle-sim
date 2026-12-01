// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Compact status chips: primary status + relevant volatile statuses + substitute.

import { STATUS_META, statusMeta, VOLATILE_STATUS_META } from "../utils/format";

const VISIBLE_VOLATILE = Object.keys(VOLATILE_STATUS_META);

export function StatusChips({
  status,
  volatileStatuses,
  substituteHp,
}: {
  status: string | null;
  volatileStatuses: Record<string, number>;
  substituteHp: number;
}) {
  const chips: { label: string; abbr: string; color: string }[] = [];

  const primary = status ? STATUS_META[status] ?? statusMeta(status) : null;
  if (primary) chips.push(primary);

  for (const key of VISIBLE_VOLATILE) {
    const value = volatileStatuses?.[key];
    if (value == null) continue;
    if (typeof value === "number" && value <= 0) continue;
    const meta = VOLATILE_STATUS_META[key];
    if (meta) chips.push(meta);
  }

  if (substituteHp > 0) {
    chips.push(VOLATILE_STATUS_META.substitute);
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

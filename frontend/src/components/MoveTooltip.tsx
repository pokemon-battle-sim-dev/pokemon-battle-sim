import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { titleCase, moveClassName, statName } from "../utils/format";
import { TypeBadge } from "./TypeIcon";

/** Minimal move fields shared by MoveProfile and the battle MoveInfo DTO. */
export interface MoveDetailData {
  name: string;
  move_type: string;
  damage_class: string;
  power: number;
  accuracy: number;
  pp: number;
  priority?: number;
  effect_entries?: string[];
  effect_chance?: number | null;
  stat_changes?: Record<string, number>;
  ailment?: string | null;
}

/**
 * Shared move detail popup. Rendered through a portal directly under
 * ``document.body`` so a parent's lingering ``transform`` (e.g. the entrance
 * animation on ``.card``) can never break ``position: fixed`` and shift the
 * tooltip away from the cursor. It does not capture pointer events, so the
 * underlying buttons stay clickable.
 */
export function MoveTooltip({
  move,
  tip,
  onClose,
}: {
  move?: MoveDetailData;
  tip: { x: number; y: number } | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  if (!tip || !move) return null;

  // A small offset keeps the popup right by the cursor, clamped to the viewport
  // so it never overflows the right/bottom edge.
  const OFFSET = 8;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.max(4, Math.min(tip.x + OFFSET, vw - 314));
  const top = Math.max(4, Math.min(tip.y + OFFSET, vh - 210));

  const changes = move.stat_changes ?? {};
  const entries = move.effect_entries ?? [];

  const content = (
    <div className="move-tooltip" style={{ left, top }} onMouseLeave={onClose}>
      <div className="tt-title">{titleCase(move.name)}</div>
      <div className="tt-row">
        <TypeBadge type={move.move_type} />
        {moveClassName(move.damage_class)}
      </div>
      <div className="tt-grid">
        <span>{t("move.power")}：{move.power || "—"}</span>
        <span>{t("move.accuracy")}：{move.accuracy}%</span>
        <span>{t("move.pp")}：{move.pp}</span>
        <span>{t("move.priority")}：{move.priority ?? 0}</span>
      </div>
      <div className="tt-effect">{entries[0] || t("move.noEffect")}</div>
      {move.effect_chance != null && (
        <div className="tt-row">{t("move.effectChance")}：{move.effect_chance}%</div>
      )}
      {Object.keys(changes).length > 0 && (
        <div className="tt-row">
          {t("event.stat_change")}：{" "}
          {Object.entries(changes)
            .map(([k, v]) => `${statName(k)} ${v > 0 ? "+" : ""}${v}`)
            .join("、")}
        </div>
      )}
      {move.ailment && move.ailment !== "none" && move.ailment !== "unknown" && (
        <div className="tt-row">{t("event.status_apply")}：{move.ailment}</div>
      )}
    </div>
  );

  return createPortal(content, document.body);
}

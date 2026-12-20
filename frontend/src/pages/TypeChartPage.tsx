import { Fragment, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { TYPE_CHART, type TypeName } from "../battle/engine/typeChart";
import { typeColor } from "../utils/typeColors";
import { markTypeChartSeen } from "../utils/journeys";
import { TypeIcon } from "../components/TypeIcon";
import type { CSSProperties } from "react";

// Canonical order (National Pokédex order of the 18 types).
const TYPES: TypeName[] = [
  "normal",
  "fire",
  "water",
  "electric",
  "grass",
  "ice",
  "fighting",
  "poison",
  "ground",
  "flying",
  "psychic",
  "bug",
  "rock",
  "ghost",
  "dragon",
  "dark",
  "steel",
  "fairy",
];

// Compact labels used by the mobile reflow. The full type name stays in the
// DOM (and is revealed to assistive tech); the short code is CSS-generated so
// the matrix keeps its canonical row labels.
const TYPE_ABBR: Record<TypeName, string> = {
  normal: "NOR",
  fire: "FIR",
  water: "WAT",
  electric: "ELE",
  grass: "GRA",
  ice: "ICE",
  fighting: "FIG",
  poison: "POI",
  ground: "GRO",
  flying: "FLY",
  psychic: "PSY",
  bug: "BUG",
  rock: "ROC",
  ghost: "GHO",
  dragon: "DRA",
  dark: "DAR",
  steel: "STE",
  fairy: "FAI",
};

function effectivenessLabel(mult: number): string {
  if (mult === 0) return "0";
  if (mult < 1) return "½";
  if (mult > 1) return "2";
  return "—";
}

function cellClass(mult: number): string {
  if (mult === 0) return "tc-cell tc-immune";
  if (mult < 1) return "tc-cell tc-weak";
  if (mult > 1) return "tc-cell tc-strong";
  return "tc-cell tc-neutral";
}

/** Tint a hex colour toward a given alpha for the weak/strong cell fill. */
function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Interactive 18×18 type-effectiveness matrix.
 *
 * Rows are the attacking type, columns the defending type. Hovering or clicking
 * a row header highlights that type's offence (its row) and defence (its
 * column) so a trainer can read both "what X hits" and "what hits X" at once.
 */
export function TypeChartPage({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<TypeName | null>(null);

  useEffect(() => {
    markTypeChartSeen();
  }, []);

  const gridStyle = useMemo(
    () => ({ "--cols": TYPES.length }) as CSSProperties,
    []
  );

  const isDim = (a: TypeName, d: TypeName) =>
    selected !== null && selected !== a && selected !== d;

  return (
    <div className="page tc-page">
      <header className="tc-header">
        <h1>{t("typeChart.title")}</h1>
        <p>{t("typeChart.subtitle")}</p>
      </header>

      <div className="tc-legend">
        <span className="tc-legend-item">
          <span className="tc-legend-swatch tc-strong" />
          {t("typeChart.superEffective")} (2×)
        </span>
        <span className="tc-legend-item">
          <span className="tc-legend-swatch tc-weak" />
          {t("typeChart.notVeryEffective")} (½×)
        </span>
        <span className="tc-legend-item">
          <span className="tc-legend-swatch tc-immune" />
          {t("typeChart.immune")} (0×)
        </span>
        <span className="tc-legend-item">
          <span className="tc-legend-swatch tc-neutral" />
          {t("typeChart.neutral")} (1×)
        </span>
      </div>

      {selected && (
        <button type="button" className="tc-reset" onClick={() => setSelected(null)}>
          {t("typeChart.clearSelection")}
        </button>
      )}

      <div className="tc-scroll">
        <div className="tc-grid" style={gridStyle}>
          {/* Corner + column (defending type) headers */}
          <div className="tc-corner" aria-hidden="true">
            {t("typeChart.defend")}
          </div>
          {TYPES.map((d) => (
            <div
              key={d}
              className="tc-colhead"
              title={d}
              style={{ "--cell": typeColor(d) } as CSSProperties}
            >
              <TypeIcon type={d} size={14} className="tc-colhead-icon" />
              <span className="tc-colhead-label">{d}</span>
            </div>
          ))}

          {/* One grid row per attacking type */}
          {TYPES.map((a) => (
            <Fragment key={a}>
              <button
                type="button"
                className="tc-rowhead"
                onClick={() => setSelected(selected === a ? null : a)}
                aria-pressed={selected === a}
                data-abbr={TYPE_ABBR[a]}
                style={{ "--cell": typeColor(a) } as CSSProperties}
              >
                <span
                  className="tc-type-dot"
                  style={{ background: typeColor(a) }}
                  aria-hidden="true"
                />
                <TypeIcon type={a} size={14} className="tc-rowhead-icon" />
                <span className="tc-rowhead-label">{a}</span>
              </button>

              {TYPES.map((d) => {
                const mult = TYPE_CHART[a]?.[d] ?? 1;
                const cls = `${cellClass(mult)}${isDim(a, d) ? " tc-dim" : " tc-lit"}`;
                const fill =
                  mult > 1
                    ? withAlpha(typeColor(a), 0.85)
                    : mult < 1
                      ? withAlpha(typeColor(a), 0.16)
                      : undefined;
                return (
                  <div
                    key={d}
                    className={cls}
                    title={`${a} → ${d}: ${mult}×`}
                    style={
                      fill
                        ? ({ "--cell": fill } as CSSProperties)
                        : undefined
                    }
                  >
                    {effectivenessLabel(mult)}
                  </div>
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

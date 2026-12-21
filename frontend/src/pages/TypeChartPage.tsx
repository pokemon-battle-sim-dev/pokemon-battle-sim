import { Fragment, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { TYPE_CHART, type TypeName, typeEffectiveness } from "../battle/engine/typeChart";
import { typeColor } from "../utils/typeColors";
import { markTypeChartSeen } from "../utils/journeys";
import { TypeIcon } from "../components/TypeIcon";
import { analyzeTeam } from "../utils/typeCoverage";
import { titleCase, typeName } from "../utils/format";
import type { PokedexCatalog } from "../types";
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

type Chart = Record<string, Record<string, number>>;

export type DefensiveBucket = 4 | 2 | 1 | 0.5 | 0.25 | 0;
export type DefensiveProfile = Record<DefensiveBucket, TypeName[]>;

export interface TypingSpecies {
  name: string;
  id: number;
  types: string[];
}

const DEFAULT_DEFENDING: TypeName[] = ["fire", "flying"];
const CATALOG_URL = "/data/catalog.json";
const BUCKETS: { id: DefensiveBucket; labelKey: string; tone: string }[] = [
  { id: 4, labelKey: "quadrupleWeak", tone: "var(--color-danger)" },
  { id: 2, labelKey: "doubleWeak", tone: "var(--color-danger)" },
  { id: 0.5, labelKey: "halfResist", tone: "var(--color-success)" },
  { id: 0.25, labelKey: "quarterResist", tone: "var(--color-success)" },
  { id: 0, labelKey: "immune", tone: "var(--color-fg-secondary)" },
  { id: 1, labelKey: "neutral", tone: "var(--color-muted)" },
];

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

/** Add, replace or remove a defending type without ever exceeding two slots. */
export function toggleDefendingType(current: TypeName[], type: TypeName): TypeName[] {
  if (current.includes(type)) return current.filter((entry) => entry !== type);
  if (current.length === 0) return [type];
  if (current.length === 1) return [current[0], type];
  return [current[0], type];
}

/** Update the primary selector, keeping the pair unique and ordered. */
export function choosePrimaryType(current: TypeName[], value: TypeName | ""): TypeName[] {
  if (!value) return current.slice(1);
  if (current[1] === value) return [value];
  return current[1] ? [value, current[1]] : [value];
}

/** Update the optional secondary selector, keeping the pair unique and ordered. */
export function chooseSecondaryType(current: TypeName[], value: TypeName | ""): TypeName[] {
  if (!value) return current.slice(0, 1);
  if (current[0] === value) return [value];
  return current[0] ? [current[0], value] : [value];
}

export function swapDefendingTypes(current: TypeName[]): TypeName[] {
  return current.length === 2 ? [current[1], current[0]] : current;
}

/**
 * Compute every attacking type's multiplier against one or two defending types.
 * Reuses the battle engine's effectiveness function (the same product used in
 * actual damage calculation), then groups the 18 attackers by result.
 */
export function computeDefensiveProfile(defendingTypes: string[]): DefensiveProfile {
  const profile: DefensiveProfile = { 4: [], 2: [], 1: [], 0.5: [], 0.25: [], 0: [] };
  const uniqueDefending = [...new Set(defendingTypes)];
  if (uniqueDefending.length === 0) return profile;
  for (const attackType of TYPES) {
    const mult = typeEffectiveness(attackType, uniqueDefending);
    if (mult === 4 || mult === 2 || mult === 1 || mult === 0.5 || mult === 0.25 || mult === 0) {
      profile[mult].push(attackType);
    }
  }
  return profile;
}

/** Return every catalog species whose typing is exactly the selected set. */
export function speciesForTyping(
  catalog: Pick<PokedexCatalog, "pokemon"> | null,
  defendingTypes: string[],
): TypingSpecies[] {
  if (!catalog || defendingTypes.length === 0) return [];
  const wanted = new Set(defendingTypes);
  const matches: TypingSpecies[] = [];
  for (const [key, profile] of Object.entries(catalog.pokemon)) {
    const actual = new Set(profile.types);
    if (actual.size !== wanted.size) continue;
    if ([...wanted].some((type) => !actual.has(type))) continue;
    matches.push({ name: profile.name || key, id: profile.id, types: profile.types });
  }
  return matches.sort((a, b) => a.id - b.id);
}

let catalogRequest: Promise<PokedexCatalog> | null = null;

function loadCatalogOnce(): Promise<PokedexCatalog> {
  if (!catalogRequest) {
    catalogRequest = fetch(CATALOG_URL, { cache: "force-cache" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Catalog request failed (${response.status})`);
        const data = (await response.json()) as PokedexCatalog;
        if (!data?.pokemon) throw new Error("Catalog payload is incomplete");
        return data;
      })
      .catch((error: unknown) => {
        catalogRequest = null;
        throw error;
      });
  }
  return catalogRequest;
}

const styles: Record<string, CSSProperties> = {
  lab: {
    display: "grid",
    gap: "var(--space-4)",
    minWidth: 0,
    padding: "clamp(16px, 2.6vw, 24px)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-lg)",
    background:
      "linear-gradient(145deg, color-mix(in srgb, var(--color-primary) 8%, var(--color-surface)), var(--color-surface) 48%)",
  },
  labHead: { display: "grid", gap: "var(--space-2)", maxWidth: "72ch" },
  kicker: {
    margin: 0,
    color: "var(--color-primary)",
    fontSize: "var(--text-xs)",
    fontWeight: 700,
    letterSpacing: "0.12em",
    textTransform: "uppercase",
  },
  labTitle: {
    margin: 0,
    fontSize: "clamp(1.35rem, 2.6vw, 1.75rem)",
    letterSpacing: "var(--tracking-heading)",
    lineHeight: 1.15,
  },
  muted: { margin: 0, color: "var(--color-muted)", fontSize: "var(--text-sm)", lineHeight: 1.55 },
  hint: {
    margin: 0,
    color: "var(--color-muted)",
    fontSize: "var(--text-xs)",
    lineHeight: 1.5,
  },
  chips: { display: "flex", flexWrap: "wrap", gap: "var(--space-2)" },
  selectorGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
    gap: "var(--space-3)",
    alignItems: "end",
  },
  field: { display: "grid", gap: "6px", minWidth: 0 },
  fieldLabel: {
    color: "var(--color-fg-secondary)",
    fontSize: "var(--text-xs)",
    fontWeight: 700,
    letterSpacing: "0.04em",
  },
  select: {
    width: "100%",
    minWidth: 0,
    minHeight: "40px",
    padding: "8px 12px",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-md)",
    background: "var(--color-surface-raised)",
    color: "var(--color-fg)",
    fontSize: "var(--text-sm)",
    fontFamily: "inherit",
  },
  actionRow: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "var(--space-2)",
    minHeight: "34px",
  },
  actionButton: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    minHeight: "34px",
    padding: "6px 12px",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-md)",
    background: "var(--color-surface-raised)",
    color: "var(--color-fg-secondary)",
    fontSize: "var(--text-xs)",
    fontWeight: 600,
    cursor: "pointer",
  },
  selectedLine: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "var(--space-2)",
    color: "var(--color-fg-secondary)",
    fontSize: "var(--text-xs)",
    fontWeight: 700,
  },
  summary: { display: "grid", gap: "var(--space-3)", minWidth: 0 },
  summaryHeading: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: "var(--space-2)",
  },
  summaryTitle: { margin: 0, fontSize: "var(--text-base)", fontWeight: 700 },
  bucketGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 136px), 1fr))",
    gap: "var(--space-2)",
    minWidth: 0,
  },
  bucket: {
    display: "grid",
    alignContent: "start",
    gap: "8px",
    minWidth: 0,
    padding: "var(--space-3)",
    border: "1px solid var(--color-border)",
    borderLeftWidth: "3px",
    borderRadius: "var(--radius-md)",
    background: "var(--color-surface-raised)",
  },
  bucketHead: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: "6px",
    fontSize: "var(--text-xs)",
    fontWeight: 700,
  },
  bucketCount: { color: "var(--color-muted)", fontWeight: 600, fontVariantNumeric: "tabular-nums" },
  pillRow: { display: "flex", flexWrap: "wrap", gap: "5px", minWidth: 0 },
  emptyMark: { color: "var(--color-muted)", fontSize: "var(--text-xs)" },
  offense: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "var(--space-2)",
    paddingTop: "var(--space-3)",
    borderTop: "1px solid var(--color-border)",
  },
  speciesBlock: {
    display: "grid",
    gap: "var(--space-3)",
    paddingTop: "var(--space-4)",
    borderTop: "1px solid var(--color-border)",
    minWidth: 0,
  },
  speciesGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 178px), 1fr))",
    gap: "var(--space-2)",
    minWidth: 0,
  },
  speciesCard: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    minWidth: 0,
    padding: "9px 11px",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-md)",
    background: "var(--color-surface-raised)",
  },
  dexNumber: {
    flex: "none",
    color: "var(--color-muted)",
    fontSize: "var(--text-xs)",
    fontVariantNumeric: "tabular-nums",
  },
  speciesInfo: { display: "grid", gap: "5px", minWidth: 0 },
  speciesName: {
    overflow: "hidden",
    color: "var(--color-fg)",
    fontSize: "var(--text-sm)",
    fontWeight: 600,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  loadingRow: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "var(--space-3)",
    padding: "var(--space-3)",
    border: "1px dashed var(--color-border)",
    borderRadius: "var(--radius-md)",
    color: "var(--color-muted)",
    fontSize: "var(--text-sm)",
  },
};

function chipStyle(type: TypeName, selectedOrder: number): CSSProperties {
  const color = typeColor(type);
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "36px",
    padding: "6px 11px",
    border: `1px solid ${selectedOrder ? color : "var(--color-border)"}`,
    borderRadius: "999px",
    background: selectedOrder
      ? `color-mix(in srgb, ${color} 26%, var(--color-surface-raised))`
      : "var(--color-surface-raised)",
    color: "var(--color-fg)",
    fontSize: "var(--text-xs)",
    fontWeight: 600,
    lineHeight: 1.2,
    cursor: "pointer",
    boxShadow: selectedOrder
      ? `inset 0 0 0 1px ${color}, 0 0 0 2px color-mix(in srgb, ${color} 24%, transparent)`
      : "none",
    transition: "background 120ms ease, border-color 120ms ease, box-shadow 120ms ease",
  };
}

function typePillStyle(type: string, emphasis = false): CSSProperties {
  const color = typeColor(type);
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    maxWidth: "100%",
    padding: emphasis ? "6px 11px" : "4px 8px",
    border: `1px solid color-mix(in srgb, ${color} 55%, var(--color-border))`,
    borderRadius: "999px",
    background: `color-mix(in srgb, ${color} ${emphasis ? 22 : 13}%, var(--color-surface-raised))`,
    color: "var(--color-fg)",
    fontSize: emphasis ? "var(--text-sm)" : "var(--text-xs)",
    fontWeight: 600,
    lineHeight: 1.2,
    whiteSpace: "nowrap",
  };
}

function TypePill({ type, emphasis = false }: { type: string; emphasis?: boolean }) {
  return (
    <span style={typePillStyle(type, emphasis)} data-type-pill={type}>
      <TypeIcon type={type} size={emphasis ? 16 : 13} />
      {typeName(type)}
    </span>
  );
}

/**
 * Interactive 18×18 type-effectiveness matrix.
 *
 * Rows are the attacking type, columns the defending type. Hovering or clicking
 * a row header highlights that type's offence (its row) and defence (its
 * column) so a trainer can read both "what X hits" and "what hits X" at once.
 *
 * The Type Lab above the matrix combines one or two defending types, groups
 * the resulting 4×/2×/½×/¼×/0× matchups and lists catalog species with exactly
 * that typing.
 */
export function TypeChartPage() {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<TypeName | null>(null);
  const [defending, setDefending] = useState<TypeName[]>(DEFAULT_DEFENDING);
  const [catalog, setCatalog] = useState<PokedexCatalog | null>(null);
  const [catalogState, setCatalogState] = useState<"loading" | "ready" | "error">("loading");
  const [catalogAttempt, setCatalogAttempt] = useState(0);

  useEffect(() => {
    markTypeChartSeen();
  }, []);

  useEffect(() => {
    let alive = true;
    setCatalogState("loading");
    loadCatalogOnce()
      .then((data) => {
        if (!alive) return;
        setCatalog(data);
        setCatalogState("ready");
      })
      .catch(() => {
        if (alive) setCatalogState("error");
      });
    return () => {
      alive = false;
    };
  }, [catalogAttempt]);

  const gridStyle = useMemo(
    () => ({ "--cols": TYPES.length }) as CSSProperties,
    []
  );

  const profile = useMemo(() => computeDefensiveProfile(defending), [defending]);
  const chart: Chart = catalog?.type_chart ?? TYPE_CHART;
  const teamAnalysis = useMemo(
    () => analyzeTeam([{ pokemon: { name: "type-lab", types: defending } }], chart),
    [defending, chart],
  );
  const species = useMemo(() => speciesForTyping(catalog, defending), [catalog, defending]);
  const offense = useMemo(
    () => TYPES.filter((type) => teamAnalysis.strengths.has(type)),
    [teamAnalysis],
  );

  const choosePrimary = (value: string) =>
    setDefending((current) => choosePrimaryType(current, value as TypeName | ""));
  const chooseSecondary = (value: string) =>
    setDefending((current) => chooseSecondaryType(current, value as TypeName | ""));
  const toggleType = (type: TypeName) =>
    setDefending((current) => toggleDefendingType(current, type));

  const retryCatalog = () => {
    catalogRequest = null;
    setCatalogAttempt((attempt) => attempt + 1);
  };

  const isDim = (a: TypeName, d: TypeName) =>
    selected !== null && selected !== a && selected !== d;

  return (
    <div className="page tc-page">
      <header className="tc-header">
        <h1>{t("typeChart.title")}</h1>
        <p>{t("typeChart.subtitle")}</p>
      </header>

      <section
        style={styles.lab}
        aria-labelledby="type-lab-title"
        data-testid="type-lab"
      >
        <div style={styles.labHead}>
          <p style={styles.kicker}>{t("typeChart.labKicker")}</p>
          <h2 id="type-lab-title" style={styles.labTitle}>
            {t("typeChart.labTitle")}
          </h2>
          <p style={styles.muted}>{t("typeChart.labIntro")}</p>
        </div>

        <div style={styles.chips} role="group" aria-label={t("typeChart.chipsLabel")}>
          {TYPES.map((type) => {
            const selectedOrder = defending.indexOf(type) + 1;
            return (
              <button
                key={type}
                type="button"
                style={chipStyle(type, selectedOrder)}
                aria-pressed={selectedOrder > 0}
                data-type-chip={type}
                data-selected-order={selectedOrder || undefined}
                onClick={() => toggleType(type)}
              >
                <TypeIcon type={type} size={16} />
                <span>{typeName(type)}</span>
                {selectedOrder > 0 && (
                  <span
                    aria-hidden="true"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: "16px",
                      height: "16px",
                      borderRadius: "999px",
                      background: "var(--color-fg)",
                      color: "var(--color-bg)",
                      fontSize: "10px",
                      fontWeight: 800,
                    }}
                  >
                    {selectedOrder}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p style={styles.hint}>{t("typeChart.chipHint")}</p>

        <div style={styles.selectorGrid}>
          <label style={styles.field}>
            <span style={styles.fieldLabel}>{t("typeChart.primaryLabel")}</span>
            <select
              style={styles.select}
              value={defending[0] ?? ""}
              onChange={(event) => choosePrimary(event.target.value)}
              data-type-primary
            >
              <option value="">{t("typeChart.chooseType")}</option>
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {typeName(type)}
                </option>
              ))}
            </select>
          </label>
          <label style={styles.field}>
            <span style={styles.fieldLabel}>{t("typeChart.secondaryLabel")}</span>
            <select
              style={styles.select}
              value={defending[1] ?? ""}
              onChange={(event) => chooseSecondary(event.target.value)}
              data-type-secondary
            >
              <option value="">{t("typeChart.singleOption")}</option>
              {TYPES.filter((type) => type !== defending[0]).map((type) => (
                <option key={type} value={type}>
                  {typeName(type)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div style={styles.actionRow}>
          {defending.map((type) => (
            <TypePill key={type} type={type} emphasis />
          ))}
          {defending.length > 0 && (
            <button
              type="button"
              style={styles.actionButton}
              onClick={() => setDefending((current) => swapDefendingTypes(current))}
              disabled={defending.length !== 2}
              data-type-swap
              hidden={defending.length !== 2}
            >
              {t("typeChart.swap")}
            </button>
          )}
          {defending.length > 0 && (
            <button
              type="button"
              style={styles.actionButton}
              onClick={() => setDefending([])}
              data-type-clear
            >
              {t("typeChart.clearTypes")}
            </button>
          )}
        </div>

        {defending.length === 0 ? (
          <div style={styles.loadingRow} data-type-empty>
            <strong style={{ color: "var(--color-fg)" }}>{t("typeChart.emptyTitle")}</strong>
            <span>{t("typeChart.emptyBody")}</span>
          </div>
        ) : (
          <div style={styles.summary} data-defensive-profile>
            <div style={styles.summaryHeading}>
              <h3 style={styles.summaryTitle}>{t("typeChart.defensiveProfile")}</h3>
              <span style={styles.hint}>
                {defending.length === 1
                  ? t("typeChart.singleHint")
                  : t("typeChart.dualHint")}
              </span>
            </div>
            <div style={styles.bucketGrid}>
              {BUCKETS.map((bucket) => {
                const types = profile[bucket.id];
                return (
                  <div
                    key={bucket.id}
                    style={{ ...styles.bucket, borderLeftColor: bucket.tone }}
                    data-bucket={bucket.id}
                  >
                    <div style={{ ...styles.bucketHead, color: bucket.tone }}>
                      <span>{t(`typeChart.${bucket.labelKey}`)}</span>
                      <span style={styles.bucketCount}>{types.length}</span>
                    </div>
                    {types.length > 0 ? (
                      <div style={styles.pillRow}>
                        {types.map((type) => (
                          <TypePill key={type} type={type} />
                        ))}
                      </div>
                    ) : (
                      <span style={styles.emptyMark}>—</span>
                    )}
                  </div>
                );
              })}
            </div>
            <div style={styles.offense} data-offense-profile>
              <span style={styles.selectedLine}>{t("typeChart.offense")}</span>
              {offense.length > 0 ? (
                <div style={styles.pillRow}>
                  {offense.map((type) => (
                    <TypePill key={type} type={type} />
                  ))}
                </div>
              ) : (
                <span style={styles.emptyMark}>—</span>
              )}
            </div>
          </div>
        )}

        <div style={styles.speciesBlock} data-typing-species>
          <div style={styles.summaryHeading}>
            <h3 style={styles.summaryTitle}>{t("typeChart.speciesTitle")}</h3>
            {catalogState === "ready" && defending.length > 0 && (
              <span style={styles.hint} data-species-count>
                {t("typeChart.speciesCount", { count: species.length })}
              </span>
            )}
          </div>

          {defending.length === 0 ? (
            <p style={styles.muted}>{t("typeChart.speciesEmptySelection")}</p>
          ) : catalogState === "ready" ? (
            species.length > 0 ? (
              <div style={styles.speciesGrid}>
                {species.map((entry) => (
                  <div key={entry.name} style={styles.speciesCard} data-species={entry.name}>
                    <span style={styles.dexNumber}>#{String(entry.id).padStart(4, "0")}</span>
                    <span style={styles.speciesInfo}>
                      <span style={styles.speciesName}>{titleCase(entry.name)}</span>
                      <span style={styles.pillRow}>
                        {entry.types.map((type) => (
                          <TypePill key={type} type={type} />
                        ))}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p style={styles.muted} data-species-empty>
                {t("typeChart.speciesEmpty")}
              </p>
            )
          ) : catalogState === "error" ? (
            <div style={styles.loadingRow} role="alert">
              <span>{t("typeChart.speciesError")}</span>
              <button type="button" style={styles.actionButton} onClick={retryCatalog}>
                {t("typeChart.retry")}
              </button>
            </div>
          ) : (
            <div style={styles.loadingRow} role="status" data-species-loading>
              <span>{t("typeChart.speciesLoading")}</span>
            </div>
          )}
        </div>
      </section>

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

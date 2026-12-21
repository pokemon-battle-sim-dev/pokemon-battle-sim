import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useTranslation } from "react-i18next";
import type { MoveProfile, PokedexCatalog, PokemonProfile } from "../../types";
import {
  titleCase,
  typeName,
  typeColor,
  statName,
  moveClassName,
  typeMatchups,
  ALL_TYPES,
} from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { pokedexScrollBehavior, shouldShowPokedexBackToTop } from "../../utils/pokedexScroll";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";
import { StatBars } from "../StatBars";
import { TypeBadge } from "../TypeIcon";
import { MoveTooltip } from "../MoveTooltip";
import { ArrowLeftIcon, ChevronUpIcon, SearchIcon, SwordsIcon } from "../Icons";

const RADAR_AXES: { key: string; alt: string; labelKey: string }[] = [
  { key: "hp", alt: "hp", labelKey: "hp" },
  { key: "attack", alt: "attack", labelKey: "attack" },
  { key: "defense", alt: "defense", labelKey: "defense" },
  { key: "speed", alt: "speed", labelKey: "speed" },
  { key: "sp_defense", alt: "special-defense", labelKey: "sp_defense" },
  { key: "sp_attack", alt: "special-attack", labelKey: "sp_attack" },
];

function StatRadar({ stats, accent }: { stats: Record<string, number>; accent: string }) {
  const cx = 105;
  const cy = 100;
  const radius = 66;
  const maxStat = 160;

  const point = (index: number, r: number) => {
    const angle = (-Math.PI / 2) + (index * (2 * Math.PI)) / 6;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as const;
  };

  const ringPts = (scale: number) =>
    RADAR_AXES.map((_, i) => point(i, radius * scale).join(",")).join(" ");

  const dataPts = RADAR_AXES.map((ax, i) => {
    const raw = Number(stats[ax.key] ?? stats[ax.alt] ?? 0);
    const ratio = Math.max(0.08, Math.min(1, raw / maxStat));
    return point(i, radius * ratio).join(",");
  }).join(" ");

  return (
    <svg width="210" height="200" viewBox="0 0 210 200" aria-hidden="true" style={{ display: "block", margin: "0 auto" }}>
      {[0.33, 0.66, 1].map((s) => (
        <polygon
          key={s}
          points={ringPts(s)}
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="1"
          strokeDasharray={s < 1 ? "2 2" : undefined}
        />
      ))}
      {RADAR_AXES.map((ax, i) => {
        const [x, y] = point(i, radius);
        const [lx, ly] = point(i, radius + 20);
        return (
          <g key={ax.key}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="var(--border)" strokeWidth="1" />
            <text
              x={lx}
              y={ly + 4}
              textAnchor="middle"
              fill="var(--text-dim)"
              fontSize="10.5"
              fontWeight="700"
            >
              {statName(ax.labelKey)}
            </text>
          </g>
        );
      })}
      <polygon
        points={dataPts}
        fill={accent}
        fillOpacity="0.28"
        stroke={accent}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {RADAR_AXES.map((ax, i) => {
        const raw = Number(stats[ax.key] ?? stats[ax.alt] ?? 0);
        const ratio = Math.max(0.08, Math.min(1, raw / maxStat));
        const [px, py] = point(i, radius * ratio);
        return <circle key={ax.key} cx={px} cy={py} r="3.4" fill={accent} stroke="var(--color-bg)" strokeWidth="1" />;
      })}
    </svg>
  );
}

export function PokedexDetail({
  name,
  catalog,
  onBack,
  onBuild,
  embedded = false,
}: {
  name: string;
  catalog: PokedexCatalog;
  onBack: () => void;
  onBuild: (species: string) => void;
  /** When true the detail renders inside the Pokédex side pane (wide screens). */
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const profile: PokemonProfile = catalog.pokemon[name];
  const [moveQuery, setMoveQuery] = useState("");
  const [moveType, setMoveType] = useState<string | null>(null);
  const [moveClass, setMoveClass] = useState<string | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; move: MoveProfile } | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const movesRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = usePrefersReducedMotion();

  /**
   * The wide layout scrolls inside the detail pane itself; the narrow layout
   * scrolls with the app-shell content column. Both live outside the `window`
   * scroller, so resolve the right container before reading or changing scroll.
   */
  const getScroller = useCallback((): HTMLElement | null => {
    const root = rootRef.current;
    if (!root) return null;
    return embedded
      ? root.closest<HTMLElement>(".pokedex-detail-pane")
      : root.closest<HTMLElement>(".app-shell__content");
  }, [embedded]);

  // Every open (including switching species in the wide pane) starts at the
  // title and artwork rather than inheriting the previous detail scroll offset.
  useLayoutEffect(() => {
    const scroller = getScroller();
    if (scroller) {
      scroller.scrollTop = 0;
    } else if (typeof window !== "undefined") {
      window.scrollTo(0, 0);
    }
    setShowBackToTop(false);
  }, [getScroller, name]);

  useEffect(() => {
    const movesEl = movesRef.current;
    if (!movesEl) return;
    const scroller = getScroller();

    const updateVisibility = () => {
      const rect = scroller?.getBoundingClientRect();
      const viewportTop = rect ? rect.top : 0;
      const viewportHeight = rect ? rect.height : window.innerHeight;
      const scrollTop = scroller ? scroller.scrollTop : window.scrollY;
      setShowBackToTop(
        shouldShowPokedexBackToTop({
          scrollTop,
          viewportTop,
          viewportHeight,
          movesTop: movesEl.getBoundingClientRect().top,
        })
      );
    };

    updateVisibility();
    if (scroller) {
      scroller.addEventListener("scroll", updateVisibility, { passive: true });
    } else {
      window.addEventListener("scroll", updateVisibility, { passive: true });
    }
    window.addEventListener("resize", updateVisibility);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateVisibility);
      observer.observe(movesEl);
      if (rootRef.current) observer.observe(rootRef.current);
    }

    return () => {
      if (scroller) {
        scroller.removeEventListener("scroll", updateVisibility);
      } else {
        window.removeEventListener("scroll", updateVisibility);
      }
      window.removeEventListener("resize", updateVisibility);
      observer?.disconnect();
    };
  }, [getScroller, name]);

  const handleBackToTop = () => {
    const scroller = getScroller();
    const behavior = pokedexScrollBehavior(prefersReducedMotion);
    if (scroller) {
      scroller.scrollTo({ top: 0, behavior });
    } else {
      window.scrollTo({ top: 0, behavior });
    }
  };

  const matchups = useMemo(
    () => typeMatchups(profile.types, catalog.type_chart),
    [profile.types, catalog.type_chart]
  );

  const moves = useMemo(() => {
    return (profile.move_names ?? [])
      .map((mn) => ({ name: mn, move: catalog.moves[mn] }))
      .filter(({ move }) => move)
      .filter(({ name: mn, move }) => {
        const q = moveQuery.trim().toLowerCase();
        if (q && !mn.includes(q)) return false;
        if (moveType && move.move_type !== moveType) return false;
        if (moveClass && move.damage_class !== moveClass) return false;
        return true;
      });
  }, [profile.move_names, catalog.moves, moveQuery, moveType, moveClass]);

  const heightM = (profile.height ?? 0) / 10;
  const weightKg = (profile.weight ?? 0) / 10;
  const bst = Object.values(profile.stats ?? {}).reduce((a, b) => a + Number(b || 0), 0);
  const accent = typeColor(profile.types[0] ?? "normal");

  return (
    <div ref={rootRef} className={embedded ? "pokedex-detail-body" : "app"}>
      {!embedded && (
        <button type="button" className="nav-btn nav-btn-quiet" onClick={onBack}>
          <ArrowLeftIcon size={15} />
          <span>{t("pokedex.backToDex")}</span>
        </button>
      )}

      <div
        className={`card detail-hero-card${embedded ? " detail-hero-card--embedded" : ""}`}
        style={{ marginTop: embedded ? 0 : 14, "--type-accent": accent } as CSSProperties}
      >
        <div className="detail-head">
          <img
            className="big"
            src={getPokemonImage(profile.name, "full")}
            alt={profile.name}
            onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
          />
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className="muted" style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
              #{String(profile.id).padStart(3, "0")}
            </div>
            <h1 style={{ fontSize: "2.1rem", margin: "2px 0 8px" }}>{titleCase(profile.name)}</h1>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {profile.types.map((tp) => (
                <TypeBadge key={tp} type={tp} size={18} />
              ))}
            </div>
            <div className="muted" style={{ marginTop: 12 }}>
              {t("pokedex.heightWeight", {
                height: heightM.toFixed(1),
                weight: weightKg.toFixed(1),
                exp: profile.base_experience ?? "—",
              })}
            </div>
            <div className="muted" style={{ marginTop: 4 }}>
              {t("common.ability")}: {profile.abilities.map(titleCase).join(" / ")}
              {profile.hidden_abilities.length > 0 && (
                <> · {t("common.hiddenAbility")}: {profile.hidden_abilities.map(titleCase).join(" / ")}</>
              )}
            </div>
            <button
              type="button"
              className="nav-btn nav-btn-primary"
              style={{ marginTop: 16 }}
              onClick={() => onBuild(profile.name)}
            >
              <SwordsIcon size={16} />
              <span>{t("pokedex.buildThis")}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="two-col" style={{ marginTop: 16 }}>
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>{t("pokedex.baseStats")}</h3>
            <span className="count">{t("pokedex.bstLabel")}: {bst}</span>
          </div>
          <div className="detail-stats-grid">
            <StatRadar stats={profile.stats} accent={accent} />
            <StatBars stats={profile.stats} />
          </div>
        </div>

        <div className="card">
          <h3>{t("pokedex.typeMatchups")}</h3>
          <div className="muted">{t("pokedex.weakTo")}</div>
          <div className="matchup-group">
            {matchups.weak.map((tp) => (
              <TypeBadge key={tp} type={tp} />
            ))}
            {!matchups.weak.length && <span className="muted">{t("common.none")}</span>}
          </div>
          <div className="muted">{t("pokedex.resistantTo")}</div>
          <div className="matchup-group">
            {matchups.resistant.map((tp) => (
              <TypeBadge key={tp} type={tp} />
            ))}
            {!matchups.resistant.length && <span className="muted">{t("common.none")}</span>}
          </div>
          <div className="muted">{t("pokedex.immuneTo")}</div>
          <div className="matchup-group">
            {matchups.immune.map((tp) => (
              <TypeBadge key={tp} type={tp} />
            ))}
            {!matchups.immune.length && <span className="muted">{t("common.none")}</span>}
          </div>
        </div>
      </div>

      <div ref={movesRef} className="card pokedex-moves-card" style={{ marginTop: 16 }}>
        <h3 style={{ marginBottom: 12 }}>{t("pokedex.learnableMoves", { count: moves.length })}</h3>
        <div className="filter-bar">
          <div className="search-input-wrap">
            <SearchIcon size={15} />
            <input
              placeholder={t("pokedex.searchMoves")}
              value={moveQuery}
              onChange={(e) => setMoveQuery(e.target.value)}
            />
          </div>
          <select value={moveType ?? ""} onChange={(e) => setMoveType(e.target.value || null)}>
            <option value="">{t("pokedex.allTypes")}</option>
            {ALL_TYPES.map((tp) => (
              <option key={tp} value={tp}>
                {typeName(tp)}
              </option>
            ))}
          </select>
          <select value={moveClass ?? ""} onChange={(e) => setMoveClass(e.target.value || null)}>
            <option value="">{t("pokedex.allClasses")}</option>
            <option value="physical">{moveClassName("physical")}</option>
            <option value="special">{moveClassName("special")}</option>
            <option value="status">{moveClassName("status")}</option>
          </select>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className="move-table">
            <thead>
              <tr>
                <th>{t("pokedex.move")}</th>
                <th>{t("pokedex.type")}</th>
                <th>{t("pokedex.class")}</th>
                <th>{t("pokedex.power")}</th>
                <th>{t("pokedex.accuracy")}</th>
                <th>{t("pokedex.pp")}</th>
              </tr>
            </thead>
            <tbody>
              {moves.map(({ name: mn, move }) => (
                <tr
                  key={mn}
                  onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, move })}
                  onMouseLeave={() => setTip(null)}
                >
                  <td style={{ fontWeight: 700 }}>{titleCase(mn)}</td>
                  <td>
                    <TypeBadge type={move.move_type} />
                  </td>
                  <td>{moveClassName(move.damage_class)}</td>
                  <td className="tabular">{move.power || "—"}</td>
                  <td className="tabular">{move.accuracy}%</td>
                  <td className="tabular">{move.pp}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!moves.length && <div className="empty-state">{t("pokedex.noMoves")}</div>}
      </div>

      {showBackToTop && (
        <button
          type="button"
          className="pokedex-back-to-top"
          onClick={handleBackToTop}
          aria-label={t("pokedex.backToTop")}
          title={t("pokedex.backToTop")}
        >
          <ChevronUpIcon size={16} />
          <span>{t("pokedex.backToTop")}</span>
        </button>
      )}

      <MoveTooltip move={tip?.move} tip={tip ? { x: tip.x, y: tip.y } : null} onClose={() => setTip(null)} />
    </div>
  );
}

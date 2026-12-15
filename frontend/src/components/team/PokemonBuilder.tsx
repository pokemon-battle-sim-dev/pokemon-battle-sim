import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/client";
import type { BuiltPokemon, PokedexCatalog, RecommendedMove } from "../../types";
import {
  titleCase,
  typeName,
  statName,
  moveClassName,
  ALL_TYPES,
  filterAndSortSpecies,
  type SortOrder,
} from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { MoveCard } from "./MoveCard";

// Build strategies. ``value`` is the stable business key sent to the backend.
const BUILD_STYLES: { value: string; icon: string; labelKey: string; descKey: string }[] = [
  { value: "均衡型", icon: "⚖️", labelKey: "builder.style.balanced", descKey: "builder.style.balancedDesc" },
  { value: "物理强攻", icon: "⚔️", labelKey: "builder.style.physical", descKey: "builder.style.physicalDesc" },
  { value: "特殊强攻", icon: "✨", labelKey: "builder.style.special", descKey: "builder.style.specialDesc" },
  { value: "高速压制", icon: "⚡", labelKey: "builder.style.speed", descKey: "builder.style.speedDesc" },
  { value: "耐久防守", icon: "🛡️", labelKey: "builder.style.tank", descKey: "builder.style.tankDesc" },
  { value: "异常控制", icon: "🌀", labelKey: "builder.style.control", descKey: "builder.style.controlDesc" },
];

const NATURE_OPTIONS: { value: string; labelKey: string }[] = [
  { value: "neutral", labelKey: "builder.nature.neutral" },
  { value: "offense (+Atk, -Def)", labelKey: "builder.nature.offense" },
  { value: "defense (+Def, -SpA)", labelKey: "builder.nature.defense" },
  { value: "speed (+Spe, -SpD)", labelKey: "builder.nature.speed" },
  { value: "special (+SpA, -Atk)", labelKey: "builder.nature.special" },
  { value: "custom", labelKey: "builder.nature.custom" },
];

const STAT_FIELDS = [
  "hp",
  "special-attack",
  "attack",
  "special-defense",
  "defense",
  "speed",
];

const CLASS_OPTIONS = ["physical", "special", "status"];

export function PokemonBuilder({
  catalog,
  initial,
  initialSpecies,
  onBuilt,
  onCancel,
}: {
  catalog: PokedexCatalog;
  initial?: BuiltPokemon | null;
  initialSpecies?: string | null;
  onBuilt: (pokemon: BuiltPokemon) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [species, setSpecies] = useState<string | null>(initial?.name ?? initialSpecies ?? null);
  const [tab, setTab] = useState<"build" | "stats">("build");
  const [mode, setMode] = useState<"guided" | "manual">("guided");
  const [style, setStyle] = useState("均衡型");
  const [recommended, setRecommended] = useState<RecommendedMove[]>([]);
  const [selectedMoves, setSelectedMoves] = useState<string[]>(
    initial?.moves.map((m) => m.name) ?? []
  );
  const [ability, setAbility] = useState<string>(initial?.ability ?? "");
  const [nature, setNature] = useState<string>(initial?.nature ?? "neutral");
  const [randomizeIvs, setRandomizeIvs] = useState(false);
  const [customStats, setCustomStats] = useState<Record<string, number>>({});
  const [seed, setSeed] = useState<number>(() => Math.floor(Math.random() * 1e9));
  const [statsPreview, setStatsPreview] = useState<{
    stats: Record<string, number>;
    total: number;
  } | null>(null);
  const [level, setLevel] = useState(initial?.level ?? 50);
  const [nickname, setNickname] = useState(initial?.nickname ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [moveSearch, setMoveSearch] = useState("");
  const [moveTypeFilter, setMoveTypeFilter] = useState<string | null>(null);
  const [moveClassFilter, setMoveClassFilter] = useState<string | null>(null);

  const [speciesSearch, setSpeciesSearch] = useState("");
  const [speciesTypeFilter, setSpeciesTypeFilter] = useState<string | null>(null);
  const [speciesSort, setSpeciesSort] = useState<SortOrder>("asc");

  const profile = species ? catalog.pokemon[species] : null;
  const hidden = useMemo(() => new Set(profile?.hidden_abilities ?? []), [profile]);
  const budget = useMemo(
    () => (profile ? Object.values(profile.stats).reduce((a, b) => a + b, 0) : 0),
    [profile]
  );

  // Weaknesses: attacking types that hit this species for 2× or more.
  const weaknesses = useMemo(() => {
    if (!profile) return [];
    const out: string[] = [];
    for (const atk of ALL_TYPES) {
      let mult = 1;
      for (const defType of profile.types) {
        mult *= catalog.type_chart[atk]?.[defType] ?? 1;
      }
      if (mult > 1) out.push(atk);
    }
    return out;
  }, [profile, catalog.type_chart]);

  const requestSeqRef = useRef(0);

  const fetchRecommendation = async (sp: string, st: string, autoSelect: boolean) => {
    const seq = ++requestSeqRef.current;
    try {
      const res = await api.recommendMoves(sp, st);
      if (seq !== requestSeqRef.current) return;
      setRecommended(res.moves);
      if (autoSelect) {
        setSelectedMoves(res.moves.slice(0, 4).map((m) => m.name));
        if (res.ability) setAbility(res.ability);
      } else if (res.ability) {
        setAbility((prev) => prev || res.ability);
      }
    } catch (e) {
      if (seq === requestSeqRef.current) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }
  };

  useEffect(() => {
    if (!species) return;
    const p = catalog.pokemon[species];
    if (p && !ability) setAbility(p.abilities[0] ?? "");
    void fetchRecommendation(species, "均衡型", !initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickSpecies = (name: string) => {
    setSpecies(name);
    const p = catalog.pokemon[name];
    setAbility(p.abilities[0] ?? "");
    setNature("neutral");
    setRandomizeIvs(false);
    setCustomStats({});
    setSeed(Math.floor(Math.random() * 1e9));
    setStyle("均衡型");
    setSelectedMoves([]);
    void fetchRecommendation(name, "均衡型", true);
  };

  const changeStyle = (s: string) => {
    setStyle(s);
    if (species) {
      const entry = BUILD_STYLES.find((b) => b.value === s);
      setNotice(t("builder.styleChanged", { style: entry ? t(entry.labelKey) : s }));
      void fetchRecommendation(species, s, true);
    }
  };

  const changeMode = (m: "guided" | "manual") => {
    setMode(m);
    if (m === "guided" && species && !recommended.length) {
      void fetchRecommendation(species, style, true);
    }
  };

  useEffect(() => {
    if (!species) return;
    let cancelled = false;
    api
      .statsPreview({
        name: species,
        nature,
        randomize_ivs: nature !== "custom" && randomizeIvs,
        custom_stats: nature === "custom" ? customStats : null,
        seed: nature !== "custom" ? seed : null,
      })
      .then((res) => {
        if (!cancelled) setStatsPreview(res);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [species, nature, randomizeIvs, seed, customStats]);

  const refreshIndividual = () => {
    if (!profile) return;
    const abilities = profile.abilities;
    if (abilities.length) {
      setAbility(abilities[Math.floor(Math.random() * abilities.length)]);
    }
    const presets = NATURE_OPTIONS.filter((n) => n.value !== "custom");
    setNature(presets[Math.floor(Math.random() * presets.length)].value);
    setSeed(Math.floor(Math.random() * 1e9));
    setNotice(t("builder.refreshed"));
  };

  const toggleMove = (name: string) => {
    setSelectedMoves((prev) => {
      if (prev.includes(name)) return prev.filter((m) => m !== name);
      if (prev.length >= 4) {
        setNotice(t("builder.maxMoves"));
        return prev;
      }
      return [...prev, name];
    });
  };

  const setCustomStat = (key: string, value: number) => {
    setCustomStats((prev) => {
      const next = { ...prev };
      for (const k of STAT_FIELDS) {
        if (next[k] == null) next[k] = profile?.stats[k] ?? 0;
      }
      const otherTotal = Object.entries(next).reduce(
        (sum, [k, v]) => sum + (k === key ? 0 : v),
        0
      );
      const max = Math.max(1, Math.min(255, budget - otherTotal));
      next[key] = Math.max(1, Math.min(max, value));
      return next;
    });
  };

  const customTotal = useMemo(
    () =>
      STAT_FIELDS.reduce((sum, k) => {
        const v = customStats[k] ?? profile?.stats[k] ?? 0;
        return sum + v;
      }, 0),
    [customStats, profile]
  );

  const build = async () => {
    if (!species) return;
    setBusy(true);
    setError(null);
    try {
      const isCustom = nature === "custom";
      const override: Record<string, number> = {};
      for (const key of STAT_FIELDS) {
        if (isCustom) {
          override[key] = customStats[key] ?? profile?.stats[key] ?? 0;
        } else if (statsPreview) {
          const normKey =
            key === "special-attack"
              ? "sp_attack"
              : key === "special-defense"
                ? "sp_defense"
                : key;
          override[key] = statsPreview.stats[normKey] ?? 0;
        }
      }
      const pokemon = await api.buildPokemon({
        name: species,
        level,
        nature,
        nickname: nickname.trim() || undefined,
        ability,
        moves: selectedMoves.length ? selectedMoves : undefined,
        randomize_ivs: !isCustom && randomizeIvs,
        stats_override: override,
      });
      onBuilt(pokemon);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const learnableNames = useMemo(() => profile?.move_names ?? [], [profile]);
  const filteredLearnable = useMemo(() => {
    const q = moveSearch.trim().toLowerCase();
    return learnableNames.filter((name) => {
      const mv = catalog.moves[name];
      if (!mv) return false;
      if (q && !name.includes(q)) return false;
      if (moveTypeFilter && mv.move_type !== moveTypeFilter) return false;
      if (moveClassFilter && mv.damage_class !== moveClassFilter) return false;
      return true;
    });
  }, [learnableNames, catalog.moves, moveSearch, moveTypeFilter, moveClassFilter]);

  const filteredSpecies = useMemo(
    () => filterAndSortSpecies(catalog, speciesSearch, speciesTypeFilter, speciesSort),
    [catalog, speciesSearch, speciesTypeFilter, speciesSort]
  );

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className={`builder-modal${species ? "" : " picking"}`} onClick={(e) => e.stopPropagation()}>
        {/* ---- left: profile sidebar (hidden while picking a species) ---- */}
        {species && (
          <aside className="builder-profile">
            <div className="builder-portrait-wrap">
              <img
                className="builder-portrait"
                src={getPokemonImage(species, "full")}
                alt={species}
                onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
              />
            </div>
            <h1 className="builder-pokemon-name">{titleCase(species)}</h1>
            <div className="builder-types">
              {profile?.types.map((tp) => (
                <span key={tp} className={`nav-type ${tp}`}>{typeName(tp)}</span>
              ))}
            </div>

            {weaknesses.length > 0 && (
              <div className="builder-weakness">
                <span>{t("pokedex.weakTo")}</span>
                <div className="builder-weak-icons">
                  {weaknesses.slice(0, 6).map((tp) => (
                    <span key={tp} className={`builder-weak-icon nav-type ${tp}`}>
                      {tp[0].toUpperCase()}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="builder-summary">
              <div className="builder-summary-line">
                <span className="key">{t("common.ability")}</span>
                <span className="val">{titleCase(ability) || "—"}</span>
              </div>
              <div className="builder-summary-line">
                <span className="key">{t("common.nature")}</span>
                <span className="val">{t(NATURE_OPTIONS.find((n) => n.value === nature)?.labelKey ?? "builder.nature.neutral")}</span>
              </div>
              <div className="builder-summary-line">
                <span className="key">{t("common.moves")}</span>
                <span className="val">{selectedMoves.length}/4</span>
              </div>
            </div>

            <div className="builder-selected-moves">
              {selectedMoves.map((name) => (
                <div key={name} className="builder-selected-move">
                  <span className="move-label">{titleCase(name)}</span>
                  <button className="remove" onClick={() => toggleMove(name)} aria-label={t("team.remove")}>×</button>
                </div>
              ))}
              {!selectedMoves.length && (
                <div className="muted" style={{ fontSize: "0.72rem" }}>{t("builder.noneSelected")}</div>
              )}
            </div>
          </aside>
        )}

        {/* ---- right: main editor ---- */}
        <main className="builder-main">
          <button className="builder-close" onClick={onCancel} aria-label={t("common.cancel")}>×</button>

          {species && (
            <header className="builder-main-header">
              <nav className="builder-tabs" aria-label="Editor sections">
                <button
                  className={`builder-tab${tab === "build" ? " active" : ""}`}
                  onClick={() => setTab("build")}
                >
                  {t("builder.buildTab")}
                </button>
                <button
                  className={`builder-tab${tab === "stats" ? " active" : ""}`}
                  onClick={() => setTab("stats")}
                >
                  {t("builder.statsTab")}
                </button>
              </nav>
            </header>
          )}

          <div className="builder-content">
            {!species ? (
              <>
                <div className="muted" style={{ marginBottom: 8, paddingRight: 40 }}>
                  {t("builder.pickSpecies", { count: catalog.names.length })}
                </div>
                <div className="filter-bar">
                  <input
                    placeholder={t("builder.searchSpecies")}
                    value={speciesSearch}
                    onChange={(e) => setSpeciesSearch(e.target.value)}
                  />
                  <select
                    value={speciesTypeFilter ?? ""}
                    onChange={(e) => setSpeciesTypeFilter(e.target.value || null)}
                  >
                    <option value="">{t("builder.allTypes")}</option>
                    {ALL_TYPES.map((tp) => (
                      <option key={tp} value={tp}>{typeName(tp)}</option>
                    ))}
                  </select>
                  <select
                    value={speciesSort}
                    onChange={(e) => setSpeciesSort(e.target.value as SortOrder)}
                  >
                    <option value="asc">{t("builder.asc")}</option>
                    <option value="desc">{t("builder.desc")}</option>
                  </select>
                  <div className="muted" style={{ alignSelf: "center" }}>
                    {t("builder.count", { filtered: filteredSpecies.length, total: catalog.names.length })}
                  </div>
                </div>
                <div className="species-grid">
                  {filteredSpecies.map((name) => (
                    <div key={name} className="species-cell" onClick={() => pickSpecies(name)}>
                      <div className="dex">#{String(catalog.pokemon[name]?.id).padStart(3, "0")}</div>
                      <img
                        src={getPokemonImage(name, "thumb")}
                        alt={name}
                        onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
                      />
                      <div className="name">{titleCase(name)}</div>
                    </div>
                  ))}
                </div>
                {!filteredSpecies.length && (
                  <div className="empty-state" style={{ marginTop: 10 }}>
                    {t("builder.noMatchSpecies")}
                    <button
                      onClick={() => {
                        setSpeciesSearch("");
                        setSpeciesTypeFilter(null);
                      }}
                      style={{ marginLeft: 8 }}
                    >
                      {t("builder.clearFilter")}
                    </button>
                  </div>
                )}
              </>
            ) : tab === "build" ? (
              <>
                <div className="builder-section-label">
                  <span className="sparkle">✧</span> {t("builder.moveBuild")}
                </div>

                <div className="seg" style={{ marginBottom: 10 }}>
                  <button className={mode === "guided" ? "active" : ""} onClick={() => changeMode("guided")}>
                    {t("builder.guided")}
                  </button>
                  <button className={mode === "manual" ? "active" : ""} onClick={() => changeMode("manual")}>
                    {t("builder.manual")}
                  </button>
                </div>

                {mode === "guided" ? (
                  <>
                    <div className="builder-style-grid">
                      {BUILD_STYLES.map((s) => (
                        <button
                          key={s.value}
                          className={`builder-style-card${style === s.value ? " active" : ""}`}
                          onClick={() => changeStyle(s.value)}
                        >
                          <span className="style-icon">{s.icon}</span>
                          <span className="style-label">{t(s.labelKey)}</span>
                          <span className="style-desc">{t(s.descKey)}</span>
                        </button>
                      ))}
                    </div>
                    <div className="muted" style={{ margin: "10px 0 6px" }}>
                      {t("builder.recommendedMoves")}
                    </div>
                    {recommended.map((m) => (
                      <div key={m.name} style={{ marginBottom: 6 }}>
                        <MoveCard
                          move={m}
                          selected={selectedMoves.includes(m.name)}
                          reason={m.reason}
                          onToggle={() => toggleMove(m.name)}
                        />
                      </div>
                    ))}
                    {!recommended.length && <div className="muted">{t("builder.fetchingRec")}</div>}
                  </>
                ) : (
                  <>
                    <div className="muted" style={{ marginBottom: 6 }}>
                      {t("builder.learnable", { total: learnableNames.length, count: filteredLearnable.length })}
                    </div>
                    <div className="filter-bar" style={{ marginBottom: 8 }}>
                      <input
                        placeholder={t("builder.searchMoves")}
                        value={moveSearch}
                        onChange={(e) => setMoveSearch(e.target.value)}
                        style={{ flex: 1, minWidth: 120 }}
                      />
                      <select
                        value={moveTypeFilter ?? ""}
                        onChange={(e) => setMoveTypeFilter(e.target.value || null)}
                      >
                        <option value="">{t("builder.allTypes")}</option>
                        {ALL_TYPES.map((tp) => (
                          <option key={tp} value={tp}>{typeName(tp)}</option>
                        ))}
                      </select>
                      <select
                        value={moveClassFilter ?? ""}
                        onChange={(e) => setMoveClassFilter(e.target.value || null)}
                      >
                        <option value="">{t("builder.allClasses")}</option>
                        {CLASS_OPTIONS.map((c) => (
                          <option key={c} value={c}>{moveClassName(c)}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      {filteredLearnable.map((name) => {
                        const mv = catalog.moves[name];
                        if (!mv) return null;
                        return (
                          <div key={name} style={{ marginBottom: 6 }}>
                            <MoveCard
                              move={mv}
                              selected={selectedMoves.includes(name)}
                              onToggle={() => toggleMove(name)}
                            />
                          </div>
                        );
                      })}
                      {!filteredLearnable.length && (
                        <div className="muted">{t("builder.noMatchMove")}</div>
                      )}
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="builder-section-label">
                  <span className="sparkle">✧</span> {t("builder.individual")}
                  <button className="nav-btn nav-btn-secondary" style={{ marginLeft: "auto", padding: "6px 12px" }} onClick={refreshIndividual}>
                    {t("builder.refresh")}
                  </button>
                </div>

                <label className="muted" style={{ display: "block", marginBottom: 10 }}>
                  {t("builder.nicknameLabel")}
                  <input
                    value={nickname}
                    placeholder={t("builder.nicknamePlaceholder")}
                    onChange={(e) => setNickname(e.target.value)}
                    style={{ width: "100%", marginTop: 4 }}
                  />
                </label>

                <div className="two-col" style={{ marginBottom: 8 }}>
                  <label className="muted" style={{ display: "block" }}>
                    {t("builder.abilityLabel")}
                    <select value={ability} onChange={(e) => setAbility(e.target.value)} style={{ width: "100%", marginTop: 4 }}>
                      {profile?.abilities.map((a) => (
                        <option key={a} value={a}>
                          {titleCase(a)}
                          {hidden.has(a) ? ` (${t("common.hiddenAbility")})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="muted" style={{ display: "block" }}>
                    {t("builder.natureLabel")}
                    <select value={nature} onChange={(e) => setNature(e.target.value)} style={{ width: "100%", marginTop: 4 }}>
                      {NATURE_OPTIONS.map((n) => (
                        <option key={n.value} value={n.value}>{t(n.labelKey)}</option>
                      ))}
                    </select>
                  </label>
                </div>

                {nature === "custom" ? (
                  <div className="card" style={{ marginTop: 10, padding: "10px 14px" }}>
                    <div className="muted" style={{ marginBottom: 6 }}>
                      {t("builder.customStats", { budget })}
                    </div>
                    {STAT_FIELDS.map((key) => {
                      const base = profile?.stats[key] ?? 0;
                      const val = customStats[key] ?? base;
                      return (
                        <div key={key} className="stat-bar">
                          <span className="label">{statName(key)}</span>
                          <input
                            type="number"
                            min={1}
                            max={255}
                            value={val}
                            onChange={(e) => setCustomStat(key, Number(e.target.value))}
                            style={{ width: 90 }}
                          />
                          <span className="muted" style={{ fontSize: "0.7rem" }}>{t("builder.base", { base })}</span>
                        </div>
                      );
                    })}
                    <div className="muted" style={{ marginTop: 4 }}>
                      {t("builder.statTotal", { total: customTotal, budget })}
                    </div>
                  </div>
                ) : (
                  <label className="muted" style={{ display: "block", marginTop: 10 }}>
                    <input
                      type="checkbox"
                      checked={randomizeIvs}
                      onChange={(e) => setRandomizeIvs(e.target.checked)}
                      style={{ marginRight: 6 }}
                    />
                    {t("builder.randomize")}
                  </label>
                )}

                {statsPreview && (
                  <div className="card" style={{ marginTop: 10, padding: "10px 14px" }}>
                    <div className="stat-preview-grid">
                      {([
                        ["hp", statsPreview.stats.hp],
                        ["sp_attack", statsPreview.stats.sp_attack],
                        ["attack", statsPreview.stats.attack],
                        ["sp_defense", statsPreview.stats.sp_defense],
                        ["defense", statsPreview.stats.defense],
                        ["speed", statsPreview.stats.speed],
                      ] as [string, number][]).map(([key, value]) => (
                        <div key={key} className="cell">
                          <div className="label">{statName(key)}</div>
                          <div className="value">{value}</div>
                        </div>
                      ))}
                    </div>
                    <div className="muted">{t("builder.actualTotal", { total: statsPreview.total })}</div>
                  </div>
                )}
              </>
            )}
          </div>

          <footer className="builder-footer">
            <button className="nav-btn nav-btn-quiet" onClick={() => setSpecies(null)}>
              {t("builder.reselect")}
            </button>
            <div className="muted" style={{ fontSize: "0.72rem", flex: 1, textAlign: "center" }}>
              {notice || error ? (
                <span style={{ color: error ? "var(--danger)" : "var(--text-dim)" }}>
                  {error || notice}
                </span>
              ) : (
                t("builder.moveSet", {
                  count: selectedMoves.length,
                  list: selectedMoves.map((m) => titleCase(m)).join(" / ") || t("builder.noneSelected"),
                })
              )}
            </div>
            <button
              className="nav-btn nav-btn-primary"
              disabled={busy || !species || !selectedMoves.length}
              onClick={build}
            >
              {busy ? t("builder.saving") : initial ? t("builder.update") : t("builder.save")}
            </button>
          </footer>
        </main>
      </div>
    </div>
  );
}
